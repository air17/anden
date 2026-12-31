#!/usr/bin/env python3
"""Local same-origin Metro Madrid proxy; no API keys or fabricated predictions.

Run: python server.py --host 127.0.0.1 --port 8787
Rebuild the bundled official catalogue: python server.py --discover
"""
import argparse
from concurrent.futures import Future, ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from zoneinfo import ZoneInfo
from html.parser import HTMLParser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import ipaddress
import os
from pathlib import Path
import re
import threading
import time
from urllib.parse import parse_qs, unquote, urlsplit

import requests
import renfe_provider
from metro_platform import line6_platform, clean_line6_destination
from usage_log import UsageLog
from arrival_cache_settings import DEFAULT as DEFAULT_ARRIVAL_CACHE

ROOT = Path(__file__).resolve().parent
ORIGIN = 'https://www.metromadrid.es'
CATALOGUE = ROOT / 'data' / 'stations.json'
RENFE_CATALOGUE = ROOT / 'data' / 'renfe-stations.json'
TIMEOUT = (4, 10)


class UpstreamError(Exception):
    """The official source could not provide valid arrival data."""


class Node:
    def __init__(self, tag='', attrs=()):
        self.tag = tag
        self.attrs = dict(attrs)
        self.children = []

    @property
    def text(self):
        return ' '.join(' '.join(c.text if isinstance(c, Node) else c for c in self.children).split())

    def has(self, cls):
        return cls in self.attrs.get('class', '').split()

    def walk(self):
        yield self
        for child in self.children:
            if isinstance(child, Node):
                yield from child.walk()


class Document(HTMLParser):
    VOID = {'img', 'br', 'hr', 'input', 'meta', 'link', 'source', 'area', 'base', 'embed', 'param', 'wbr', 'col', 'track'}

    def __init__(self, html):
        super().__init__(convert_charrefs=True)
        self.root = Node()
        self.stack = [self.root]
        self.feed(html)
        self.close()

    def handle_starttag(self, tag, attrs):
        node = Node(tag, attrs)
        self.stack[-1].children.append(node)
        if tag not in self.VOID:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in self.VOID:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == tag:
                del self.stack[i:]
                break

    def handle_data(self, text):
        self.stack[-1].children.append(text)


def line_number(value):
    if re.search(r'\bramal\b', value):
        return 'R'
    match = re.search(r'(?:linea-|color__linea-)(\d+|ramal)', value)
    if match:
        return 'R' if match[1] == 'ramal' else match[1]
    match = re.search(r'\bml-?(\d)\b', value)
    return 'ML' + match[1] if match else ''


def parse_stations(html):
    stations = []
    for node in Document(html).root.walk():
        if not node.has('list-line__element'):
            continue
        descendants = list(node.walk())
        name = next((n.text for n in descendants if n.has('list-line__btn__text')), '')
        ids = [re.search(r'^/(?:en|es)/metro_(?:next_trains|map)/modal/(\d+)$', n.attrs.get('href', '')) for n in descendants]
        station_id = next((m[1] for m in ids if m), None)
        # Both map and next-trains links expose the station's Drupal modal ID.
        # Do not use estacion-* fragments, which are different CRTM identifiers.
        if name and station_id:
            lines = sorted({line_number(n.attrs.get('class', '') + ' ' + n.attrs.get('src', '')) for n in descendants if n.tag == 'img'} - {''})
            stations.append({'id': station_id, 'name': name, 'lines': lines})
    return stations


def official_get(path):
    url = ORIGIN + path
    for _ in range(4):
        response = requests.get(url, timeout=TIMEOUT, allow_redirects=False)
        response.raise_for_status()
        if response.status_code in (301, 302, 303, 307, 308):
            location = response.headers.get('Location', '')
            if location.startswith('/') and not location.startswith('//'):
                location = ORIGIN + location
            if not location.startswith(ORIGIN + '/'):
                raise UpstreamError('Unsafe official redirect')
            url = location
            continue
        if response.status_code != 200:
            raise UpstreamError('Unexpected official response')
        return response
    raise UpstreamError('Too many official redirects')


def discover_stations():
    """Follow actual line navigation links, never infer modal IDs from CRTM IDs."""
    seed = official_get('/en/linea/linea-3').text
    paths = {'/en/linea/linea-3'}
    for n in Document(seed).root.walk():
        if n.has('list__lineas__element'):
            paths.update(c.attrs['href'] for c in n.walk() if c.tag == 'a' and re.fullmatch(r'/en/(?:node/\d+|linea/[a-z0-9-]+)', c.attrs.get('href', '')))

    def fetch(path):
        if path == '/en/linea/linea-3':
            return path, seed
        error = None
        for lang in ['en', 'es']:
            try:
                return path, official_get(re.sub(r'^/en/', '/' + lang + '/', path)).text
            except (requests.RequestException, UpstreamError) as exc:
                error = exc
        raise UpstreamError('Catalogue discovery failed for ' + path) from error

    stations = {}
    sources = []
    with ThreadPoolExecutor(max_workers=4) as pool:
        for path, html in pool.map(fetch, sorted(paths)):
            found = parse_stations(html)
            sources.append({'url': ORIGIN + path, 'stations': len(found)})
            for station in found:
                existing = stations.setdefault(station['id'], station)
                existing['lines'] = sorted(set(existing['lines']) | set(station['lines']))
    if len(stations) < 200 or stations.get('410', {}).get('name') != 'Almendrales':
        raise UpstreamError('Incomplete official catalogue; refusing to overwrite')
    result = {'stations': sorted(stations.values(), key=lambda s: s['name'].casefold()),
              'discoveredAt': datetime.now(timezone.utc).isoformat(), 'sources': sources}
    CATALOGUE.parent.mkdir(parents=True, exist_ok=True)
    CATALOGUE.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return result


def metro_board_time(clock, now):
    """Resolve the website's Madrid wall clock across midnight and DST folds."""
    try:
        value = datetime.strptime(clock, '%H:%M:%S').time()
    except ValueError:
        return None
    zone = ZoneInfo('Europe/Madrid')
    today = now.astimezone(zone).date()
    candidates = []
    for offset in (-1, 0, 1):
        wall = datetime.combine(today + timedelta(days=offset), value)
        for fold in (0, 1):
            instant = wall.replace(tzinfo=zone, fold=fold).astimezone(timezone.utc)
            if instant.astimezone(zone).replace(tzinfo=None) == wall:
                candidates.append(instant)
    stamp = min(candidates, key=lambda dt: abs(dt-now))
    if stamp > now + timedelta(seconds=30) or now-stamp > timedelta(hours=12):
        return None
    return stamp.isoformat()


def parse_arrivals(commands, station, source):
    if not isinstance(commands, list):
        raise UpstreamError('Invalid official response')
    dialogs = [c for c in commands if isinstance(c, dict) and isinstance(c.get('data'), str) and c.get('command') in ('openDialog', 'insert')]
    arrivals = []
    updated = ''
    for command in dialogs:
        # Drupal's title is metadata, not trusted HTML and not an ID mapping.
        title = command.get('dialogOptions', {}).get('title', '')
        if title and not re.search(r'(?:Station|Estaci[oó]n)\s+' + re.escape(station['name']) + r'\s*$', title, re.I):
            raise UpstreamError('Official response station mismatch')
        destination = ''
        line = ''
        for node in Document(command['data']).root.walk():
            classes = node.attrs.get('class', '')
            if node.has('next-trains-last-update'):
                match = re.search(r'\b\d{2}:\d{2}:\d{2}\b', node.text)
                updated = match[0] if match else ''
            if node.tag == 'img':
                line = line_number(classes + ' ' + node.attrs.get('src', '')) or line
                destination = ''
            if node.tag == 'p' and re.search(r'(?:no forecast|sin previsi[oó]n|no hay previsi[oó]n|sin estimaci[oó]n)', node.text, re.I) and not any(c.has('tiempo-espera__minutos') for c in node.walk()):
                arrivals.append({'line': line, 'destination': destination, 'minutes': None, 'label': node.text})
            if node.has('tiempo-espera__destino') and node.text:
                destination = re.sub(r'^(?:Direction|Direcci[oó]n|Destino)\s*:?\s*', '', node.text, flags=re.I)
                line = line_number(classes) or line
            if node.has('tiempo-espera__minutos'):
                label = node.text
                match = re.search(r'(?<!\d)(\d+)\s*(?:min\b|minutos\b|minutes\b)', label, re.I)
                minutes = int(match[1]) if match else None
                if re.search(r'(?:train entering|tren entrando)', label, re.I):
                    minutes = 0
                arrivals.append({'line': line, 'destination': destination, 'minutes': minutes, 'label': label or 'Sin previsión'})
    if not arrivals:
        raise UpstreamError('No recognizable forecasts in the official response')
    fetched = datetime.now(timezone.utc)
    board_time = metro_board_time(updated, fetched)
    for row in arrivals:
        if board_time:
            row["boardUpdatedAt"] = board_time
        embedded = re.fullmatch(r'(.+?)\s*[-–—]\s*(?:And[eé]n|Platform)\s+(\d+)', str(row['destination']), re.I)
        if embedded:
            row['destination'], row['platform'] = embedded.groups()
        if row['line'] == '6':
            platform = line6_platform(row['destination'], row.get('platform'))
            if platform:
                row['platform'] = platform
                row['destination'] = clean_line6_destination(row['destination'])
    return {'station': {'id': str(station['id']), 'name': station['name']},
            'updatedAt': updated, 'fetchedAt': fetched.isoformat(timespec='seconds').replace('+00:00', 'Z'),
            'arrivals': arrivals, 'source': source}


def metro_failure(exc):
    if isinstance(exc, requests.HTTPError) and exc.response is not None:
        return f'HTTP {exc.response.status_code}'
    if isinstance(exc, requests.Timeout):
        return 'timeout'
    if isinstance(exc, requests.exceptions.SSLError):
        return 'tls'
    if isinstance(exc, requests.ConnectionError):
        return 'connection'
    if isinstance(exc, (ValueError, UpstreamError)) and str(exc) in ('No Metro app forecasts', 'No backup forecasts', 'No recognizable forecasts in the official response'):
        return 'empty'
    return 'invalid'


def fetch_arrivals(station, monitor=None):
    def attempt(source, read):
        started = time.monotonic()
        try:
            data = read()
        except (requests.RequestException, ValueError, UpstreamError) as exc:
            if monitor:
                monitor.source(source,time.monotonic()-started,metro_failure(exc))
            raise
        if monitor:
            monitor.source(source,time.monotonic()-started,None)
        return data

    error = None
    for lang in ('en', 'es'):
        path = '/' + lang + '/metro_next_trains/modal/' + station['id']
        try:
            return attempt(lang,lambda: parse_arrivals(official_get(path).json(), station, ORIGIN + path))
        except (requests.RequestException, ValueError, UpstreamError) as exc:
            error = exc
    if station.get('appId'):
        from app_provider import fetch_app_arrivals
        try:
            return attempt('xml',lambda: fetch_app_arrivals(station))
        except (requests.RequestException, ValueError) as exc:
            error = exc
    from metro_backup import STOPS, fetch_backup
    stop = STOPS.get(str(station.get('appId')))
    if stop:
        for provider in ('crtm', 'ok'):
            try:
                return attempt(provider, lambda: fetch_backup(provider, station, stop))
            except (requests.RequestException, ValueError) as exc:
                error = exc
    raise UpstreamError('Metro Madrid is temporarily unavailable; no predictions were invented.') from error


class ArrivalService:
    def __init__(self, stations, ttl=DEFAULT_ARRIVAL_CACHE, fetcher=None, cache_settings=None):
        self.stations = {str(s['id']): s for s in stations}
        self.fetcher = fetcher
        self.ttl = ttl
        self.cache_settings = cache_settings
        self.lock = threading.Lock()
        self.cache = {}
        self.inflight = {}
        self.capacity = threading.BoundedSemaphore(8)

    def cache_lifetime(self):
        return self.cache_settings.current() if self.cache_settings is not None else self.ttl

    def get(self, station_id):
        if station_id not in self.stations:
            raise ValueError('Unknown station ID')
        with self.lock:
            cached = self.cache.get(station_id)
            if cached and time.monotonic() - cached[0] < self.cache_lifetime():
                return cached[1]
            future = self.inflight.get(station_id)
            owner = future is None
            if owner:
                future = Future()
                self.inflight[station_id] = future
        if not owner:
            try:
                return future.result(timeout=32)
            except TimeoutError as exc:
                raise UpstreamError('Timed out waiting for Metro Madrid') from exc
        try:
            if not self.capacity.acquire(timeout=2):
                raise UpstreamError('Live source busy; please retry shortly')
            try:
                data = (self.fetcher or fetch_arrivals)(self.stations[station_id])
            finally:
                self.capacity.release()
            with self.lock:
                self.cache[station_id] = (time.monotonic(), data)
            future.set_result(data)
            return data
        except Exception as exc:
            future.set_exception(exc)
            raise
        finally:
            with self.lock:
                self.inflight.pop(station_id, None)


def log_usage(http, method, path, headers, peer):
    if http.usage_log is None:
        return
    parsed = urlsplit(path)
    language = headers.get('X-Anden-Language')
    mode = headers.get('X-Anden-Language-Mode')
    # Only actual app API calls extend usage sessions, not page loads,
    # assets, generic crawlers, unknown endpoints or HEAD probes.
    if (method != 'GET'
            or parsed.path not in ('/api/stations', '/api/arrivals', '/api/renfe/stations', '/api/renfe/arrivals')
            or language not in ('es', 'en', 'fr', 'uk', 'ru', 'zh')
            or mode not in ('auto', 'manual')):
        return
    ip = peer
    if ipaddress.ip_address(ip).is_loopback:
        forwarded = headers.get('X-Anden-Client-IP')
        if forwarded:
            try:
                ip = str(ipaddress.ip_address(forwarded))
            except ValueError:
                pass
    metadata = {'language': language, 'language_mode': mode}
    network = 'renfe' if parsed.path.startswith('/api/renfe/') else 'metro'
    service = http.renfe_service if network == 'renfe' else http.arrival_service
    ids = parse_qs(parsed.query).get('station', [])
    station_id = ids[0] if len(ids) == 1 else headers.get('X-Anden-Station-Id')
    station = service.stations.get(station_id)
    if station:
        metadata.update(station_id=str(station['id']), station_name=station['name'], network=network)
    http.usage_log.record(ip, headers.get('User-Agent', '')[:2048], metadata=metadata)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT / 'public'), **kwargs)

    def log_request(self, code='-', size='-'):
        try:
            log_usage(self.server, self.command, self.path, self.headers, self.client_address[0])
        except Exception as exc:
            self.log_error('Usage logging failed: %s', type(exc).__name__)

    def json_response(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def end_headers(self):
        if urlsplit(self.path).path.startswith('/admin/'):
            self.send_header('Cache-Control','no-store')
            self.send_header('Content-Security-Policy',"default-src 'self'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
        self.send_header('X-Frame-Options','DENY')
        self.send_header('Content-Security-Policy',"frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
        self.send_header('Referrer-Policy','no-referrer')
        super().end_headers()

    def do_POST(self):
        from admin_control import handle
        return handle(self)

    def do_GET(self):
        parsed = urlsplit(self.path)
        if parsed.path.startswith('/api/guide/'):
            from guide_pages import GuideStore, ALL_PATHS
            from incident_guides import IncidentGuides, PATHS as INCIDENT_PATHS
            from renfe_timetable import ScheduledBoards, ALL_PATHS as TIMETABLE_PATHS
            from bus_interval_pages import IntervalStore, is_interval_path
            if is_interval_path(parsed.path):
                if not hasattr(self.server,'intervals'):self.server.intervals=IntervalStore()
                status,content_type,data=self.server.intervals.response(parsed.path)
                self.send_response(status)
                self.send_header('Content-Type',content_type+'; charset=utf-8')
                self.send_header('Content-Length',str(len(data)))
                self.send_header('Cache-Control','public, max-age=300' if status==200 else 'no-store')
                if status==503:self.send_header('Retry-After','60')
                self.end_headers()
                if self.command!='HEAD':self.wfile.write(data)
                return
            if parsed.path in TIMETABLE_PATHS:
                dates=parse_qs(parsed.query,keep_blank_values=True).get('date',[])
                if len(dates)>1:return self.send_error(400)
                if not hasattr(self.server,'timetables'):self.server.timetables=ScheduledBoards()
                status,data=self.server.timetables.get(parsed.path,dates[0] if dates else None)
                self.send_response(status)
                self.send_header('Content-Type','text/html; charset=utf-8')
                self.send_header('Content-Length',str(len(data)))
                self.send_header('Cache-Control','public, max-age=60' if status==200 else 'no-store')
                if status==503:self.send_header('Retry-After','60')
                self.end_headers()
                if self.command!='HEAD':self.wfile.write(data)
                return
            dynamic=parsed.path in INCIDENT_PATHS
            if dynamic:
                if not hasattr(self.server,'incident_guides'):self.server.incident_guides=IncidentGuides(self.server)
                data=self.server.incident_guides.get(parsed.path)
            else:
                if parsed.path not in ALL_PATHS:return self.send_error(404)
                if not hasattr(self.server,'guides'):self.server.guides=GuideStore()
                data=self.server.guides.get(parsed.path)
            if data is None:return self.send_error(410)
            self.send_response(200)
            self.send_header('Content-Type','text/html; charset=utf-8')
            self.send_header('Content-Length',str(len(data)))
            self.send_header('Cache-Control','public, max-age=15' if dynamic else 'public, max-age=300')
            self.end_headers()
            if self.command!='HEAD':self.wfile.write(data)
            return
        control = getattr(self.server,'control',None)
        if parsed.path=='/api/bus/map-config':
            from map_settings import MODERN
            return self.json_response(200,{'version':control.map_settings.current() if control else MODERN})
        if control and parsed.path.startswith('/api/'):
            control.reload()
            if parsed.path in ('/api/stations','/api/renfe/stations'):
                return self.json_response(200,control.stations('renfe' if '/renfe/' in parsed.path else 'metro'))
        if parsed.path=='/api/incidents':
            networks = parse_qs(parsed.query).get('network',[])
            if networks not in (['metro'],['renfe']):
                return self.json_response(400,{'error':'Unknown network'})
            live=getattr(self.server,'incidents',None)
            result = (control.analysis.public(networks[0],live.get(networks[0]) if live else None) if control else
                      {'alerts':[], 'stale':True, 'updatedAt':None})
            if control and result['alerts'] and not result.get('stale'):
                from line_outages import annotate
                lines = control.stations('metro').get('lines', {}) if networks[0]=='metro' else {}
                result = annotate(result, networks[0], lines)
            return self.json_response(200,result)
        if parsed.path in ('/renfe','/metro'):
            self.send_response(308)
            self.send_header('Location', parsed.path+'/' + ('?' + parsed.query if parsed.query else ''))
            self.send_header('Content-Length', '0')
            self.end_headers()
            return
        if parsed.path == '/api/renfe/stations':
            return self.json_response(200, {'stations': list(self.server.renfe_service.stations.values())})
        if parsed.path == '/api/renfe/arrivals':
            ids = parse_qs(parsed.query, keep_blank_values=True).get('station', [])
            if len(ids) != 1 or not re.fullmatch(r'[0-9]{5}', ids[0]):
                return self.json_response(400, {'error': 'Supply one valid Renfe station ID'})
            try:
                return self.json_response(200, self.server.renfe_service.get(ids[0]))
            except ValueError as exc:
                return self.json_response(400, {'error': str(exc)})
            except (renfe_provider.RenfeUpstreamError, UpstreamError):
                return self.json_response(502, {'error': 'Renfe is temporarily unavailable.',
                                                'code': 'RENFE_UPSTREAM_UNAVAILABLE'})
        if parsed.path == '/api/stations':
            return self.json_response(200, {'stations': list(self.server.arrival_service.stations.values())})
        if parsed.path == '/api/arrivals':
            query = parse_qs(parsed.query)
            ids = query.get('station', [])
            if len(ids) != 1 or not re.fullmatch(r'\d{1,8}', ids[0]):
                return self.json_response(400, {'error': 'Supply one valid station ID'})
            try:
                return self.json_response(200, self.server.arrival_service.get(ids[0]))
            except ValueError as exc:
                return self.json_response(400, {'error': str(exc)})
            except UpstreamError as exc:
                return self.json_response(502, {'error': str(exc)})
        if parsed.path.startswith('/api/'):
            return self.json_response(404, {'error': 'Unknown endpoint'})
        if parsed.path=='/metro/':
            self.path='/index.html'+('?' + parsed.query if parsed.query else '')
            parsed=urlsplit(self.path)
        public = (ROOT / 'public').resolve()
        decoded = unquote(parsed.path)
        target = (public / decoded.lstrip('/')).resolve()
        if '\\' in decoded or '\x00' in decoded or '..' in Path(decoded).parts or not target.is_relative_to(public):
            return self.send_error(403)
        if target.is_dir() and not (target / 'index.html').is_file():
            return self.send_error(404)
        return super().do_HEAD() if self.command == 'HEAD' else super().do_GET()

    def do_HEAD(self):
        self.do_GET()


def services(usage_db=None, http=None):
    from types import SimpleNamespace
    if http is None:
        http = SimpleNamespace()
    catalogue = json.loads(CATALOGUE.read_text(encoding='utf-8'))
    http.arrival_service = ArrivalService(catalogue['stations'])
    renfe_catalogue = json.loads(RENFE_CATALOGUE.read_text(encoding='utf-8'))
    http.renfe_service = ArrivalService(renfe_catalogue['stations'], fetcher=renfe_provider.fetch_arrivals)
    http.usage_log = UsageLog(usage_db) if usage_db else None
    return http


def make_server(host='127.0.0.1', port=8787, usage_db=None):
    http = ThreadingHTTPServer((host, port), Handler)
    http.daemon_threads = True
    return services(usage_db, http)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--port', type=int, default=8787)
    parser.add_argument('--discover', action='store_true', help='Rebuild official bundled station catalogue and exit')
    args = parser.parse_args()
    if args.discover:
        catalogue = discover_stations()
        print(json.dumps({'stations': len(catalogue['stations']), 'sources': catalogue['sources']}, ensure_ascii=False))
        return
    http = services(usage_db=os.environ.get('ANDEN_USAGE_DB'))
    state = os.getenv('ANDEN_STATE')
    if state:
        from operations import Control
        from incidents import Incidents
        from admin_control import configured_origin
        http.control = Control(http,state,configured_origin())
        http.incidents = Incidents(lambda n:http.control.stations(n)['stations'],Path(state))
        http.incidents.start()
        if os.getenv('ANDEN_SCHEDULER_UID'):
            from scheduled_analysis import listen
            listen(http,int(os.environ['ANDEN_SCHEDULER_UID']))
    print(f'Madrid Metro PWA: http://{args.host}:{args.port}', flush=True)
    from aiohttp import web
    from async_api import create_app
    web.run_app(create_app(http),host=args.host,port=args.port,
                path=os.getenv('ANDEN_PROXY_SOCKET'),access_log=None,print=None)


if __name__ == '__main__':
    main()
