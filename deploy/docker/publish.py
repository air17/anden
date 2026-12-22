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
        image = 'anden-backend:' + release.name
        sp.run(['docker', 'build', '--pull', '-t', image, '.'], cwd=tmp, check=True, timeout=360)
        if not ready(rid, attempt) or sp.check_output(['git','ls-remote',REPO,'refs/heads/main'],text=True,timeout=20).split()[0] != sha:
            raise RuntimeError('Dispatch expired or main moved')
        release.mkdir()
        shutil.copytree(public, release / 'public')
        (release / 'public/release.txt').unlink(missing_ok=True)
        (release / 'image.env').write_text('IMAGE=' + image + '\n')
    try:
        switch(release)
        (release / 'public/release.txt').write_text(f'{sha} {rid} {attempt}\n')
        print('Published', release)
    except Exception:
        switch(previous)
        raise


def main():
    with (ROOT / 'lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        for run in api('workflows/deploy.yml/runs?branch=main&status=in_progress&per_page=5')['workflow_runs']:
            if authorized(run):
                deploy(run)
                break


if __name__ == '__main__':
    main()
