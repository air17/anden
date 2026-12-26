"""Build the Madrid Cercanías geographic paths from Renfe's original national GTFS.

Offline, manual: python scripts/build_renfe_geometry.py --zip fomento_transit.zip
No source requests at build/visit time; keep ZIP and effective date for replay.
"""
import argparse
from collections import defaultdict
import csv
from datetime import date
import io
import json
import math
from pathlib import Path
import re
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
SOURCE = 'https://data.renfe.com/es/dataset/horarios-cercanias'
DOWNLOAD = 'https://ssl.renfe.com/ftransit/Fichero_CER_FOMENTO/fomento_transit.zip'
LICENCE = 'https://creativecommons.org/licenses/by/4.0/'


def records(archive, name):
    """Renfe pads some headers as well as many values with spaces."""
    if archive.getinfo(name).file_size > 60_000_000:
        raise ValueError(f'Unexpectedly large {name}')
    with archive.open(name) as raw, io.TextIOWrapper(raw, encoding='utf-8-sig', newline='') as text:
        reader = csv.DictReader(text)
        reader.fieldnames = [name.strip() for name in reader.fieldnames]
        for row in reader:
            yield {k: v.strip() for k, v in row.items()}


def metric(point):
    return point[0] * 111100, point[1] * 84500


def distance(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    d = dx*dx + dy*dy
    t = max(0, min(1, ((p[0] - a[0])*dx + (p[1] - a[1])*dy)/d)) if d else 0
    return math.hypot(p[0] - a[0] - t*dx, p[1] - a[1] - t*dy)


def simplify(points):
    """RDP at 1.2 m + five-decimal rounding (<0.71 m diagonally in Madrid)."""
    xy = [metric(p) for p in points]
    keep = {0, len(xy) - 1}
    work = [(0, len(xy) - 1)]
    while work:
        a, b = work.pop()
        far, idx = 1.2, None
        for i in range(a + 1, b):
            d = distance(xy[i], xy[a], xy[b])
            if d > far:
                far, idx = d, i
        if idx is not None:
            keep.add(idx)
            work.extend(((a, idx), (idx, b)))
    dots = [tuple(round(x, 5) for x in points[i]) for i in sorted(keep)]
    return tuple(p for i, p in enumerate(dots) if i == 0 or p != dots[i-1])


def validate(lines, stations):
    # A station marker is not a track centreline. Allow 300 m for large stations
    # (observed max 82 m), but reject missing branches and geographical jumps.
    paths = {k: [[metric(p) for p in path] for path in parts] for k, parts in lines.items()}
    for key, parts in paths.items():
        if not parts or any(len(part) < 2 for part in parts):
            raise ValueError(f'Missing geometry for {key}')
    for station in stations:
        p = metric((station['lat'], station['lon']))
        for key in station['lines']:
            parts = paths[key.upper()]
            if min(distance(p, a, b) for part in parts for a, b in zip(part, part[1:])) > 300:
                raise ValueError(f"{station['name']} is not on official {key} geometry")
        if station['id'] in {'12006', '12023'}:  # Cercedilla and Cotos: ends of C9.
            if min(math.dist(p, q) for part in paths['C9'] for q in (part[0], part[-1])) > 300:
                raise ValueError('C9 endpoint mismatch')


def build_renfe_geometry(zip_path, station_catalogue=ROOT/'data/renfe-stations.json'):
    stations = json.loads(Path(station_catalogue).read_text(encoding='utf-8'))['stations']
    wanted = {k.upper() for station in stations for k in station['lines']}
    colors, shape_lines, raw_paths = defaultdict(set), defaultdict(set), defaultdict(dict)
    with ZipFile(zip_path) as z:
        routes = {}
        for r in records(z, 'routes.txt'):
            code = r['route_short_name'].upper()
            if r['route_id'].startswith('10T') and code in wanted:
                routes[r['route_id']] = code
                colors[code].add(r['route_color'].upper())
        for trip in records(z, 'trips.txt'):
            code = routes.get(trip['route_id'])
            if code:
                sid = trip['shape_id']
                if not sid.startswith('10_'):
                    raise ValueError(f'Missing/non-Madrid shape for {code}')
                shape_lines[sid].add(code)
        # Renfe publishes its own generic Guadalajara–Villalba trunk geometry
        # even when scheduled trips run under C8a/b. Never infer a shape from
        # station coordinates, or extend the generic line past Villalba.
        if 'C8' in wanted and 'C8' not in routes.values():
            shape_lines['10_C8'].add('C8')
            colors['C8'] = colors['C8A'] | colors['C8B']
        for point in records(z, 'shapes.txt'):
            sid = point['shape_id']
            if sid not in shape_lines:
                continue
            seq = int(point['shape_pt_sequence'])
            lat, lon = float(point['shape_pt_lat']), float(point['shape_pt_lon'])
            if not (39 < lat < 42 and -5.2 < lon < -2.7) or seq in raw_paths[sid]:
                raise ValueError(f'Invalid point or duplicate sequence in {sid}')
            raw_paths[sid][seq] = (lat, lon)
        source_date = date(*z.getinfo('shapes.txt').date_time[:3]).strftime('%Y%m%d')
    if set(shape_lines) != set(raw_paths):
        raise ValueError('Missing source shapes: ' + ','.join(sorted(set(shape_lines) - set(raw_paths))))
    palette = {}
    for key in sorted(wanted):
        codes = colors[key]
        if len(codes) != 1 or not re.fullmatch('[0-9A-F]{6}', next(iter(codes))):
            raise ValueError(f'Missing or inconsistent source colour for {key}')
        palette[key] = '#' + next(iter(codes))
    lines = defaultdict(set)
    for sid, keyed_points in sorted(raw_paths.items()):
        pts = tuple(point for _, point in sorted(keyed_points.items()))
        if len(pts) < 2:
            raise ValueError(f'Empty shape: {sid}')
        # Canonicalize orientation before simplifying to deduplicate reverse trips.
        path = simplify(min(pts, pts[::-1]))
        for key in shape_lines[sid]:
            lines[key].add(path)
    if set(lines) != wanted:
        raise ValueError(f'Incomplete coverage: {sorted(wanted - lines.keys())}')
    validate(lines, stations)
    return {
        'dates': [source_date],
        'source': {'producer': 'Renfe', 'url': SOURCE, 'download': DOWNLOAD, 'license': LICENCE,
                   'adaptation': 'Madrid GTFS shapes filtered, simplified and rounded by Andén.'},
        'colors': palette,
        'lines': {k: sorted(paths) for k, paths in sorted(lines.items())},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--zip', type=Path, required=True, help='Local original fomento_transit.zip')
    parser.add_argument('--stations', type=Path, default=ROOT/'data/renfe-stations.json')
    parser.add_argument('--output', type=Path, default=ROOT/'public/rail-map/renfe-geometry.mjs')
    args = parser.parse_args()
    data = build_renfe_geometry(args.zip, args.stations)
    output = '// Madrid GTFS shapes adapted from Renfe Data (CC BY 4.0); see source below.\nexport default '
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(output + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n',
                           encoding='utf-8')
    print(f"Renfe {data['dates'][0]}: {len(data['lines'])} lines, {args.output.stat().st_size} bytes")


if __name__ == '__main__':
    main()
