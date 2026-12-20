"""Madrid GTFS: build separately, query read-only, never block the board on a download."""
import math
import csv
import json
import io
import os
import sqlite3
import tempfile
import zipfile
from collections import defaultdict
from contextlib import closing
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import requests

INDEX = Path(os.getenv('ANDEN_GTFS_INDEX', '/var/cache/anden-gtfs/legs.db'))
URL = 'https://ssl.renfe.com/ftransit/Fichero_CER_FOMENTO/fomento_transit.zip'
# Reference runs in the blue (left) direction. Order, not compass or platform.
LEFT = {
    'C1': '18003 18000 18001 18002 17000 98003 98304 98305',
    'C2': '70200 70100 70002 18000 18001 18002 17000',
    'C3': '60200 60100 18000 18101 18002 17000',
    'C4': '37012 37001 60100 18000 18101 18002 17000 17001 17009',
    'C5': '35012 35010 37001 35702 18003 18000 35609 35608 35607',
    'C7': '70200 70100 70002 18000 18001 18002 17000 97201 97100 10005 10000',
    'C8': '70002 18000 18001 18002 17000 97201 97100 10100 10200',
    'C9': '12006 12020 12023',
    'C10': '10000 18005 18004 18003 18000 18001 18002 17000 98003 98304 98305',
}


def orientation(line, stops):
    family = line.rstrip('ab')
    if family not in LEFT or len(set(stops)) != len(stops):
        return None
    # Some C7/C10 trips run via a different tunnel. Use the actual Atocha leg.
    if '18000' in stops:
        i = stops.index('18000')
        departing = i + 1 < len(stops)
        neighbour = stops[i + 1] if departing else stops[i - 1]
        if neighbour in ('18001', '18101', '35609'):
            return 'left' if departing else 'right'
        if neighbour in ('18003', '60100', '70002'):
            return 'right' if departing else 'left'
        return None
    reference = LEFT[family].split()
    ranks = [reference.index(stop) for stop in stops if stop in reference]
    if len(ranks) >= 2:
        if ranks == sorted(ranks):
            return 'left'
        if ranks == sorted(ranks, reverse=True):
            return 'right'
    return None


def through_run(sequence, block):
    # Renfe splits e.g. C2/C8 at Chamartín. A vehicle block alone does not
    # guarantee through service: require the very same timed, numbered stop.
    result = sequence
    for _ in range(len(block)):
        previous = [s for s in block if len(s)>1 and s[-1]==result[0] and s[0][0]<result[0][0]]
        following = [s for s in block if len(s)>1 and s[0]==result[-1] and s[-1][0]>result[-1][0]]
        if len(previous)==1:
            result = previous[0][:-1] + result
        elif len(following)==1:
            result = result + following[0][1:]
        else:
            break
    return result


def itinerary(stops, station, destination):
    ids = [s[0] for s in stops]
    if ids.count(station)!=1 or ids.count(destination)!=1:
        return None
    current, end = ids.index(station), ids.index(destination)
    if current >= end or not all(name for _, name in stops[:end+1]):
        return None
    return {'stops':[name for _, name in stops[:end+1]], 'stopIds':ids[:end+1], 'current':current}


def handovers(sequences, trips, routes):
    """One unique cross-line continuation in the same service and vehicle block.

    Sharing a platform or departure minute alone is never sufficient. Include
    the stop sequence in the key: a turnback restarts the numbering.
    """
    starts, ends = defaultdict(list), defaultdict(list)
    for trip, stops in sequences.items():
        _, service, block = trips[trip]
        if not block or len(stops) < 2 or stops[0][0] >= stops[-1][0]:
            continue
        starts[service, block, stops[0]].append(trip)
        ends[service, block, stops[-1]].append(trip)
    result = {}
    for key in ends.keys() & starts.keys():
        if len(ends[key]) != 1 or len(starts[key]) != 1:
            continue
        first, second = ends[key][0], starts[key][0]
        if routes[trips[first][0]] != routes[trips[second][0]]:
            result[first] = second
    return result


def metres(lat, lon):
    # Local metric plane for the Madrid network; coordinates in north/east metres.
    return ((lat-40)*111100, (lon+4)*84600)


def project(point, line):
    """Cross-track error and distance along a polyline with cumulative metres."""
    x,y = point
    best = (math.inf,0.)
    for (a,b,start),(c,d,end) in zip(line,line[1:]):
        dx,dy = c-a,d-b
        size = dx*dx+dy*dy
        if not size:
            continue
        fraction = min(1.,max(0.,((x-a)*dx+(y-b)*dy)/size))
        error = math.hypot(x-a-dx*fraction,y-b-dy*fraction)
        best = min(best,(error,start+fraction*(end-start)))
    return best


def track_geometry(stations, shape):
    if len(stations)<2 or not all(stations) or len(shape)<2:
        return None
    line = []
    for lat,lon in shape:
        x,y = metres(lat,lon)
        length = line[-1][2]+math.dist(line[-1][:2],(x,y)) if line else 0.
        line.append((x,y,length))
    points = [metres(*s) for s in stations]
    offsets = [project(p,line) for p in points]
    if any(error>350 for error,_ in offsets):
        return None
    marks = [m for _,m in offsets]
    # Some published shape IDs have the opposite orientation to the trip.
    if marks[-1]<marks[0]:
        length = line[-1][2]
        line = [(x,y,length-m) for x,y,m in reversed(line)]
        marks = [length-m for m in marks]
    if any(b<=a for a,b in zip(marks,marks[1:])):
        return None
    return points,marks,line


def create_index(db):
    db.execute('CREATE TABLE tracks(id INTEGER PRIMARY KEY, geometry TEXT NOT NULL)')
    db.execute('CREATE TABLE trip_track(trip TEXT PRIMARY KEY, track INTEGER NOT NULL)')
    db.execute('CREATE TABLE handovers(incoming TEXT PRIMARY KEY, outgoing TEXT UNIQUE NOT NULL)')
    db.execute('CREATE TABLE timetable(trip TEXT,day TEXT,station TEXT,seq INTEGER,'
               'arrival INTEGER,departure INTEGER,boarding INTEGER,route TEXT,line TEXT,'
               'PRIMARY KEY(trip,day,seq)) WITHOUT ROWID')
    db.execute('CREATE INDEX by_stop ON timetable(station,boarding,departure)')
    db.execute('CREATE TABLE runs(trip TEXT PRIMARY KEY, stops TEXT NOT NULL)')
    db.execute('CREATE TABLE legs(trip,route,line,station,scheduled,side,following,'
               'PRIMARY KEY(trip,station,scheduled)) WITHOUT ROWID')


def lookup(db, trip, route, line, station, planned):
    if not (trip and route and planned):
        return {}
    result = db.execute('SELECT side,following FROM legs WHERE trip=? AND station=? '
                        'AND scheduled=? AND route=? AND line=?',
                        (trip, station, planned.strftime('%Y-%m-%dT%H:%M'), route, line)).fetchone()
    return dict(direction=result[0], nextStop=result[1]) if result else {}


def enrich(arrivals, station, routes, destinations):
    paths, indices = [], {}
    try:
        with closing(sqlite3.connect(INDEX.as_uri()+'?mode=ro', uri=True, timeout=0.1)) as db:
            has_runs = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='runs'").fetchone()
            for row in arrivals:
                if row['scheduleAt']:
                    trip = row['tripId']
                    match = lookup(db, trip, routes.get(trip), row['line'], station,
                                   datetime.fromisoformat(row['scheduleAt']))
                    if not match:
                        continue
                    row.update(match)
                    if not has_runs:
                        continue
                    run = db.execute('SELECT stops FROM runs WHERE trip=?', (trip,)).fetchone()
                    path = itinerary(json.loads(run[0]), station, destinations.get(trip)) if run else None
                    if path:
                        key = (tuple(path['stopIds']),path['current'])
                        if key not in indices:
                            indices[key] = len(paths)
                            paths.append(path)
                        row['routeIndex'] = indices[key]
    except (sqlite3.Error, ValueError):
        pass  # An absent or damaged index must not hide a departure.
    return paths


def rows(archive, name):
    with archive.open(name+'.txt') as file:
        reader = csv.reader(io.TextIOWrapper(file, encoding='utf-8-sig'))
        header = [field.strip() for field in next(reader)]
        for values in reader:
            if values:
                yield dict(zip(header, (value.strip() for value in values)))


def epoch(midnight, clock):
    hours, minutes, seconds = map(int, clock.split(':'))
    wall = midnight + timedelta(hours=hours, minutes=minutes, seconds=seconds)
    return int(wall.replace(tzinfo=ZoneInfo('Europe/Madrid')).timestamp())


def build(archive, db, today):
    create_index(db)
    services = defaultdict(list)
    for row in rows(archive, 'calendar'):
        for delta in range(-1, 4):
            day = today + timedelta(days=delta)
            if (row['start_date'] <= day.strftime('%Y%m%d') <= row['end_date']
                    and row[day.strftime('%A').lower()] == '1'):
                services[row['service_id']].append(day)
    if 'calendar_dates.txt' in archive.namelist():
        for row in rows(archive, 'calendar_dates'):
            day = datetime.strptime(row['date'], '%Y%m%d').date()
            if -1 <= (day-today).days <= 3:
                dates = services[row['service_id']]
                if row['exception_type'] == '1' and day not in dates:
                    dates.append(day)
                if row['exception_type'] == '2' and day in dates:
                    dates.remove(day)
    routes = {r['route_id']:r['route_short_name'] for r in rows(archive,'routes')
              if r['route_id'].startswith('10T')}
    trips, shape_ids, names, coords = {}, {}, {}, {}
    for t in rows(archive,'trips'):
        if t['route_id'] in routes and t['service_id'] in services:
            trip = t['trip_id']
            trips[trip] = t['route_id'],t['service_id'],t.get('block_id') or trip
            shape_ids[trip] = t.get('shape_id')
    for r in rows(archive,'stops'):
        names[r['stop_id']] = r['stop_name']
        try:
            coords[r['stop_id']] = float(r['stop_lat']),float(r['stop_lon'])
        except (KeyError,ValueError,TypeError):
            continue
    shapes, tracks = defaultdict(list), {}
    needed = set(shape_ids.values())
    if 'shapes.txt' in archive.namelist():
        for r in rows(archive,'shapes'):
            if r.get('shape_id') in needed:
                try:
                    shapes[r['shape_id']].append((int(r['shape_pt_sequence']),float(r['shape_pt_lat']),float(r['shape_pt_lon'])))
                except (KeyError,ValueError,TypeError):
                    continue
    events = {}
    sequences = defaultdict(list)
    for r in rows(archive,'stop_times'):
        if r['trip_id'] in trips:
            events[r['trip_id'], int(r['stop_sequence'])] = (r.get('arrival_time') or r['departure_time'], r.get('pickup_type') != '1')
            sequences[r['trip_id']].append((int(r['stop_sequence']),r['stop_id'],r['departure_time']))
    blocks = defaultdict(list)
    for trip, sequence in sequences.items():
        sequence.sort()
        blocks[trips[trip][1:]].append(sequence)
    db.executemany('INSERT INTO handovers VALUES (?,?)', handovers(sequences, trips, routes).items())
    for trip, sequence in sequences.items():
        route, service, block = trips[trip]
        line = routes[route]
        side = orientation(line, [s[1] for s in sequence])
        if len(set(s[0] for s in sequence)) != len(sequence):
            continue
        # A terminal is not boardable by default. Only a verified continuation
        # can expose its incoming line at the shared stop.
        for day in services[service]:
            midnight = datetime.combine(day, datetime.min.time())
            for seq, stop, clock in sequence:
                arrival, pickup = events[trip, seq]
                if not clock or not arrival:
                    continue
                db.execute('INSERT INTO timetable VALUES (?,?,?,?,?,?,?,?,?)',
                           (trip, day.strftime('%Y%m%d'), stop, seq, epoch(midnight, arrival),
                            epoch(midnight, clock), pickup and seq != sequence[-1][0], route, line))
        shape = shape_ids[trip]
        key = shape,tuple(s for _,s,_ in sequence)
        if key not in tracks:
            geometry = track_geometry([coords.get(s) for s in key[1]],
                                      [(x,y) for _,x,y in sorted(shapes[shape])])
            tracks[key] = (db.execute('INSERT INTO tracks(geometry) VALUES (?)',
                                      (json.dumps(geometry),)).lastrowid if geometry else None)
        if tracks[key]:
            db.execute('INSERT INTO trip_track VALUES (?,?)',(trip,tracks[key]))
        full = through_run(sequence, blocks[service,block])
        db.execute('INSERT INTO runs VALUES (?,?)', (trip,json.dumps([(s,names.get(s)) for _,s,_ in full],ensure_ascii=False)))
        # The handover stop is also a departure under the first line's trip ID.
        side = orientation(line, [s[1] for s in full]) or side
        start = full.index(sequence[0])
        for (_, station, clock), (_, following, _) in zip(sequence, full[start+1:]):
            if not clock or not names.get(following):
                continue
            hours, minutes, seconds = map(int, clock.split(':'))
            for day in services[service]:
                when = datetime.combine(day, datetime.min.time()) + timedelta(hours=hours, minutes=minutes, seconds=seconds)
                db.execute('INSERT INTO legs VALUES (?,?,?,?,?,?,?)', (trip,route,line,station,
                           when.strftime('%Y-%m-%dT%H:%M'),side,names[following]))
    if not db.execute("SELECT 1 FROM legs WHERE station='18000' AND scheduled LIKE ? LIMIT 1",
                      (today.isoformat()+'%',)).fetchone():
        raise ValueError('No current Madrid departures in GTFS')
    db.commit()
    print('Madrid GTFS legs:', db.total_changes)


def publish(source):
    with tempfile.TemporaryDirectory(dir=INDEX.parent) as tmp:
        staging = Path(tmp)/'legs.db'
        with zipfile.ZipFile(source) as archive, closing(sqlite3.connect(staging)) as db:
            if sum(item.file_size for item in archive.infolist()) > 800_000_000:
                raise ValueError('Oversized GTFS')
            build(archive, db, datetime.now(ZoneInfo('Europe/Madrid')).date())
        staging.chmod(0o644)
        staging.replace(INDEX)


if __name__ == '__main__':
    with tempfile.TemporaryFile() as output, requests.get(URL, stream=True, timeout=(5,30), allow_redirects=False) as response:
        response.raise_for_status()
        for block in response.iter_content(65536):
            output.write(block)
            if output.tell() > 50_000_000:
                raise ValueError('Oversized GTFS download')
        publish(output)
