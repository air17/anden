#!/usr/bin/env bash
# Run only against the newly built local image. No external runtime network.
set -euo pipefail
image=${1:-anden-backend:ci}
name=anden-smoke-$$
vol=anden-smoke-state-$$
cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker volume rm "$vol" >/dev/null 2>&1 || true
}
trap cleanup EXIT
docker volume create "$vol" >/dev/null
start() {
  docker run -d --name "$name" --network none --read-only --tmpfs /tmp \
    --health-interval=1s --health-timeout=3s \
    -e ANDEN_USAGE_DB=/var/lib/anden/usage.sqlite3 \
    -v "$vol:/var/lib/anden" "$image" >/dev/null
  for ((i=0; i<30; i++)); do
    case "$(docker inspect --format '{{.State.Health.Status}}' "$name")" in
      healthy) return 0 ;;
    esac
    sleep 1
  done
  docker logs "$name" >&2
  return 1
}
start
docker exec -i "$name" python - <<'PY'
import os, json
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo
from pywebpush import webpush
from py_vapid import Vapid
assert os.geteuid() != 0
assert ZoneInfo('Europe/Madrid')
base = 'http://127.0.0.1:8788'
# Real dependency imports above verify the installed binary-only package stack.
# No keys are mounted in CI, so the public feature must start disabled.
with urlopen(base+'/api/push/config', timeout=3) as response:
    config = json.load(response)
    assert config['enabled'] is False, config
    assert config.get('publicKey') is None, config
headers = {'User-Agent':'ci-smoke', 'X-Anden-Language':'es', 'X-Anden-Language-Mode':'manual'}
for route, station in [('/api/stations','410'),('/api/renfe/stations','35702')]:
    with urlopen(Request(base+route, headers=headers), timeout=3) as response:
        assert station in {str(s['id']) for s in json.load(response)['stations']}
# Bus preview assets and the snapshot must actually be present in the
# production image (not just in the mounted test checkout).
import gzip, re
with urlopen(base+'/bus/', timeout=3) as response:
    html = response.read().decode()
    assert 'noindex' not in html and 'href="/renfe/"' in html
    assert 'id="bike-toggle"' in html and 'id="bus-selector"' in html
    from bicimad import FEEDS
    assert set(FEEDS)=={'stations','availability'}
    module = re.search(r'src="(/assets/[0-9a-f]{20}/bus/board\.mjs)"', html)
    assert module, html[:200]
with urlopen(base+module.group(1), timeout=3) as response:
    assert response.status == 200 and b'/api/bus/stops' in response.read()
with urlopen(base+'/api/bus/stops', timeout=3) as response:
    assert response.headers.get('Content-Encoding') == 'gzip'
    stops = json.loads(gzip.decompress(response.read()))['stops']
    assert len(stops) > 12000 and any(r[0] == '6_510' and r[1] == '78' for r in stops)
    assert any(r[0] == '8_06669' for r in stops)
with urlopen(base+'/renfe/', timeout=3) as response:
    assert response.headers.get_content_type() == 'text/html'
for locale in ('es', 'en', 'fr', 'ru', 'uk', 'zh'):
    for path in (f'/{locale}/about/',f'/api/guide/{locale}/',*(f'/{locale}/{n}/hours/' for n in ('metro','renfe','bus')),*(f'/api/guide/{locale}/{n}/incidents/' for n in ('metro','renfe','bus'))):
        with urlopen(base+path, timeout=3) as response:
            assert response.headers.get_content_type()=='text/html'
            assert f'rel="canonical" href="https://anden.air17.eu.org{path}"'.encode() in response.read()
# Scheduled guides work offline; an absent/expired schedule must be truthful.
from urllib.error import HTTPError
import xml.etree.ElementTree as ET
for locale in ('es','en','fr','ru','uk','zh'):
    for path in (f'/{locale}/metro/intervals/',f'/api/guide/{locale}/renfe/timetable/',f'/api/guide/{locale}/bus/intervals/'):
        try:
            with urlopen(base+path, timeout=3) as reply:
                assert reply.headers.get_content_type()=='text/html'
                assert f'rel="canonical" href="https://anden.air17.eu.org{path}"'.encode() in reply.read()
        except HTTPError as exc:
            assert '/bus/intervals/' in path and exc.code==503 and b'noindex' in exc.read()
try:
    with urlopen(base+'/api/guide/bus-intervals-sitemap.xml',timeout=3) as reply:
        assert reply.headers.get_content_type()=='application/xml'
        assert len(ET.fromstring(reply.read()))>1000
except HTTPError as exc:
    assert exc.code==503
# No live GTFS is mounted. A current, packaged official plan must still work;
# after its exact date range expires, do not manufacture a schedule.
from renfe_planned_cache import PlannedCache,today
valid=PlannedCache().facts(today()) is not None
try:
    with urlopen(base+'/api/guide/es/renfe/timetable/station/18000/',timeout=3) as reply:
        body=reply.read()
        assert valid and b'station=18000' in body and b'noindex' not in body
except HTTPError as exc:
    assert not valid and exc.code==503 and b'noindex' in exc.read()
PY
# Stop via PID 1 so the application flushes its asynchronous usage writer.
docker stop --time 15 "$name" >/dev/null
test "$(docker inspect --format '{{.State.ExitCode}}' "$name")" = 0
docker rm "$name" >/dev/null
start
docker exec -i "$name" python - <<'PY'
import sqlite3
with sqlite3.connect('file:/var/lib/anden/usage.sqlite3?mode=ro', uri=True) as db:
    count, = db.execute("SELECT SUM(request_count) FROM sessions WHERE user_agent='ci-smoke'").fetchone()
    assert count == 2, count
PY
