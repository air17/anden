"""Official Renfe station departure boards, independent of Metro forecasts."""
from datetime import datetime, timezone
import json
import math
import re
import time
from zoneinfo import ZoneInfo

import requests

import renfe_directions

ORIGIN = 'https://tiempo-real.renfe.com'
CATALOGUE_URL = ORIGIN + '/data/estaciones.geojson'
BOARD_PATH = '/renfe-json-cutter/write/salidas/estacion/'
MADRID = ZoneInfo('Europe/Madrid')
MAX_BYTES = 2_000_000
TIMEOUT = (4, 8)


class RenfeUpstreamError(Exception):
    """The official board was unavailable or invalid."""


def station_id(value):
    if not isinstance(value, str) or not re.fullmatch(r'[0-9]{5}', value):
        raise ValueError('Invalid Renfe station ID')
    return value


def official_json(url):
    """Only fixed official endpoints; never follow even same-origin redirects."""
    if url != CATALOGUE_URL and not re.fullmatch(re.escape(ORIGIN + BOARD_PATH) + r'\d{5}\.json\?v=\d+', url):
        raise RenfeUpstreamError('Unsafe Renfe URL')
    deadline = time.monotonic() + 16
    try:
        with requests.get(url, timeout=TIMEOUT, allow_redirects=False, stream=True) as response:
            if response.status_code != 200:
                raise RenfeUpstreamError('Unexpected Renfe status')
            size = response.headers.get('Content-Length')
            if size and (not size.isdigit() or int(size) > MAX_BYTES):
                raise RenfeUpstreamError('Oversized Renfe response')
            body = bytearray()
            for chunk in response.iter_content(chunk_size=16384):
                body.extend(chunk)
                if len(body) > MAX_BYTES or time.monotonic() > deadline:
                    raise RenfeUpstreamError('Oversized or slow Renfe response')
            return json.loads(body)
    except (requests.RequestException, ValueError, RecursionError) as exc:
        raise RenfeUpstreamError('Invalid Renfe response') from exc


def provider_time(value):
    """Full provider dates only: never invent a date for a clock-only value."""
    if not isinstance(value, str):
        return None
    try:
        naive = datetime.strptime(value, '%d-%m-%Y %H:%M:%S')
        aware = naive.replace(tzinfo=MADRID)
        # Reject the nonexistent wall-clock interval at the spring DST change.
        if aware.astimezone(timezone.utc).astimezone(MADRID).replace(tzinfo=None) != naive:
            return None
        return aware
    except ValueError:
        return None


def text(value):
    return value.strip() if isinstance(value, str) else ''


def identifier(value):
    return str(value) if isinstance(value, (str, int)) and not isinstance(value, bool) else None


def parse_arrivals(data, station, source, fetched_at=None):
    expected = station_id(station['id'])
    board = data.get('estacion') if isinstance(data, dict) else None
    generated = provider_time(data.get('fechaActualizacion')) if isinstance(data, dict) else None
    if (not isinstance(board, dict) or board.get('stopId') != expected
            or not isinstance(board.get('salidas'), list) or generated is None):
        raise RenfeUpstreamError('Invalid Renfe board or station mismatch')
    fetched = fetched_at or datetime.now(timezone.utc)
    if fetched.tzinfo is None:
        raise ValueError('fetched_at must be timezone aware')
    arrivals = []
    valid_rows = 0
    for row in board['salidas']:
        if not isinstance(row, dict):
            continue
        real = row.get('horaSalidaReal')
        departure = provider_time(real or row.get('horaSalida'))
        line, destination = text(row.get('linea')), text(row.get('destinoNombre'))
        if departure is None or not line or not destination:
            continue
        valid_rows += 1
        seconds = (departure.astimezone(timezone.utc) - fetched.astimezone(timezone.utc)).total_seconds()
        if seconds < 0:
            continue
        schedule = provider_time(row.get('horaSalidaPlanificada'))
        platform = identifier(row.get('via'))
        arrivals.append({'line': line, 'destination': destination,
                         'platform': platform.strip() or None if platform is not None else None,
                         'departureAt': departure.isoformat(),
                         'scheduleAt': schedule.isoformat() if schedule else None,
                         'realtime': bool(real), 'generatedAt': generated.isoformat(),
                         'tripId': identifier(row.get('tripId')), 'trainId': identifier(row.get('trenId')),
                         'minutes': math.floor(seconds / 60), 'nextMinutes': None})
    if board['salidas'] and not valid_rows:
        raise RenfeUpstreamError('No valid Renfe departures')
    arrivals.sort(key=lambda row: datetime.fromisoformat(row['departureAt']).timestamp())
    return {'station': {'id': expected, 'name': station['name']},
            'updatedAt': generated.strftime('%H:%M:%S'), 'generatedAt': generated.isoformat(),
            'fetchedAt': fetched.astimezone(timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z'),
            'source': source, 'arrivals': arrivals}


def _renfe_board(station):
    public_id = station_id(station['id'])
    # Renfe's public catalogue retains the old Vallecas code; its active
    # station board and static GTFS now publish the same stop under 70005.
    sid = '70005' if public_id == '70001' else public_id
    source = ORIGIN + BOARD_PATH + sid + '.json'
    data = official_json(source + '?v=' + str(time.time_ns() // 1_000_000))
    result = parse_arrivals(data, dict(station, id=sid), source)
    result['station']['id'] = public_id
    routes = {identifier(r.get('tripId')):text(r.get('routeId'))
              for r in data['estacion']['salidas'] if isinstance(r, dict)}
    destinations = {identifier(r.get('tripId')):identifier(r.get('destino'))
                    for r in data['estacion']['salidas'] if isinstance(r, dict)}
    # Preserve raw presence even when the time filter drops a past departure.
    result['_listedTrips'] = [trip for trip in routes if trip]
    result['routes'] = renfe_directions.enrich(result['arrivals'], sid, routes, destinations)
    return result, bool(data['estacion']['salidas'])


def fetch_arrivals(station, monitor=None):
    import rail_backup
    start = time.monotonic()
    primary = None
    station_id(station['id'])
    try:
        rail_backup.warm()
    except RuntimeError:
        pass  # The optional worker must not block the primary board.
    try:
        primary, _ = _renfe_board(station)
        stale = time.time() - datetime.fromisoformat(primary['generatedAt']).timestamp() > 300
        reason = 'outdated' if stale else None
    except RenfeUpstreamError:
        reason = 'unavailable'
    if monitor:
        monitor.source('renfe_board', time.monotonic()-start, reason)
    listed = primary.pop('_listedTrips', None) if primary else None
    if not reason:
        return rail_backup.supplement(primary, listed) if 'station' in primary else primary
    start = time.monotonic()
    try:
        backup = rail_backup.fetch(station)
    except rail_backup.Unavailable as exc:
        if monitor:
            monitor.source('renfe_gtfs', time.monotonic()-start, 'unavailable')
        if primary is not None:
            return primary
        raise RenfeUpstreamError('No departure board available') from exc
    if monitor:
        monitor.source('renfe_gtfs', time.monotonic()-start, None)
    return dict(backup, backupReason=reason)


def parse_catalogue(data):
    if not isinstance(data, dict) or not isinstance(data.get('features'), list):
        raise RenfeUpstreamError('Invalid Renfe catalogue')
    stations = {}
    for feature in data['features']:
        properties = feature.get('properties', {})
        if str(properties.get('NUCLEO')) != '10':
            continue
        sid = station_id(str(properties['CODIGO_ESTACION']))
        lon, lat = feature['geometry']['coordinates'][:2]
        if not all(isinstance(v, (int, float)) and math.isfinite(v) for v in (lat, lon)):
            raise RenfeUpstreamError('Invalid station coordinates')
        stations[sid] = {'id': sid, 'name': properties['NOMBRE_ESTACION'],
                         'lines': [line.strip() for line in properties['LINEAS'].split(',') if line.strip()],
                         'lat': lat, 'lon': lon}
    if not {'35702', '18000'} <= stations.keys():
        raise RenfeUpstreamError('Incomplete Madrid catalogue')
    return {'stations': sorted(stations.values(), key=lambda s: s['name'].casefold()),
            'source': CATALOGUE_URL, 'discoveredAt': datetime.now(timezone.utc).isoformat()}
