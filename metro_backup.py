"""Secondary Metro boards. GIS appId -> CRTM M4_Red/M10_Red IDESTACION.
One stop per station; prefer conventional Metro at mixed interchanges.
"""
from datetime import datetime, timezone
import json
import unicodedata
from pathlib import Path
from zoneinfo import ZoneInfo

import requests
from metro_platform import line6_platform, clean_line6_destination

STOPS = json.loads((Path(__file__).parent / 'data/crtm-stops.json').read_text())
CRTM = 'https://www.crtm.es/widgets/api/GetStopsTimes.php?codStop={}&type=1&orderBy=2&stopTimesByIti=3'
OK = 'https://api-u.oktransit.app/v1/stops/madrid/{}/arrivals'


def name_key(name):
    text = unicodedata.normalize('NFD', ' '.join(name.split()).casefold())
    return ''.join(c for c in text if not unicodedata.combining(c))


NAMES = {name_key(s['name']):s['name'] for s in
         json.loads((Path(__file__).parent / 'data/stations.json').read_text())['stations']}


def obj(value):
    return value if isinstance(value, dict) else {}


def instant(value):
    if isinstance(value, str):
        try:
            dt = datetime.fromisoformat(value.replace('Z', '+00:00'))
            if dt.tzinfo:
                return dt.astimezone(timezone.utc)
        except (ValueError, OverflowError):
            pass
    return None


def parse_board(provider, payload, station, stop, url, now):
    mode = stop.split('_')[0]
    if provider == 'crtm':
        data = obj(obj(payload).get('stopTimes'))
        if obj(data.get('stop')).get('codStop') != stop:
            raise ValueError('CRTM stop mismatch')
        stamp = instant(data.get('actualDate'))
        trips = obj(data.get('times')).get('Time', [])
        if isinstance(trips, dict):
            trips = [trips]
    else:
        stamp = instant(obj(payload).get('currentTime'))
        trips = obj(payload).get('arrivals')
    if not stamp or not -30 <= (now-stamp).total_seconds() <= 90 or not isinstance(trips, list):
        raise ValueError('Invalid or stale board')
    groups = {}
    for trip in trips:
        if not isinstance(trip, dict):
            continue
        if provider == 'crtm':
            detail = obj(trip.get('line'))
            if str(detail.get('codMode', mode)) != mode:
                continue
            line = str(detail.get('shortDescription', ''))
            dest = trip.get('destination') or obj(trip.get('destinationStop')).get('name')
            eta = instant(trip.get('time'))
        else:
            if (str(trip.get('transportTypeCode')) != mode or trip.get('isRealTime') is not True
                    or trip.get('cancelled') or trip.get('isCancelled')):
                continue
            line = str(trip.get('lineNumber', ''))
            dest = trip.get('lineBound')
            eta = instant(trip.get('departureExpectedTime')) or instant(trip.get('departureRealTime'))
        line = line.strip().upper()
        if line.isdigit():
            line = line.lstrip('0') or 'R'
        if mode == '10' and line in ('1','2','3'):
            line = 'ML' + line
        if line not in station['lines'] or not isinstance(dest, str) or not dest.strip() or not eta:
            continue
        seconds = (eta-stamp).total_seconds()
        if 0 <= seconds <= 6*3600 and (now-eta).total_seconds() < 60:
            name = NAMES.get(name_key(dest), dest.strip())
            platform = None
            if line == "6":
                platform = line6_platform(name, crtm_direction=trip.get("direction") if provider == "crtm" else None)
                if platform:
                    name = NAMES.get(name_key(clean_line6_destination(name)), clean_line6_destination(name))
            groups.setdefault((line, name, platform), []).append(eta)
    if not groups:
        raise ValueError('No backup forecasts')
    rows = []
    for (line, dest, platform), times in groups.items():
        times.sort()
        rows.append(dict(line=line, destination=dest,
                         arrivalAt=times[0].isoformat(),
                         nextArrivalAt=times[1].isoformat() if len(times)>1 else None,
                         minutes=int((times[0]-stamp).total_seconds() // 60),
                         nextMinutes=int((times[1]-stamp).total_seconds() // 60) if len(times)>1 else None,
                         label='', platform=platform, generatedAt=None, registeredAt=stamp.isoformat()))
    return dict(station=dict(id=str(station['id']), name=station['name']), arrivals=rows,
                updatedAt=stamp.astimezone(ZoneInfo('Europe/Madrid')).strftime('%H:%M:%S'),
                fetchedAt=now.isoformat(timespec='seconds').replace('+00:00','Z'), source=url)


def fetch_backup(provider, station, stop):
    url = CRTM.format(stop) if provider == 'crtm' else OK.format(stop.replace('_','-'))
    response = requests.get(url, timeout=(2, 4), allow_redirects=False)
    response.raise_for_status()
    if response.status_code != 200 or len(response.content) > 1024*1024:
        raise ValueError('Invalid backup response')
    return parse_board(provider, response.json(), station, stop, url, datetime.now(timezone.utc))
