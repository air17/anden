"""Installed by the host operator, never executed from the fetched checkout."""
import fcntl
import hashlib
import posixpath
import json
from pathlib import Path
import re
import shutil
import subprocess as sp
import tempfile
import time
from urllib.request import urlopen, Request, HTTPRedirectHandler, build_opener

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


def verified_image(run_id, attempt):
    required = {'Python unit tests', 'Node unit tests and Chromium fixture tests',
                'Backend image and offline smoke test', 'Verified image'}
    effective = {}
    for number in range(attempt, 0, -1):
        jobs = api(f'runs/{run_id}/attempts/{number}/jobs?per_page=100')['jobs']
        if number == attempt and not any(j['name'] == 'Publish tested main' and j['status'] == 'in_progress' for j in jobs):
            return None
        seen = set()
        for job in jobs:
            name = job['name'].split(' / ')[-1]
            key = 'Verified image' if name.startswith('Verified image ') else name
            if key not in required or key in effective and key not in seen:
                continue
            if key in seen:
                return None
            seen.add(key)
            effective[key] = job
        if required <= effective.keys():
            break
    if not all(effective.get(k, {}).get('conclusion') == 'success' for k in required):
        return None
    digest = effective['Verified image']['name'].removeprefix('Verified image ')
    if re.fullmatch(r'sha256:[0-9a-f]{64}', digest):
        return 'ghcr.io/air17/anden@' + digest
    return None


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


def digest(data):
    return hashlib.sha256(data).hexdigest()[:20]


def render(public):
    """Resolve static dependencies before hashing each parent. Keep legacy URLs."""
    files = {p.relative_to(public).as_posix():p.read_bytes() for p in public.rglob('*') if p.is_file()}
    if any(n.startswith('assets/') or n.endswith('.br') for n in files):
        raise ValueError('Reserved static output path')
    output = dict(files)
    urls = {}
    active = set()
    pattern = re.compile(r"""(['"])(/(?!/)|\.\.?/)([\w./-]+\.(?:m?js|css|png|svg|webp|woff2))(?:\?v=[\w.-]+)?\1""")

    def emit(name):
        if name in urls:
            return urls[name]
        if name in active:
            raise ValueError('Static dependency cycle: '+name)
        active.add(name)

        def resolve(match):
            quote, prefix, path = match.groups()
            if prefix != '/':
                path = posixpath.normpath(posixpath.join(posixpath.dirname(name),prefix,path))
            if path == 'sw.js':
                return match[0]
            return quote + emit(path) + quote

        data = files[name]
        if name.endswith(('.html','.js','.mjs','.css','.webmanifest')):
            data = pattern.sub(resolve, data.decode()).encode()
        if name.endswith(('.html','.webmanifest')) or name == 'sw.js':
            output[name] = data
            urls[name] = '/'+name
        else:
            key = 'assets/'+digest(data)+'/'+name
            output[key] = data
            urls[name] = '/'+key
        active.remove(name)
        return urls[name]

    for name in sorted(files):
        emit(name)
    # Metro has a canonical public address; root remains a compatible alias.
    if 'index.html' in output:
        output['metro/index.html'] = output['index.html']
    worker = output['sw.js'].decode()
    paths = ['/', '/metro/', '/renfe/'] + [urls[n] for n in sorted(urls) if not n.startswith(('admin/','bus/'))
                               and not n.endswith('.html') and n != 'sw.js']
    version = digest(json.dumps([(n,digest(output[n])) for n in sorted(output)]).encode())
    header = "const CACHE='anden-shell-"+version+"';const ASSETS="+json.dumps(paths)+";"
    worker, count = re.subn(r"^const CACHE=.*?;const ASSETS=.*?;", lambda _:header, worker, count=1)
    if count != 1:
        raise ValueError('Unknown SW header')
    output['sw.js'] = worker.encode()
    return output


def static_release(public, staged, previous):
    output = render(public)
    root = staged/'public'
    for name, data in output.items():
        target = root/name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        if name.endswith(('.html','.js','.css','.mjs','.svg','.webmanifest')) and len(data)>256:
            compressed = sp.check_output(['brotli','-q','9','-c'],input=data,timeout=10)
            if len(compressed) < len(data):
                Path(str(target)+'.br').write_bytes(compressed)
    # Keep one previous graph available to already open tabs; do not chain archives.
    manifest = previous/'assets.json'
    if manifest.exists():
        for name in json.loads(manifest.read_text()):
            if name in output or not name.startswith('assets/') or '..' in Path(name).parts:
                continue
            target = root/name
            target.parent.mkdir(parents=True,exist_ok=True)
            target.hardlink_to(previous/'public'/name)
    (staged/'assets.json').write_text(json.dumps([n for n in output if n.startswith('assets/')]))


def reuse(event, before, after):
    return event == 'push' and bool(before) and before == after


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


# Verify actual public routes, not just the release receipt or worker. The
# installed trusted publisher is responsible for both activation and rollback.
PUBLIC_ORIGIN = 'https://anden.air17.eu.org'
PUBLIC_ROUTES = {
    '/':'index.html', '/metro/':'metro/index.html', '/renfe/':'renfe/index.html',
    '/bus/':'bus/index.html', '/admin/':'admin/index.html',
    '/robots.txt':'robots.txt', '/sitemap.xml':'sitemap.xml',
    '/sw.js':'sw.js', '/manifest.webmanifest':'manifest.webmanifest',
}
ROLLBACK_REQUIRED = {'/', '/renfe/', '/sw.js'}


def public_files(release, strict=True):
    """Check all staged public URLs (and their executable entry assets).
    For rollback, older retained revisions need only the routes they shipped.
    """
    public = release/'public'
    files = {}
    for route, name in PUBLIC_ROUTES.items():
        path = public/name
        if not path.is_file() or path.is_symlink():
            if strict or route in ROLLBACK_REQUIRED:
                raise RuntimeError('Missing public route: '+route)
            continue
        data = path.read_bytes()
        if not data:
            raise RuntimeError('Empty public route: '+route)
        files[route] = data
    # Match the fingerprinted JS and CSS referenced by actual HTML entrypoints.
    # No external URL can be injected into the host verifier.
    assets = set()
    for route,data in files.items():
        if route.endswith('/'):
            assets.update(re.findall(rb'(?:src|href)="/(assets/[a-f0-9]{20}/[A-Za-z0-9_./-]+\.(?:mjs|js|css))"', data))
    if len(assets)>64:
        raise RuntimeError('Too many public entry assets')
    for raw in sorted(assets):
        name=raw.decode('ascii')
        candidate=public/name
        if '..' in Path(name).parts or candidate.is_symlink() or not candidate.is_file():
            raise RuntimeError('Missing public asset: '+name)
        if not candidate.resolve().is_relative_to(public.resolve()):
            raise RuntimeError('Invalid public asset: '+name)
        files['/'+name]=candidate.read_bytes()
    return files


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def open_public(route):
    # Bypass intermediary caches, disallow redirects, and compare identity bytes.
    request=Request(PUBLIC_ORIGIN+route+'?verify='+str(time.time_ns()),
                    headers={'Cache-Control':'no-cache','Accept-Encoding':'identity'})
    return build_opener(NoRedirect()).open(request,timeout=8)


def verify_public(release, strict=True):
    for route, expected in public_files(release,strict).items():
        try:
            with open_public(route) as res:
                if res.status!=200 or res.read(len(expected)+1)!=expected:
                    raise RuntimeError('Unexpected public content: '+route)
        except Exception as error:
            raise RuntimeError('Public route verification failed: '+route) from error


def switch(release, restart=True, *, strict=True):
    link = ROOT / '.next'
    link.unlink(missing_ok=True)
    link.symlink_to(release)
    link.replace(CURRENT)
    if restart:
        sp.run(['systemctl', 'restart', 'anden.service'], check=True, timeout=90)
    for route in ('stations', 'renfe/stations'):
        with urlopen('http://127.0.0.1:8788/api/' + route, timeout=5) as res:
            if not json.load(res)['stations']:
                raise RuntimeError('Empty station catalogue')
    verify_public(release,strict)


# Temporary operator permission only for first GHCR publication while visibility is pending.
BOOTSTRAP = Path('/usr/local/lib/anden/ghcr-bootstrap-sha')
PENDING = '.pending-switch.json'
RELEASE_NAME = re.compile(r'[a-f0-9]{40}-[0-9]+-[0-9]+')

def release_dir(name):
    if not isinstance(name, str) or not RELEASE_NAME.fullmatch(name):
        raise ValueError('Expected a retained standard release')
    path = ROOT / name
    if path.is_symlink() or not path.is_dir():
        raise ValueError('Missing retained release')
    return path

def atomic_write(path, data):
    tmp = path.with_suffix('.partial')
    with tmp.open('w') as stream:
        stream.write(data)
        stream.flush()
        import os
        os.fsync(stream.fileno())
    tmp.replace(path)

def recover():
    journal = ROOT / PENDING
    if not journal.exists():
        return
    record = json.loads(journal.read_text())
    old, new = (release_dir(record[k]) for k in ('old', 'new'))
    if CURRENT.resolve() not in (old, new):
        raise RuntimeError('Unexpected current release; manual intervention required')
    receipt = new / 'public/release.txt'
    if not (CURRENT.resolve() == new and receipt.is_file()
            and receipt.read_text().strip() == new.name.replace('-', ' ')):
        switch(old, strict=False)  # Retained releases may predate newer routes.
    journal.unlink()

def backend_fingerprint(checkout):
    # Every tracked top-level entry contributes its blob/tree SHA and mode
    # except the exact public/ tree, whose content the host Caddy serves.
    rows = sp.check_output(['git', 'ls-tree', '-z', 'HEAD'], cwd=checkout).split(b'\0')
    return hashlib.sha256(b'\0'.join(r for r in rows if r.partition(b'\t')[2] != b'public')).hexdigest()

def keep_running(event, previous, fingerprint):
    stamp = previous/'host-backend-v2'
    if not reuse(event, stamp.read_text() if stamp.exists() else '', fingerprint):
        return False
    for name in ('anden-api','anden-maintenance'):
        out = sp.run(['docker','inspect','--format','{{.State.Health.Status}}',name],
                     text=True,capture_output=True,timeout=10)
        if out.returncode or out.stdout.strip() != 'healthy':
            return False
    return True

def activate(release, previous, fast):
    journal = ROOT / PENDING
    atomic_write(journal,json.dumps({'old':previous.name,'new':release.name}))
    try:
        switch(release, restart=not fast)
        atomic_write(release / 'public/release.txt', release.name.replace('-', ' ')+'\n')
        print('Published', release)
    except Exception:
        switch(previous, restart=not fast, strict=False)
        journal.unlink()
        raise
    journal.unlink()


def local_build_permitted(sha):
    try:
        return BOOTSTRAP.read_text().strip() == sha
    except FileNotFoundError:
        return False


def deploy(run):
    sha, rid, attempt = run['head_sha'], int(run['id']), int(run['run_attempt'])
    release = ROOT / f'{sha}-{rid}-{attempt}'
    verified = verified_image(rid, attempt)
    if release.exists() or not verified:
        return
    previous = CURRENT.resolve(strict=True)
    with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
        sp.run(['git', 'clone', '--depth=1', '--single-branch', '--branch=main', '--no-tags', REPO, tmp], check=True, timeout=90)
        if sp.check_output(['git', 'rev-parse', 'HEAD'], cwd=tmp, text=True).strip() != sha:
            raise RuntimeError('main moved; dispatch again')
        public = Path(tmp) / 'public'
        if public.is_symlink() or any(p.is_symlink() for p in public.rglob('*')):
            raise RuntimeError('Static links forbidden')
        config = compose(Path(tmp)/'deploy/docker/host.compose.yaml')
        fingerprint = backend_fingerprint(tmp)
        fast = keep_running(run['event'], previous, fingerprint)
        staged = Path(tmp)/'.anden-release'
        staged.mkdir()
        static_release(public, staged, previous)
        public_files(staged)  # Reject missing routes/assets before touching CURRENT.
        image = 'anden-backend:' + release.name
        try:
            sp.run(['docker','pull',verified],check=True,timeout=240)
        except sp.CalledProcessError:
            if not local_build_permitted(sha):
                raise
            print('Owner-approved one-revision GHCR bootstrap: building exact tested checkout locally', flush=True)
            sp.run(['docker','build','--pull','--label','org.opencontainers.image.revision='+sha,
                    '-t',image,'.'],cwd=tmp,check=True,timeout=360)
            fast = False
        else:
            actual = sp.check_output(['docker','image','inspect','--format','{{index .Config.Labels "org.opencontainers.image.revision"}}',verified],text=True,timeout=20).strip()
            if actual != sha:
                raise RuntimeError('Published image does not match the authorized revision')
            sp.run(['docker','tag',verified,image],check=True,timeout=20)
        if verified_image(rid, attempt) != verified or sp.check_output(['git','ls-remote',REPO,'refs/heads/main'],text=True,timeout=20).split()[0] != sha:
            sp.run(['docker', 'image', 'rm', image], timeout=30)
            raise RuntimeError('Dispatch expired or main moved')
        (staged/'compose.yaml').write_text(config)
        (staged/'maintenance.enabled').touch()
        (staged / 'public/release.txt').unlink(missing_ok=True)
        (staged / 'image.env').write_text('IMAGE=' + image + '\n')
        (staged/'host-backend-v2').write_text(fingerprint)
        release_dir(previous.name)  # ensure retained, recoverable rollback target
        staged.rename(release)
    activate(release, previous, fast)
    try:
        cleanup(release, previous)
    except (OSError, sp.SubprocessError) as error:
        print('Retention deferred:', type(error).__name__)


def main():
    with (ROOT / 'lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        recover()
        for run in api('workflows/deploy.yml/runs?branch=main&status=in_progress&per_page=5')['workflow_runs']:
            if authorized(run):
                deploy(run)
                break


if __name__ == '__main__':
    main()