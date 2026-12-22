"""Installed by the host operator, never executed from the fetched checkout."""
import fcntl
import json
from pathlib import Path
import re
import shutil
import subprocess as sp
import tempfile
import time
from urllib.request import urlopen

ROOT = Path('/srv/anden')
CURRENT = ROOT / 'current'
REPO = 'https://github.com/air17/anden.git'
OWNER = 18901596


def api(path):
    # A cached empty run list can hide a fresh SSH wake after a timer tick.
    path += ('&' if '?' in path else '?') + 'verify=' + str(time.time_ns())
    with urlopen('https://api.github.com/repos/air17/anden/actions/' + path, timeout=12) as res:
        return json.load(res)


def authorized(run):
    return (run['event'] in ('push', 'workflow_dispatch') and run['status'] == 'in_progress'
            and run['path'] == '.github/workflows/deploy.yml' and run['head_branch'] == 'main'
            and run['head_repository']['id'] == 1482727289
            and (run['event'] == 'push' or run['actor']['id'] == run['triggering_actor']['id'] == OWNER)
            and re.fullmatch('[a-f0-9]{40}', run['head_sha']) is not None)


def ready(run_id, attempt):
    jobs = api(f'runs/{run_id}/attempts/{attempt}/jobs')['jobs']
    passed = {j['name'].split(' / ')[-1] for j in jobs if j['conclusion'] == 'success'}
    return ({'Python unit tests', 'Node unit tests and Chromium fixture tests',
             'Backend image and offline smoke test'} <= passed
            and any(j['name'] == 'Publish tested main' and j['status'] == 'in_progress' for j in jobs))


def validate(policy, candidate):
    # Never let a repo change grant host access through privileged Compose fields.
    approved = json.loads(json.dumps(policy))
    for key, service in approved['services'].items():
        proposed = candidate['services'][key]
        for field in ('mem_limit', 'pids_limit', 'cpus'):
            if field not in proposed:
                continue
            value = proposed[field]
            if ((field == 'mem_limit' and re.fullmatch(r'[1-9][0-9]{2}m', str(value)) and 128 <= int(value[:-1]) <= 768)
                    or (field == 'pids_limit' and type(value) is int and 32 <= value <= 128)
                    or (field == 'cpus' and type(value) in (float, int) and 0.25 <= value <= 2)):
                service[field] = value
            else:
                raise ValueError('Unsafe resource limit')
    if json.dumps(approved, sort_keys=True) != json.dumps(candidate, sort_keys=True):
        raise ValueError('Compose change requires host review')


def compose(source):
    import yaml
    if source.is_symlink() or source.stat().st_size > 32768:
        raise ValueError('Invalid Compose file')
    policy = yaml.safe_load(Path('/usr/local/lib/anden/compose.yaml').read_text())
    config = yaml.safe_load(source.read_text())
    validate(policy, config)
    return json.dumps(config, indent=2)


def expired(root, current, previous):
    releases = sorted((p for p in root.iterdir() if not p.is_symlink() and p.is_dir()
                       and re.fullmatch(r'[a-f0-9]{40}-[0-9]+-[0-9]+', p.name)
                       and (p/'image.env').is_file() and p not in (current, previous)),
                      key=lambda p:p.stat().st_mtime, reverse=True)
    return releases[1:]


def cleanup(current, previous):
    for old in expired(ROOT, current, previous):
        tag = 'anden-backend:' + old.name
        if (old/'image.env').read_text().strip() != 'IMAGE=' + tag:
            continue
        if sp.run(['docker','image','rm',tag],timeout=30).returncode == 0:
            shutil.rmtree(old)


def switch(release):
    link = ROOT / '.next'
    link.unlink(missing_ok=True)
    link.symlink_to(release)
    link.replace(CURRENT)
    sp.run(['systemctl', 'restart', 'anden.service'], check=True, timeout=90)
    for route in ('stations', 'renfe/stations'):
        with urlopen('http://127.0.0.1:8788/api/' + route, timeout=5) as res:
            if not json.load(res)['stations']:
                raise RuntimeError('Empty station catalogue')
    with urlopen('https://anden.air17.eu.org/sw.js', timeout=10) as res:
        if res.read() != (release / 'public/sw.js').read_bytes():
            raise RuntimeError('Public assets mismatch')


def deploy(run):
    sha, rid, attempt = run['head_sha'], int(run['id']), int(run['run_attempt'])
    release = ROOT / f'{sha}-{rid}-{attempt}'
    if release.exists() or not ready(rid, attempt):
        return
    previous = CURRENT.resolve(strict=True)
    with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
        sp.run(['git', 'clone', '--depth=1', '--single-branch', '--branch=main', '--no-tags', REPO, tmp], check=True, timeout=90)
        if sp.check_output(['git', 'rev-parse', 'HEAD'], cwd=tmp, text=True).strip() != sha:
            raise RuntimeError('main moved; dispatch again')
        public = Path(tmp) / 'public'
        if public.is_symlink() or any(p.is_symlink() for p in public.rglob('*')):
            raise RuntimeError('Static links forbidden')
        config = compose(Path(tmp)/'compose.yaml')
        image = 'anden-backend:' + release.name
        sp.run(['docker', 'build', '--pull', '-t', image, '.'], cwd=tmp, check=True, timeout=360)
        if not ready(rid, attempt) or sp.check_output(['git','ls-remote',REPO,'refs/heads/main'],text=True,timeout=20).split()[0] != sha:
            sp.run(['docker', 'image', 'rm', image], timeout=30)
            raise RuntimeError('Dispatch expired or main moved')
        staged = Path(tmp)/'.anden-release'
        staged.mkdir()
        (staged/'compose.yaml').write_text(config)
        (staged/'maintenance.enabled').touch()
        shutil.copytree(public, staged / 'public')
        (staged / 'public/release.txt').unlink(missing_ok=True)
        (staged / 'image.env').write_text('IMAGE=' + image + '\n')
        staged.rename(release)
    try:
        switch(release)
        (release / 'public/release.txt').write_text(f'{sha} {rid} {attempt}\n')
        print('Published', release)
    except Exception:
        switch(previous)
        raise
    try:
        cleanup(release, previous)
    except (OSError, sp.SubprocessError) as error:
        print('Retention deferred:', type(error).__name__)


def main():
    with (ROOT / 'lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        for run in api('workflows/deploy.yml/runs?branch=main&status=in_progress&per_page=5')['workflow_runs']:
            if authorized(run):
                deploy(run)
                break


if __name__ == '__main__':
    main()