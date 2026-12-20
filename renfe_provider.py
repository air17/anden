"""Official Renfe station departure boards, independent of Metro forecasts."""
from datetime import datetime, timezone
import json
import math
from pathlib import Path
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
    return _read_json(url)


def _read_json(url):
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
    sid = station_id(station['id'])
    source = ORIGIN + BOARD_PATH + sid + '.json'
    data = official_json(source + '?v=' + str(time.time_ns() // 1_000_000))
    result = parse_arrivals(data, station, source)
    routes = {identifier(r.get('tripId')):text(r.get('routeId'))
              for r in data['estacion']['salidas'] if isinstance(r, dict)}
    destinations = {identifier(r.get('tripId')):identifier(r.get('destino'))
                    for r in data['estacion']['salidas'] if isinstance(r, dict)}
    result['routes'] = renfe_directions.enrich(result['arrivals'], sid, routes, destinations)
    return result, bool(data['estacion']['salidas'])


# Renfe stopId -> CRTM M5_Red IDESTACION, checked by coordinates and name.
OK_STOPS = json.loads((Path(__file__).parent / 'data/renfe-ok-stops.json').read_text())


def _ok_time(value):
    if not isinstance(value, str):
        return None
    try:
        stamp = datetime.fromisoformat(value.replace('Z', '+00:00'))
        return stamp.astimezone(timezone.utc) if stamp.tzinfo else None
    except (ValueError, OverflowError):
        return None


def _ok_board(station):
    sid = station_id(station['id'])
    stop = OK_STOPS.get(sid, '')
    if not re.fullmatch(r'5-[0-9]+', stop):
        raise RenfeUpstreamError('No OK Transporte stop')
    source = f'https://api-u.oktransit.app/v1/stops/madrid/{stop}/arrivals'
    data = _read_json(source)
    now = datetime.now(timezone.utc)
    stamp = _ok_time(data.get('currentTime')) if isinstance(data, dict) else None
    if not stamp or not -30 <= (now-stamp).total_seconds() <= 300 or not isinstance(data.get('arrivals'), list):
        raise RenfeUpstreamError('Invalid or stale OK Transporte board')
    generated = stamp.astimezone(MADRID)
    arrivals = []
    for row in data['arrivals']:
        if (not isinstance(row, dict) or str(row.get('transportTypeCode')) != '5'
                or row.get('cancelled') or row.get('isCancelled')):
            continue
        line = text(row.get('lineNumber')).upper().replace('-', '')
        if not re.fullmatch(r'C(?:[1-9]|10)[AB]?', line):
            continue
        if line.endswith(('A','B')):
            line = line[:-1] + line[-1].lower()
        dest = text(row.get('lineBound')).split('▶')[-1].strip()
        schedule = _ok_time(row.get('departureScheduledTime'))
        expected = _ok_time(row.get('departureExpectedTime')) or _ok_time(row.get('departureRealTime'))
        departure = expected or schedule
        if not dest or not departure:
            continue
        seconds = (departure-now).total_seconds()
        # Do not present tomorrow's service as the next live board.
        if not 0 <= seconds < 24*3600:
            continue
        platform = (identifier(row.get('platform')) or '').strip() or None
        arrivals.append(dict(line=line, destination=dest, platform=platform,
                             departureAt=departure.astimezone(MADRID).isoformat(),
                             scheduleAt=schedule.astimezone(MADRID).isoformat() if schedule else None,
                             realtime=expected is not None and row.get('isRealTime') is True,
                             generatedAt=generated.isoformat(), tripId=None,
                             trainId=identifier(row.get('vehicleId')), minutes=int(seconds//60), nextMinutes=None))
    if not arrivals:
        raise RenfeUpstreamError('No OK Transporte departures')
    arrivals.sort(key=lambda r: datetime.fromisoformat(r['departureAt']).timestamp())
    return dict(station=dict(id=sid, name=station['name']), source=source, arrivals=arrivals, routes=[],
                updatedAt=generated.strftime('%H:%M:%S'), generatedAt=generated.isoformat(),
                fetchedAt=now.isoformat(timespec='seconds').replace('+00:00','Z'))


def fetch_arrivals(station, monitor=None):
    previous = None
    for name, read in (('renfe_board', _renfe_board), ('renfe_ok', _ok_board)):
        start = time.monotonic()
        try:
            if name == 'renfe_board':
                board, had_predictions = read(station)
            else:
                board = read(station)
        except RenfeUpstreamError as exc:
            if monitor:
                monitor.source(name, time.monotonic()-start,
                               'empty' if str(exc) == 'No OK Transporte departures' else 'unavailable')
            if name == 'renfe_ok':
                if previous is not None:
                    return previous
                raise
            continue
        stale = (name == 'renfe_board' and had_predictions and
                 time.time() - datetime.fromisoformat(board['generatedAt']).timestamp() > 300)
        if monitor:
            monitor.source(name, time.monotonic()-start, 'outdated' if stale else None)
        if not stale:
            return board
        previous = board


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
