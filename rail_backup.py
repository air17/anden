"""Cercanías contingency board: local Madrid timetable and two shared Renfe feeds."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime
import json
import re
import sqlite3
import threading
import time
from zoneinfo import ZoneInfo

import requests
import renfe_directions as dirs

MADRID = ZoneInfo('Europe/Madrid')
UPDATES = 'https://gtfsrt.renfe.com/trip_updates.json'
POSITIONS = 'https://gtfsrt.renfe.com/vehicle_positions.json'
MAX_AGE = 120
_lock = threading.Lock()
_snapshot = None


class Unavailable(Exception):
    pass


def number(value):
    if type(value) is int or (isinstance(value, str) and re.fullmatch(r'-?[0-9]{1,12}', value)):
        return int(value)
    return None


def fresh(stamp, now):
    return stamp is not None and -30 <= now-stamp <= MAX_AGE


def index_feed(data, field, now):
    if not isinstance(data, dict) or not isinstance(data.get('header'), dict):
        return None, {}
    stamp = number(data['header'].get('timestamp'))
    if not fresh(stamp, now) or not isinstance(data.get('entity'), list):
        return None, {}
    result = {}
    for item in data['entity']:
        row = item.get(field) if isinstance(item, dict) else None
        if not isinstance(row, dict) or not isinstance(row.get('trip'), dict):
            continue
        trip = row['trip'].get('tripId')
        if not isinstance(trip, str) or not fresh(number(row.get('timestamp', stamp)), now):
            continue
        if row['trip'].get('startDate') not in (None, '') and not isinstance(row['trip']['startDate'], str):
            continue
        result[trip] = row
    return stamp, result


def download(url, field):
    try:
        deadline = time.monotonic() + 8
        with requests.get(url, timeout=(2,4), stream=True, allow_redirects=False) as response:
            if response.status_code != 200:
                return None, {}
            buf = bytearray()
            for block in response.iter_content(32768):
                buf.extend(block)
                if len(buf) > 5_000_000 or time.monotonic() > deadline:
                    return None, {}
            return index_feed(json.loads(buf), field, time.time())
    except (requests.RequestException, ValueError, RecursionError):
        return None, {}


def feeds():
    # One shared refresh, including negative results, across all stations.
    global _snapshot
    with _lock:
        if _snapshot is None or time.monotonic()-_snapshot[0] >= 20:
            with ThreadPoolExecutor(max_workers=2) as pool:
                rt = pool.submit(download, UPDATES, 'tripUpdate')
                gps = pool.submit(download, POSITIONS, 'vehicle')
                _snapshot = (time.monotonic(), rt.result(), gps.result())
        return tuple(pair if fresh(pair[0],time.time()) else (None,{}) for pair in _snapshot[1:])


def event_delay(event, planned):
    if isinstance(event, dict):
        when = number(event.get('time'))
        delta = when-planned if when is not None else number(event.get('delay'))
        if delta is not None and abs(delta) <= 7200:
            return delta
    return None


def changes_by_stop(update):
    changes = update.get('stopTimeUpdate')
    if not isinstance(changes, list):
        return {}
    return {s['stopId']:s for s in changes if isinstance(s,dict) and isinstance(s.get('stopId'),str)}


def predict(stops, index, update, handover=False):
    """Use only this trip, at or before this stop. Arrival != departure."""
    planned = stops[index][2]
    delay = number(update.get('delay'))
    if delay is not None and abs(delay)>7200:
        delay = None
    by_stop = changes_by_stop(update)
    for pos,(sid,arrival,departure) in enumerate(stops[:index+1]):
        change = by_stop.get(sid, {})
        relation = change.get('scheduleRelationship')
        if relation == 'SKIPPED':
            if pos == index:
                return None
            continue
        if relation == 'NO_DATA':
            delay = None
            continue
        delta = event_delay(change.get('departure'), departure)
        if delta is not None and pos == index:
            return planned+delta, 'realtime'
        if delta is None:
            delta = event_delay(change.get('arrival'), arrival)
        if delta is not None:
            delay = delta
    if delay is not None:
        if handover:
            # The incoming line ends here. Estimate its arrival, not a second
            # dwell on top of it. Only explicit departure updates are live.
            sid, arrival, _ = stops[index]
            direct = event_delay(by_stop.get(sid, {}).get('arrival'), arrival)
            return arrival + (direct if direct is not None else max(0,delay)), 'estimated'
        return planned+delay, 'estimated'
    return planned, 'schedule'


def iso(stamp):
    return datetime.fromtimestamp(stamp,MADRID).isoformat(timespec='seconds') if stamp else None


def matching(items, trip, day, route):
    item = items.get(trip, {})
    info = item.get('trip', {})
    if info.get('startDate') not in (None,'',day) or info.get('routeId') not in (None,'',route):
        return {}
    return item


def cancelled(update):
    return update.get('trip',{}).get('scheduleRelationship') in ('CANCELED','CANCELLED','DELETED')


def continuation(db, trip, day, sid, seq, departure, updates):
    # The outgoing segment must allow pickup here. Its own trip remains on the
    # board under its own line; never borrow its realtime status or platform.
    row = db.execute('SELECT t.trip,t.route FROM handovers h JOIN timetable t ON t.trip=h.outgoing '
                     'WHERE h.incoming=? AND t.day=? AND t.seq=? AND t.station=? '
                     'AND t.departure=? AND t.boarding=1', (trip,day,seq,sid,departure)).fetchone()
    if not row:
        return None
    outgoing, route = row
    update = matching(updates,outgoing,day,route)
    if cancelled(update) or changes_by_stop(update).get(sid,{}).get('scheduleRelationship') == 'SKIPPED':
        return None
    return db.execute('SELECT station FROM timetable WHERE trip=? AND day=? ORDER BY seq DESC LIMIT 1',
                      (outgoing,day)).fetchone()[0]


def build(db, station, now, feeds_data):
    sid = station['id']
    today = datetime.fromtimestamp(now,MADRID).strftime('%Y%m%d')
    if not db.execute('SELECT 1 FROM timetable WHERE day=? LIMIT 1',(today,)).fetchone():
        raise Unavailable('No current service calendar')
    (stamp, updates), (_, vehicles) = feeds_data
    arrivals, routes, destinations = [], {}, {}
    has_links = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='handovers'").fetchone()
    sql = ('SELECT t.trip,t.day,t.route,t.line,t.seq,r.stops,t.boarding,t.departure FROM timetable t '
           'JOIN runs r ON r.trip=t.trip WHERE t.station=? AND t.boarding IN (0,1) '
           'AND t.departure BETWEEN ? AND ? ORDER BY t.departure')
    for trip,day,route,line,seq,path,boarding,planned in db.execute(sql,(sid,now-7200,now+14400)):
        onward = None
        if not boarding:
            if not has_links:
                continue
            onward = continuation(db,trip,day,sid,seq,planned,updates)
            if not onward:
                continue
        update = matching(updates,trip,day,route)
        gps = matching(vehicles,trip,day,route)
        if cancelled(update):
            continue
        events = db.execute('SELECT station,arrival,departure,seq FROM timetable WHERE trip=? AND day=? ORDER BY seq',
                            (trip,day)).fetchall()
        index = next(j for j,r in enumerate(events) if r[3]==seq)
        stops = [r[:3] for r in events]
        if len(set(s[0] for s in stops)) != len(stops):
            continue
        forecast = predict(stops,index,update,handover=bool(onward))
        if forecast is None:
            continue
        when, kind = forecast
        if not now <= when <= now+7200:
            continue
        path = json.loads(path)
        destination, name = path[-1]
        if onward:
            if index != len(events)-1:
                continue
            destination = onward
            name = next((label for stop,label in path if stop==onward),None)
        if not name or destination == sid:
            continue
        routes[trip], destinations[trip] = route,destination
        vehicle = gps.get('vehicle')
        vehicle_id = vehicle.get('id') if isinstance(vehicle,dict) else None
        arrivals.append(dict(line=line, destination=name, platform=None, tripId=trip,
                             trainId=vehicle_id if isinstance(vehicle_id,str) else None,
                             scheduleAt=iso(stops[index][2]), departureAt=iso(when), minutes=int((when-now)//60),
                             nextMinutes=None, prediction=kind, realtime=kind=='realtime', active=bool(update or gps),
                             generatedAt=iso(stamp) if kind!='schedule' else None))
    arrivals.sort(key=lambda r: datetime.fromisoformat(r['departureAt']).timestamp())
    paths = dirs.enrich(arrivals,sid,routes,destinations)
    return dict(station=dict(id=sid,name=station['name']), backup=True, arrivals=arrivals, routes=paths,
                source=UPDATES if stamp else dirs.URL, generatedAt=iso(stamp), fetchedAt=iso(now),
                updatedAt=datetime.fromtimestamp(stamp,MADRID).strftime('%H:%M:%S') if stamp else '')


def fetch(station):
    try:
        with closing(sqlite3.connect(dirs.INDEX.as_uri()+'?mode=ro', uri=True, timeout=.2)) as db:
            data = feeds()
            return build(db,station,time.time(),data)
    except (sqlite3.Error, ValueError, OSError) as exc:
        raise Unavailable('GTFS timetable unavailable') from exc
