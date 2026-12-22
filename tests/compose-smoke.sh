#!/usr/bin/env bash
# Exercise real Compose services, clean storage, a signed-invite link, offline update
# markers and private backup/restore. Only initial Docker image acquisition needs WAN.
set -euo pipefail
export ANDEN_IMAGE=${1:-anden-backend:ci}
export ANDEN_PORT=0
unset ANDEN_ORIGIN DOMAIN COMPOSE_PROFILES
project=anden-compose-test-$$
tmp=$(mktemp -d)
base=(docker compose -p "$project" -f compose.yaml -f "$tmp/offline.yaml")
fresh=(docker compose -p "$project-restore" -f compose.yaml -f "$tmp/offline.yaml")
dev=(docker compose -p "$project-dev" -f compose.yaml -f compose.dev.yaml -f "$tmp/dev.yaml")
trap '"${dev[@]}" down -v >&2 || true; "${base[@]}" down -v --remove-orphans >&2 || true; "${fresh[@]}" down -v >&2 || true; rm -rf "$tmp"' EXIT
cat > "$tmp/offline.yaml" <<'YAML'
networks:
  default: {internal: true}
services:
  api: {pull_policy: never}
  maintenance: {pull_policy: never}
YAML
test "$(docker compose config --format json | jq -r .name)" = anden-selfhost
if make PROJECT=anden portable-project; then exit 1; fi
if COMPOSE_PROJECT_NAME=anden make portable-project; then exit 1; fi
docker compose -f compose.yaml -f compose.dev.yaml config -q
docker compose -f compose.yaml -f compose.prod.yaml config -q
DOMAIN=metro.example.test docker compose --profile https config -q
"${base[@]}" up -d --wait --no-build
"${base[@]}" exec -T api python - < scripts/doctor.py
"${base[@]}" exec -T api python - <<'PY'
import http.client, os, socket, sqlite3, time
from contextlib import closing

class Proxy(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX)
        self.sock.settimeout(4)
        self.sock.connect(os.environ['ANDEN_PROXY_SOCKET'])

with closing(Proxy('localhost')) as conn:
    conn.request('GET', '/api/stations', headers={'X-Anden-Client-IP': '192.0.2.9',
        'X-Anden-Language': 'en', 'X-Anden-Language-Mode': 'manual', 'User-Agent': 'compose-socket-smoke'})
    reply = conn.getresponse()
    assert reply.status == 200
    reply.read()
with closing(sqlite3.connect(os.environ['ANDEN_USAGE_DB'])) as db:
    deadline = time.monotonic() + 8
    while time.monotonic() < deadline:
        row = db.execute("select ip from sessions where user_agent='compose-socket-smoke'").fetchone()
        if row:
            break
        time.sleep(.2)
    assert row == ('192.0.2.9',), row
PY
"${base[@]}" exec -T maintenance python -c "from pathlib import Path; import time; paths=[Path('/var/cache/anden-'+n)/'.last-attempt' for n in ('gtfs','catalogues')]; end=time.monotonic()+35; exec('while not all(p.is_file() for p in paths) and time.monotonic()<end: time.sleep(.25)'); assert all(p.is_file() for p in paths)"
"${base[@]}" exec -T api python admin_control.py issue | grep -Eq '^http://localhost:0/#activate=[A-Za-z0-9_-]{43}$'
"${base[@]}" exec -T api python -c "from pathlib import Path; Path('/var/lib/anden/roundtrip').write_text('ci-ephemeral')"
# Crash the actual service process, not "docker stop" (which suppresses restart).
# Docker init forwards to PID 1's only direct child in these two services.
for svc in api maintenance; do
  cid=$("${base[@]}" ps -q "$svc")
  before=$(docker inspect -f '{{.RestartCount}}' "$cid")
  "${base[@]}" exec -T "$svc" python -c "import os,signal; from pathlib import Path; kids=[int(p) for p in Path('/proc/1/task/1/children').read_text().split() if int(p)!=os.getpid()]; assert len(kids)==1,kids; os.kill(kids[0],signal.SIGKILL)" || true
  for i in {1..60}; do
    count=$(docker inspect -f '{{.RestartCount}}' "$cid")
    health=$(docker inspect -f '{{.State.Health.Status}}' "$cid")
    if ((count>before)) && [[ "$health" == healthy ]]; then break; fi
    sleep 1
  done
  ((count>before)); test "$health" = healthy
done
"${base[@]}" exec -T api python - < scripts/doctor.py
"${base[@]}" exec -T api python -c "from pathlib import Path; assert Path('/var/lib/anden/roundtrip').read_text()=='ci-ephemeral'"
BACKUP_DIR="$tmp/archives" bash scripts/state.sh backup "${base[@]:2}"
archive=$(find "$tmp/archives" -type f -print -quit)
test -f "$archive"; test "$(stat -c '%a' "$archive")" = 600
ARCHIVE="$archive" bash scripts/state.sh restore "${fresh[@]:2}"
"${fresh[@]}" run --rm --no-deps -T api python -c "from pathlib import Path; assert Path('/var/lib/anden/roundtrip').read_text()=='ci-ephemeral'"
if ARCHIVE="$archive" bash scripts/state.sh restore "${fresh[@]:2}"; then echo 'Restore overwrote state!' >&2; exit 1; fi
# Editable fixture checkout: prove frontend reload and Python restart, with no upstream.
mkdir "$tmp/dev"
cp -R public scripts data tests "$tmp/dev/"
cp -- *.py "$tmp/dev/"
cat > "$tmp/dev.yaml" <<YAML
networks: {default: {internal: true}}
services:
  api:
    image: "$ANDEN_IMAGE"
    pull_policy: never
    volumes: ["$tmp/dev:/app:ro"]
YAML
"${dev[@]}" up -d --wait --no-build api
"${dev[@]}" exec -T api python -c "import json,urllib.request as u; assert json.load(u.urlopen('http://127.0.0.1:8788/api/stations'))['stations'][0]['name']=='Almendrales'"
echo '<!-- frontend-smoke -->' >> "$tmp/dev/public/index.html"
"${dev[@]}" exec -T api python -c "import urllib.request as u; assert b'frontend-smoke' in u.urlopen('http://127.0.0.1:8788/').read()"
sed -i "s/'name': 'Almendrales'/'name': 'Compose Reload Test'/" "$tmp/dev/tests/operator_fixture_server.py"
for i in {1..20}; do
  if "${dev[@]}" exec -T api python -c "import json,urllib.request as u; assert json.load(u.urlopen('http://127.0.0.1:8788/api/stations'))['stations'][0]['name']=='Compose Reload Test'" 2>/dev/null; then break; fi
  sleep 1
done
"${dev[@]}" exec -T api python -c "import json,urllib.request as u; assert json.load(u.urlopen('http://127.0.0.1:8788/api/stations'))['stations'][0]['name']=='Compose Reload Test'"
docker run --rm -e DOMAIN=metro.example.test -v "$PWD/deploy/Caddyfile.compose:/etc/caddy/Caddyfile:ro" caddy:2-alpine caddy validate --config /etc/caddy/Caddyfile
