"""Official service notices. Dates and segment endpoints are not inferred closures."""
import hashlib
import html
import json
import logging
import re
import threading
import time
import unicodedata
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import requests

MADRID = ZoneInfo('Europe/Madrid')
RENFE = 'https://gtfsrt.renfe.com/alerts.json'
METRO = 'https://www.metromadrid.es'
MONTHS = ('enero febrero marzo abril mayo junio julio agosto septiembre octubre '
          'noviembre diciembre').split()


def normalize(text):
    return ' '.join(''.join(c for c in unicodedata.normalize('NFD', text.lower())
                            if not unicodedata.combining(c)).split())


def timestamp(value):
    return datetime.fromtimestamp(int(value), MADRID)


def window(text, reference):
    """Only a single explicit day or two consecutive days; end is exclusive."""
    dates = re.findall(r'\b(?:(\d{1,2}) y )?(\d{1,2}) de (' + '|'.join(MONTHS)
                       + r')\b(?: de (\d{4}))?', text)
    if len(dates) != 1 or re.search(r'\b(?:desde|hasta|al|del|a partir del) (?:el )?\d+ de ', text):
        return None, None
    first, last, month, year = dates[0]
    try:
        day = datetime(int(year or reference.year), MONTHS.index(month)+1, int(last), tzinfo=MADRID)
        if not year and abs((day - reference).days) > 180:
            day = day.replace(year=day.year + (1 if day < reference else -1))
        if ':' in text or re.search(r'\d\s*h\b', text):
            clock = re.search(r'(?:desde|de|entre) (?:las )?(\d\d?):(\d\d)h? '
                              r'(?:hasta|a|y) (?:las )?(\d\d?):(\d\d)h?', text)
            if first or not clock or text.count(':') != 2:
                return None, None
            h, m, h2, m2 = map(int, clock.groups())
            start, end = day.replace(hour=h, minute=m), day.replace(hour=h2, minute=m2)
            if start < end and all(timestamp(t.timestamp()) == t for t in (start, end)):
                return start, end
        elif not first or int(first)+1 == int(last):
            return day.replace(day=int(first or last)), day + timedelta(days=1)
    except ValueError:
        pass
    return None, None


# A bounded exception for the operator's explicit recurring service-day
# wording. The next service-day boundary is an expiry guard, not a claimed
# reopening time. All other ambiguous dates remain for the model to analyze.
def service_day_window(text,reference,now):
    found=re.search(r'\b(?:(\d{1,2}) y )?(\d{1,2}) de ('+'|'.join(MONTHS)+
                    r')\b(?: de (\d{4}))?[^.]{0,80}?desde (?:las )?(\d{1,2}):(\d{2})h?\s*(?:horas?\s+)?hasta (?:el |la )?(?:fin|finalizacion) (?:de |del )servicio\b',text)
    if not found:
        return None
    first,last,month,year,h,m=found.groups()
    try:
        day=datetime(int(year or reference.year),MONTHS.index(month)+1,int(last),int(h),int(m),tzinfo=MADRID)
        if not year and abs((day-reference).days)>180:
            day=day.replace(year=day.year+(1 if day<reference else -1))
        days=[day.replace(day=int(first)),day] if first and first!=last else [day]
        if any(timestamp(d.timestamp())!=d for d in days):
            return None
        for start in sorted(days):
            limit=(start+timedelta(days=1)).replace(hour=5,minute=0)
            if now<limit:
                return start,limit
    except ValueError:
        pass
    return None


def locations(text, lines, catalogue, suspended):
    names = {}
    for station in catalogue:
        if not set(lines).intersection(station['lines']):
            continue
        name = normalize(station['name'])
        names.setdefault(name, set()).add(str(station['id']))
        alias = {'atocha cercanias': 'atocha', 'cotos': 'los cotos'}.get(name)
        if alias:
            names.setdefault(alias, set()).add(str(station['id']))

    def resolve(label):
        ids = names.get(label.strip(), set())
        return next(iter(ids)) if len(ids) == 1 else None

    closed = []
    for label in re.findall(r'\bestacion(?:es)? de ([^.;:]{1,140}?)'
                            r'(?:, que)? (?:permanecera[n]?|esta[n]?|estara[n]?) cerradas?\b', text):
        ids = [resolve(part) for part in re.split(r', | y ', label)]
        if all(ids):
            closed.extend(ids)
    segment = []
    if suspended:
        spans = re.findall(r'\bentre (?:las estaciones de )?([^,.;:]+)', text)
        if len(spans) == 1:
            ids = [resolve(part) for part in re.split(r' y |\s*[-–]\s*', spans[0])]
            if len(ids) >= 2 and all(ids) and len(ids) == len(set(ids)):
                segment = [ids[0], ids[-1]]
    return list(dict.fromkeys(closed)), segment


def notice(key, lines, text, url, catalogue, reference, period=None, heading=''):
    body = normalize(text)
    message = normalize(heading) + ' ' + body
    suspended = bool(re.search(r'\b(?:suspendid[ao]|interrumpid[ao]|no prestaran servicio)\b', message))
    closed, segment = locations(body, lines, catalogue, suspended)
    kind = ('suspension' if suspended else 'closure' if closed else
            'delay' if re.search(r'\b(?:retrasos?|demoras?|mas lento)', message) else 'notice')
    start, end = window(body, reference)
    if not start and re.search(r'\b(?:\d{1,2} de (?:' + '|'.join(MONTHS)
                               + r')|\d{1,2}:\d{2}|manana|proximo|proxima)\b', body):
        # Ambiguous timing must not flag an affected station as closed now.
        closed, segment, kind = [], [], 'notice'
    if period:
        # GTFS periods often describe publication, not the actual works.
        if period.get('start') and not start and reference > period['now']:
            start = reference
        if period.get('end'):
            limit = timestamp(period['end'])
            end = min(limit, end) if end else limit
    return dict(id=key, lines=lines, stations=closed, segment=segment,
                start=start.isoformat() if start else None, end=end.isoformat() if end else None,
                planned=False, bus=bool(re.search(r'\b(?:servicio especial de autobus(?:es)?|autobus(?:es)? '
                                                   r'(?:sustitutivo|alternativo)s?)\b', body)),
                kind=kind, text=text, url=url)


def renfe_alerts(data, catalogue):
    now = timestamp(data['header']['timestamp'])
    if not isinstance(data['entity'], list):
        raise ValueError('invalid alerts')
    rows = []
    for entity in data['entity']:
        alert = entity['alert']
        lines = []
        for selector in alert['informedEntity']:
            match = re.fullmatch(r'10T\d+(C\d+[ab]?)', selector.get('routeId', '').strip())
            if match and match[1] not in lines:
                lines.append(match[1])
        if not lines:
            continue
        text = next((t['text'].strip() for t in alert['descriptionText']['translation']
                     if t.get('language', '').split('-')[0] == 'es'), '')
        if not text:
            raise ValueError('missing Spanish description')
        periods = alert.get('activePeriod') or [{}]
        for i, period in enumerate(periods):
            ref = timestamp(period['start']) if period.get('start') else now
            key = str(entity['id']) + (f':{i}' if len(periods) > 1 else '')
            row = notice(key, lines, text, RENFE, catalogue, ref, dict(period, now=now))
            # GTFS-Renfe explicitly names recurring closures until the end of
            # service; don't force those known dates through an LLM.
            if row['kind']=='notice':
                daily=service_day_window(normalize(text),ref,now)
                ids,_=locations(normalize(text),lines,catalogue,False)
                if daily and ids:
                    start,limit=daily
                    row.update(kind='closure',stations=ids,start=start.isoformat(),validThrough=limit.isoformat())
            row['publishedAt'] = ref.isoformat() if period.get('start') else None
            rows.append(row)
    return rows

def plain(fragment):
    return ' '.join(html.unescape(re.sub(r'<[^>]+>', ' ', fragment)).split())


def metro_line(page, line, url, catalogue):
    stations, _, panel = page.partition('id="line-incidents"')
    bodies = re.findall(r'<div class="text__incidencia">(.*?)</div>', panel, re.S)
    if not bodies or any(not plain(body) for body in bodies):
        raise ValueError('incomplete Metro incident page')
    rows = []
    now = datetime.now(MADRID)
    headings = re.findall(r'<h3[^>]*>(.*?)</h3>', panel, re.S)
    for i, body in enumerate(bodies):
        text = plain(body)
        key = line + ':' + hashlib.sha256(text.encode()).hexdigest()[:16]
        heading = plain(headings[i]) if len(headings) == len(bodies) else ''
        rows.append(notice(key, [line], text, url, catalogue, now, heading=heading))

    # The station flag is independent of the description. Never associate it
    # with an arbitrary one of several notices, or with a future suspension.
    for station in re.split(r'<li class="list-line__element\b', stations)[1:]:
        flag = re.search(r'<strong class="close--station">(.*?)</strong>', station, re.S)
        name = re.search(r'<p class="list-line__btn__text">(.*?)</p>', station, re.S)
        if not name or not flag or normalize(plain(flag[1])) != 'estacion cerrada':
            continue
        label = plain(name[1])
        ids = [str(s['id']) for s in catalogue if line in s['lines']
               and normalize(s['name']) == normalize(label)]
        if len(ids) != 1:
            continue
        # A closed-station flag can mean closed entrances, not that trains
        # bypass the station. Preserve an explicitly permitted transfer.
        matching = [r for r in rows if re.search(
            r'\bestacion (?:de )?' + re.escape(normalize(label)) + r'\b[^.]{0,100}\bcerrada\b[^.]{0,120}\.?\s*(?:solo se permitiran|solo se permiten|se podran (?:hacer|realizar)) (?:los |las )?(?:transbordos|correspondencias)\b',normalize(r['text']))]
        if len(matching) == 1:
            matching[0].update(kind='transferOnly', affected=ids, stations=[], segment=[])
            continue
        if len(rows) == 1 and rows[0]['kind'] == 'suspension' and not rows[0]['start']:
            if ids[0] not in rows[0]['stations']:
                rows[0]['stations'].append(ids[0])
        else:
            row = notice(f'{line}:closed:{ids[0]}', [line], f'{label}: {plain(flag[1])}',
                         url, catalogue, now)
            row.update(kind='closure', stations=ids)
            rows.append(row)
    return rows


def download(url):
    with requests.get(url, timeout=(4, 8), stream=True, allow_redirects=False) as response:
        if response.status_code != 200:
            raise ValueError(f'HTTP {response.status_code}')
        data = bytearray()
        for chunk in response.iter_content(65536):
            data.extend(chunk)
            if len(data) > 4000000:
                raise ValueError('oversized response')
        return data.decode('utf-8-sig')


def metro_alerts(catalogue):
    # The home page lists all states; only request pages with incidents.
    page = download(METRO + '/es')
    states = re.findall(r'icons-line/([\w-]+)\.svg"[^>]+>\s*</a>\s*'
                        r'<span class="\s*state--(\w+)', page)
    paths = set(re.findall(r'href="(/es/linea/[\w-]+#line-incidents)"', page))
    def line_code(slug):
        code = slug.removeprefix('linea-').split('-')[0].upper()
        return 'R' if code == 'RAMAL' else code

    affected = {line_code(slug) for slug, state in states if state != 'green'}
    links = {path: line_code(path.split('/')[-1].split('#')[0]) for path in paths}
    if len({line_code(slug) for slug, _ in states}) < 16 or not affected.issubset(links.values()):
        raise ValueError('incomplete Metro status')
    rows = []
    for path in sorted(paths):
        line = links[path]
        if not any(line in s['lines'] for s in catalogue):
            raise ValueError('unknown Metro line')
        rows.extend(metro_line(download(METRO + path), line, METRO + path, catalogue))
    return rows

LOG = logging.getLogger(__name__)
INTERVAL = {'renfe': 600, 'metro': 600}
POLL_SECONDS = 300


def epoch(value):
    return datetime.fromisoformat(value).timestamp()


class Incidents:
    def __init__(self, catalogue, cache_dir):
        self.catalogue = catalogue
        self.paths = {n: cache_dir / f'incidents-{n}.json' for n in INTERVAL}
        self.gates = {n: threading.RLock() for n in INTERVAL}
        self.lock = threading.Lock()
        self.failed = set(INTERVAL)
        self.snapshots = {}
        self.stop_event = threading.Event()
        self.workers = []
        for network, path in self.paths.items():
            try:
                saved = json.loads(path.read_text(encoding='utf-8'))
                epoch(saved['updatedAt'])
                if network == 'renfe' and not isinstance(saved['source'], int):
                    raise ValueError('bad source timestamp')
                if not isinstance(saved['alerts'], list):
                    raise ValueError('bad alerts')
                for row in saved['alerts']:
                    for field in ('start', 'end', 'validThrough'):
                        if row.get(field):
                            epoch(row[field])
                self.snapshots[network] = saved
                age = time.time()-epoch(saved['updatedAt'])
                if 0 <= age < INTERVAL[network]:
                    if not saved.get('failed'):
                        self.failed.discard(network)
            except FileNotFoundError:
                pass
            except (OSError, ValueError, TypeError, KeyError, OverflowError):
                LOG.warning('Ignoring invalid %s incident cache', network)

    def get(self, network):
        with self.lock:
            snapshot = self.snapshots.get(network)
            stale = network in self.failed
        if not snapshot:
            return dict(updatedAt=None, stale=True, alerts=[])
        now = time.time()
        age = now - epoch(snapshot['updatedAt'])
        stale |= not -30 <= age <= INTERVAL[network]
        if network == 'renfe':
            stale |= now - snapshot['source'] > INTERVAL[network] + 300
        alerts = []
        for row in snapshot['alerts']:
            if (row['end'] and epoch(row['end']) <= now) or (row.get('validThrough') and epoch(row['validThrough']) <= now):
                continue
            planned = bool(row['start'] and epoch(row['start']) > now)
            alerts.append(dict(row, planned=planned))
        return dict(updatedAt=snapshot['updatedAt'], stale=stale, alerts=alerts)

    def _poll(self, network):
        with self.gates[network]:
            try:
                stations = self.catalogue(network)
                if not stations:
                    raise ValueError('missing station catalogue')
                source = None
                if network == 'renfe':
                    data = json.loads(download(RENFE))
                    source = int(data['header']['timestamp'])
                    if not -30 <= time.time() - source <= 300:
                        raise ValueError('stale GTFS-RT feed')
                    rows = renfe_alerts(data, stations)
                else:
                    rows = metro_alerts(stations)
                snapshot = dict(updatedAt=timestamp(time.time()).isoformat(), alerts=rows, source=source)
            except Exception as exc:
                # A failed operator must not reset its last good snapshot or stop polling.
                with self.lock:
                    self.failed.add(network)
                    last_good = self.snapshots.get(network)
                if last_good:
                    self._save(network,dict(last_good,failed=True))
                LOG.warning('%s incidents unavailable: %s', network, exc)
                return
            with self.lock:
                self.snapshots[network] = snapshot
                self.failed.discard(network)
            self._save(network,snapshot)

    def _save(self,network,snapshot):
        path = self.paths[network]
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            tmp = path.with_suffix('.tmp')
            tmp.write_text(json.dumps(snapshot, ensure_ascii=False), encoding='utf-8')
            tmp.replace(path)
        except OSError as exc:
            LOG.warning('Cannot save %s incidents: %s', network, exc)

    def refresh(self):
        for network in INTERVAL:
            self._poll(network)

    def start(self):
        if self.workers:
            return
        self.stop_event.clear()
        def run(network):
            while not self.stop_event.is_set():
                try:
                    self._poll(network)
                except Exception:
                    LOG.exception('Background %s notice refresh failed',network)
                self.stop_event.wait(POLL_SECONDS)
        for network in INTERVAL:
            worker=threading.Thread(target=run,args=(network,),name='incidents-'+network,daemon=True)
            self.workers.append(worker)
            worker.start()

    def stop(self):
        self.stop_event.set()
