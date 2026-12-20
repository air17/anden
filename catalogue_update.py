"""Refresh Madrid station data. Dry run by default; --publish replaces one snapshot."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
import logging
import os
from pathlib import Path
import re
import tempfile
import unicodedata
from urllib.parse import urljoin, urlsplit

import requests

from server import Document, ORIGIN, line_number, parse_stations

DATA = Path(__file__).resolve().parent / 'data'
CACHE = Path('/var/cache/anden-catalogues/catalogues.json')
GIS = ('https://gisserver.metromadrid.net/arcgis/rest/services/Mapas/'
       'MapaParaConsultaWM/MapServer/2/query?f=json&where=1%3D1&outFields=*&outSR=4326&returnGeometry=true')
RENFE = 'https://tiempo-real.renfe.com/data/estaciones.geojson'
PALETTE = 'https://tiempo-real.renfe.com/renfe-visor/lineas.geojson'


def publish(path, snapshot):
    with tempfile.NamedTemporaryFile(dir=path.parent, mode='w', encoding='utf-8', delete=False) as out:
        temp = Path(out.name)
        try:
            json.dump(snapshot, out, ensure_ascii=False, allow_nan=False, separators=(',', ':'))
            out.flush()
            os.fchmod(out.fileno(), 0o644)
            os.fsync(out.fileno())
            out.close()
            os.replace(temp, path)
        finally:
            temp.unlink(missing_ok=True)


def key(name):
    return ''.join(ch for ch in unicodedata.normalize('NFD', name.casefold()) if ch.isalnum())


def enrich(rows, features, previous):
    old = {s['id']: s for s in previous}
    by_name, by_code = {}, {}
    for feature in features:
        attrs, point = feature['attributes'], feature['geometry']
        name, code = key(attrs['Estacion']), str(attrs['CodigoEstacion'])
        if not (39.8 < point['y'] < 41.1 and -4.6 < point['x'] < -2.9):
            raise ValueError('Invalid GIS coordinates: ' + name)
        if name in by_name or code in by_code:
            raise ValueError('Ambiguous GIS station: ' + name)
        by_name[name] = by_code[code] = dict(appId=code, lat=point['y'], lon=point['x'])
    for row in rows:
        prior = old.get(row['id'])
        match = by_name.get(key(row['name']))
        if prior:
            # GIS sometimes uses a longer station name. Never remap a known ID by name alone.
            if match and match['appId'] != prior['appId']:
                raise ValueError('GIS ID changed for ' + row['name'])
            match = by_code.get(prior['appId'], prior)
        if not match:
            raise ValueError('Missing GIS match: ' + row['name'])
        row.update({field: match[field] for field in ('appId', 'lat', 'lon')})


# First run without a cache: last verified official badge fills.
DEFAULTS = {
    '1': '#67C0DD', '2': '#E0292F', '3': '#FDD700', '4': '#CF7700',
    '5': '#98BE13', '6': '#C0BAB0', '7': '#F19C0C', '8': '#EBA6C9',
    '9': '#9E2F8A', '10': '#005FA9', '11': '#009739', '12': '#AF9F00',
    'R': '#005FA9', 'ML1': '#5F87C0', 'ML2': '#9E2F8A', 'ML3': '#E34A3A',
    'C1': '#75B2E0', 'C2': '#00943D', 'C3': '#952585', 'C4': '#2C2A86',
    'C4a': '#2C2A86', 'C4b': '#2C2A86', 'C5': '#FECB00', 'C7': '#E5202A',
    'C8': '#868584', 'C8a': '#868584', 'C8b': '#868584', 'C9': '#936037', 'C10': '#BCCF00',
}
HEX = re.compile(r'#[0-9A-Fa-f]{6}')
SOURCE_ERRORS = (requests.RequestException, ValueError, TypeError, KeyError, IndexError, AttributeError)


def download(url):
    origin = urlsplit(url).netloc
    for _ in range(4):
        with requests.get(url, timeout=(5, 15), allow_redirects=False, stream=True) as response:
            if response.is_redirect:
                url = urljoin(url, response.headers['Location'])
                if urlsplit(url).scheme != 'https' or urlsplit(url).netloc != origin:
                    raise ValueError('Unsafe redirect')
                continue
            response.raise_for_status()
            if response.status_code != 200:
                raise ValueError('Unexpected HTTP status')
            body = bytearray()
            for chunk in response.iter_content(65536):
                body.extend(chunk)
                if len(body) > 5_000_000:
                    raise ValueError('Oversized catalogue response')
            return body.decode('utf-8-sig')
    raise ValueError('Too many redirects')


def page(path):
    for lang in ('en', 'es'):
        try:
            html = download(ORIGIN + '/' + lang + path[3:])
            rows = parse_stations(html)
            if not rows:
                raise ValueError('No stations at ' + path)
            return html, rows
        except SOURCE_ERRORS:
            if lang == 'es':
                raise


def navigation(html):
    links = {}
    for node in Document(html).root.walk():
        if not node.has('list__lineas__element'):
            continue
        for anchor in node.walk():
            href = anchor.attrs.get('href', '')
            if not re.fullmatch(r'/(en|es)/(node/\d+|linea/[a-z0-9-]+)', href):
                continue
            for image in anchor.walk():
                src = image.attrs.get('src', '')
                if re.fullmatch(r'/[\w/-]+/icons-line/[\w-]+\.svg', src):
                    line = line_number(src)
                    if line:
                        links[line] = (href, src)
    if '3' not in links:
        raise ValueError('Missing line navigation')
    return links


def icon_color(src):
    try:
        svg = download(ORIGIN + src)
        for color in re.findall(r'fill="(#[a-fA-F0-9]{6})"', svg):
            if color.upper() not in ('#FEFEFE', '#FFFFFF'):
                return color.upper()
        raise ValueError('Missing icon fill')
    except SOURCE_ERRORS as exc:
        logging.warning('Keeping previous fill for %s: %s', src, exc)


def madrid(url):
    field = 'NUCLEO' if url == RENFE else 'IDNUCLEO'
    for feature in json.loads(download(url))['features']:
        props = feature['properties']
        if str(props[field]) == '10':
            yield props, feature


def renfe_stations():
    rows = []
    for props, feature in madrid(RENFE):
        lon, lat = feature['geometry']['coordinates'][:2]
        rows.append(dict(id=str(props['CODIGO_ESTACION']), name=props['NOMBRE_ESTACION'].strip(),
                         lines=[s.strip() for s in props['LINEAS'].split(',')], lat=lat, lon=lon))
    return rows


def renfe_colors():
    try:
        colors = {p['CODIGO']: p['COLOR'].upper() for p, _ in madrid(PALETTE)}
        if not colors or not all(re.fullmatch(r'C[0-9]{1,3}[a-z]?', k) and HEX.fullmatch(v)
                                 for k, v in colors.items()):
            raise ValueError('Invalid colors')
        return colors
    except SOURCE_ERRORS as exc:
        logging.warning('Keeping previous Renfe colors: %s', exc)
        return {}


def build(previous):
    colors = DEFAULTS | previous.get('colors', {})
    html, seed = page('/en/linea/linea-3')
    links = navigation(html)
    lines, stations = {}, {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        renfe = pool.submit(renfe_stations)
        gis = pool.submit(download, GIS)
        palette = pool.submit(renfe_colors)
        pages = {k: pool.submit(page, href) for k, (href, _) in links.items() if k != '3'}
        icons = {k: pool.submit(icon_color, src) for k, (_, src) in links.items()}
        for line in links:
            rows = seed if line == '3' else pages[line].result()[1]
            lines[line] = [row['id'] for row in rows]
            for row in rows:
                station = stations.setdefault(row['id'], row)
                if key(station['name']) != key(row['name']):
                    raise ValueError('Conflicting Drupal ID ' + row['id'])
                # Linked interchanges can include lines not in this station's own diagram.
                station['lines'] = sorted(set(station['lines']) | set(row['lines']) | {line})
        for line, icon in icons.items():
            if color := icon.result():
                colors[line] = color
        colors.update(palette.result())
    metro = list(stations.values())
    try:
        features = json.loads(gis.result())['features']
        if not features:
            raise ValueError('Empty GIS')
        enrich(metro, features, previous['metro'])
    except SOURCE_ERRORS as exc:
        logging.warning('Keeping previous coordinates and app IDs: %s', exc)
        enrich(metro, [], previous['metro'])
    def by_name(row):
        return row['name'].casefold()
    return dict(metro=sorted(metro, key=by_name), renfe=sorted(renfe.result(), key=by_name),
                lines=lines, colors=colors, updatedAt=datetime.now(timezone.utc).isoformat())


def bundled():
    return {network: json.loads((DATA / file).read_bytes())['stations']
            for network, file in [('metro', 'stations.json'), ('renfe', 'renfe-stations.json')]}


def validate(snapshot, previous):
    # Deletions require review: a partial response must not erase stations or transfers.
    lines, colors = snapshot['lines'], snapshot['colors']
    for line, color in colors.items():
        if not re.fullmatch(r'(?:ML|C)?[0-9]{1,3}[a-z]?|R', line) or not HEX.fullmatch(color):
            raise ValueError('Invalid line color: ' + line)
    for network in ('metro', 'renfe'):
        rows = snapshot[network]
        index = {row['id']: row for row in rows}
        if not rows or len(index) != len(rows):
            raise ValueError('Empty or duplicate stations: ' + network)
        for prior in previous[network]:
            row = index.get(prior['id'])
            if not row or not set(prior['lines']) <= set(row['lines']):
                raise ValueError('Lost station or connection: ' + prior['name'])
        for sid, row in index.items():
            badges = row['lines']
            if (not re.fullmatch(r'[0-9]{1,10}' if network == 'metro' else r'[0-9]{5}', sid)
                    or not 1 <= len(row['name'].strip()) <= 150 or not row['name'].isprintable()
                    or not (39.8 < row['lat'] < 41.1 and -4.6 < row['lon'] < -2.9)
                    or not badges or len(set(badges)) != len(badges)
                    or not set(badges) <= colors.keys()
                    or any(line.startswith('C') != (network == 'renfe') for line in badges)):
                raise ValueError(f'Invalid {network} station: {sid}')
    metro = {row['id']: row for row in snapshot['metro']}
    app_ids = {row['appId'] for row in metro.values()}
    if len(app_ids) != len(metro) or not all(re.fullmatch(r'[0-9]{1,10}', n) for n in app_ids):
        raise ValueError('Invalid or duplicate app IDs')
    if set(lines) != {line for row in metro.values() for line in row['lines']}:
        raise ValueError('Missing or unknown Metro line')
    # The bundled lists include walking links between different Drupal stations
    # (Acacias/Embajadores, Noviciado/Plaza de España), not stops on each route.
    if 'lines' not in previous:
        walking = {'404': {'3'}, '486': {'5'}, '560': {'3', '10'}, '587': {'2'}}
        for row in previous['metro']:
            for line in set(row['lines']) - walking.get(row['id'], set()):
                if row['id'] not in lines[line]:
                    raise ValueError('Missing stop on line ' + line + ': ' + row['name'])
    covered = set()
    for line, order in lines.items():
        if (len(order) < 2 or len(order) != len(set(order))
                or any(sid not in metro or line not in metro[sid]['lines'] for sid in order)
                or not set(previous.get('lines', {}).get(line, [])) <= set(order)):
            raise ValueError('Incomplete or inconsistent line: ' + line)
        covered.update(order)
    if covered != metro.keys():
        raise ValueError('Station missing from all line diagrams')


def catalogue_report(previous, snapshot):
    """Diff validated data, not retrieval timestamps or source list ordering."""
    items = []
    for network in ('metro', 'renfe'):
        old, new = ({row['id']: row for row in data[network]} for data in (previous, snapshot))
        for sid in sorted(old.keys() | new.keys()):
            left, right = old.get(sid, {}), new.get(sid, {})
            fields = {}
            for field in ('name', 'lines', 'lat', 'lon', 'appId'):
                a, b = left.get(field), right.get(field)
                if field == 'lines':
                    a, b = sorted(a or []), sorted(b or [])
                if a != b:
                    fields[field] = [a, b]
            if fields:
                kind = 'added' if not left else 'removed' if not right else 'changed'
                items.append(dict(network=network, kind=kind, id=sid,
                                  station=(right or left)['name'], fields=fields))
    for section, field in [('lines', 'route'), ('colors', 'color')]:
        if section not in previous:  # no baseline for topology in the bundled station files
            continue
        old, new = previous[section], snapshot[section]
        for line in sorted(old.keys() | new.keys()):
            a, b = old.get(line), new.get(line)
            if field == 'color':
                a, b = (v.upper() if v else None for v in (a, b))
            if a == b:
                continue
            if field == 'route':
                def names(data, order):
                    lookup = {s['id']:s['name'] for s in data['metro']}
                    return ' → '.join(lookup.get(sid,sid) for sid in order) if order else None
                a, b = names(previous, a), names(snapshot, b)
            kind = 'added' if line not in old else 'removed' if line not in new else 'changed'
            items.append(dict(network='renfe' if line.startswith('C') else 'metro',
                              kind=kind, line=line, fields={field:[a,b]}))
    return dict(since=previous.get('updatedAt'), updatedAt=snapshot.get('updatedAt'), items=items)


def refresh(path, publish_result):
    previous = bundled()
    if path.exists():
        cached = json.loads(path.read_bytes())
        validate(cached, previous)
        previous = cached
    snapshot = build(previous)
    validate(snapshot, previous)
    snapshot = dict(snapshot, catalogueReport=catalogue_report(previous, snapshot))
    if publish_result:
        publish(path, snapshot)
    return snapshot


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--publish', action='store_true', help='atomically replace the cache')
    args = parser.parse_args()
    path = Path(os.environ.get('ANDEN_CATALOGUES', CACHE))
    result = refresh(path, args.publish)
    print('Published' if args.publish else 'Dry run:', result['updatedAt'],
          {k: len(result[k]) for k in ('metro', 'renfe', 'lines', 'colors')})


if __name__ == '__main__':
    main()
