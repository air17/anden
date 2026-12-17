"""Additional passenger notices, not news or GTFS-RT. All HTML is untrusted."""
from concurrent.futures import ThreadPoolExecutor, wait
from hashlib import sha256
import re
from time import monotonic
from urllib.parse import quote
from datetime import date, datetime, timedelta
from html.parser import HTMLParser
from zoneinfo import ZoneInfo

import requests

MADRID = ZoneInfo('Europe/Madrid')
MONTHS = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split()
DAY = re.compile(r'\b(\d{1,2}) de (' + '|'.join(MONTHS) + r')(?: de (20\d\d))?\b', re.I)


class _Blocks(HTMLParser):
    """Collect only complete elements matching a particular tag and class."""
    def __init__(self, source, tag, css=None):
        super().__init__()
        self.tag, self.css = tag, css
        self.blocks = []
        self.depth = 0
        self.headings = []
        self.feed(source)
        self.close()
        if self.depth:
            raise ValueError('incomplete notice')

    def handle_starttag(self, tag, attrs):
        if self.depth and tag == 'h3':
            self.headings.append((dict(attrs).get('id'), len(self.parts)))
        if tag != self.tag:
            return
        if self.depth:
            self.depth += 1
        elif not self.css or self.css in dict(attrs).get('class', '').split():
            self.depth = 1
            self.attrs = dict(attrs)
            self.parts = []

    def handle_data(self, data):
        if self.depth:
            self.parts.append(data)

    def handle_endtag(self, tag):
        if tag == self.tag and self.depth:
            self.depth -= 1
            if not self.depth:
                self.blocks.append((self.attrs, ' '.join(''.join(self.parts).split())))
        elif self.depth and tag in ('p', 'div', 'br', 'li', 'h2', 'h3'):
            if tag == 'h3':
                anchor, idx = self.headings[-1]
                self.headings[-1] = (anchor, idx, len(self.parts))
            self.parts.append(' ')


def _clean(source):
    return re.sub(r'(?is)<!--.*?-->|<(script|style|template)\b[^>]*>.*?</\1\s*>', '', source)


def _timely(text, today, start=None):
    dates = []
    for d, m, y in DAY.findall(text):
        month = MONTHS.index(m.lower()) + 1
        year = int(y) if y else (start or today).year
        if not y and start and month < start.month:
            year += 1
        elif not y and not start and today.month == 12 and month == 1:
            year += 1
        dates.append(date(year, month, int(d)))
    if start and start > today + timedelta(days=365):
        return False
    if dates:
        return max(dates) >= today and min(dates) <= today + timedelta(days=365)
    # The board also lists long-running closures without an end date.
    return bool(start and (start >= today - timedelta(days=2) or re.search(
        r'durante (?:la duración de )?las obras|hasta (?:nuevo aviso|que finalicen)', text, re.I)))


def _crtm(source, title, now):
    source = _clean(source)
    if ('Avisos ' + title) not in [text for _, text in _Blocks(source, 'h2', 'titu1').blocks]:
        raise ValueError('wrong board')
    clock = re.search(r'Estado del sistema de transporte.{0,220}?(\d\d/\d\d/\d\d \d\d:\d\d) h', source, re.S)
    if not clock:
        raise ValueError('missing board timestamp')
    stamp = datetime.strptime(clock[1], '%d/%m/%y %H:%M').replace(tzinfo=MADRID)
    if not -120 <= now.timestamp() - stamp.timestamp() <= 1800:
        raise ValueError('stale board')
    # Restrict headings and text to the board, never its navigation list.
    board = _Blocks(source, 'div', 'contAvisosInfo')
    if len(board.blocks) != 1 or (not board.headings and board.blocks[0][1]):
        raise ValueError('unrecognized board layout')
    rows = {}
    for i, (anchor, begin, end) in enumerate(board.headings):
        stop = board.headings[i+1][1] if i+1 < len(board.headings) else len(board.parts)
        heading = ' '.join(''.join(board.parts[begin:end]).split())
        body = ' '.join(''.join(board.parts[end:stop]).split())
        if not anchor or not heading:
            raise ValueError('missing notice heading')
        body = re.sub(r'Más información\.*$', '', body.strip()).strip()
        body = body.removeprefix('Avisos ' + title).strip()
        if not body:
            raise ValueError('missing notice body')
        # Fragment dates indicate service start, NOT publication time.
        start = datetime.strptime(anchor.split()[0], '%d_%m_%Y').date()
        if _timely(body, now.date(), start):
            rows[anchor] = (heading, body, anchor)
    return list(rows.values())


CRTM = 'https://www.crtm.es/comunicacion/actualidad-del-servicio/avisos/avisos-'
RENFE = 'https://www.renfe.com/es/es/cercanias/cercanias-madrid'
WORKS = 'https://www.metromadrid.es/es/obrasmetro'
PRESS='https://www.metromadrid.es/es'
SOURCES = (
    ('Metro · horarios', 'metro', PRESS),
    ('CRTM Metro', 'metro', CRTM + 'metro/'),
    ('CRTM Cercanías', 'renfe', CRTM + 'cercanias/'),
    ('CRTM Metro Ligero', 'metro', CRTM + 'metro-ligero/'),
    ('Renfe Cercanías Madrid', 'renfe', RENFE),
    ('Metro de Madrid Obras', 'metro', WORKS),
)
POOL = ThreadPoolExecutor(max_workers=8, thread_name_prefix='avisos')
IMPACT = re.compile(r'interrump|suspensi|suspend|cort[ae]|cerrad|cierre|retraso|demora|'
                    r'ascensor|escalera[s]? mec[aá]nica|transbord|sin parada|and[eé]n|v[ií]a |finaliza|cabecera provisional|cierra|'
                    r'no (?:prestar|efectuar|parar|circul)|alteraci|desvío|sustitutivo|'
                    r'transporte alternativo|horarios?|finalizará el servicio|modificaci[oó]n de (?:servicio|horario)', re.I)


def _now():
    return datetime.now(MADRID)


def _fetch(url):
    end = monotonic() + 7
    with requests.get(url, timeout=(3, 4), allow_redirects=False, stream=True,
                      headers={'Accept-Encoding': 'identity'}) as response:
        if response.status_code != 200 or not response.headers.get('Content-Type', '').lower().startswith('text/html'):
            raise ValueError('not an HTML page')
        data = bytearray()
        for chunk in response.iter_content(16384):
            if monotonic() > end or len(data) + len(chunk) > 500_000:
                raise ValueError('response limit')
            data.extend(chunk)
    return data.decode('utf-8')


def _renfe(source, now):
    banners = _Blocks(_clean(source), 'rf-promo-banner').blocks
    if not banners:
        raise ValueError('missing Madrid banners')
    rows = []
    for attrs, body in banners:
        title = attrs.get('title-text', '')
        subtitle = attrs.get('subtitle-text', '')
        if body and IMPACT.search(title) and _timely(subtitle, now.date()):
            rows.append((title, subtitle.rstrip('.') + '. ' + body, ''))
    return rows


def _lines(title, network):
    if network == 'renfe':
        return ['C' + n.lower() for n in re.findall(r'\bC[- ]?(\d{1,2}[ab]?)\b', title, re.I)]
    return [('ML' if prefix.upper() == 'ML' else '') + n
            for prefix, n in re.findall(r'\b(ML|Línea|L)[- ]?(\d{1,2})\b', title, re.I)]


def _works(source, now, starts):
    # Metro's tabs often omit years. Only accept the range when the current
    # CRTM board independently anchors the same line and start day/month.
    source = _clean(source)
    titles = {a.get('href'): t for a, t in _Blocks(source, 'a').blocks}
    panels = _Blocks(source, 'div', 'tabs-panel').blocks
    if not panels:
        raise ValueError('missing works panels')
    rows = []
    for attrs, text in panels:
        title = titles['#' + attrs['id']]
        text = text.partition('Descarga')[0].strip()
        dates = DAY.findall(text)
        lines = _lines(title, 'metro')
        start = starts.get(lines[0]) if len(lines) == 1 else None
        if not start or len(dates) < 2:
            continue
        d, m, y = dates[0]
        if date(int(y or start.year), MONTHS.index(m.lower())+1, int(d)) != start:
            continue
        offset = text.rfind('Fecha', 0, DAY.search(text).start())
        if offset >= 0 and _timely(text, now.date(), start):
            rows.append((title, text[offset:], attrs['id']))
    return rows


def press_hours(source,now):
    links=dict.fromkeys(re.findall(r'href="(/es/nota-de-prensa/\d{4}-\d\d-\d\d/[a-z0-9-]+)"',source))
    if not links:
        raise ValueError('missing Metro announcements')
    rows=[]
    for link in list(links)[:12]:
        if not re.search('horario|nochebuena|navidad|ano-nuevo|cierre-anticipado',link):
            continue
        day=date.fromisoformat(link.split('/')[3])
        if not 0<=(now.date()-day).days<=30:
            continue
        url='https://www.metromadrid.es'+link
        article=_Blocks(_clean(_fetch(url)),'article','node--view-mode-full').blocks[0][1]
        if re.search(r'\b\d{1,2}[:.]\d{2}\b',article):
            rows.append(dict(id='extra:press:'+link.split('/')[-1],network='metro',lines=[],text=article[:2200],url=url,
                             publishedAt=datetime.combine(day,datetime.min.time(),MADRID).isoformat()))
    return rows


def collect(catalogues):
    """Return bounded Spanish evidence and per-source health, in stable order."""
    jobs = [POOL.submit(_fetch, url) for _, _, url in SOURCES]
    done, pending = wait(jobs, timeout=8)
    for job in pending:
        job.cancel()
    now = _now()
    starts, records, statuses = {}, {}, []
    for (name, network, url), job in zip(SOURCES, jobs):
        status = {'name': name, 'ok': False, 'count': 0}
        statuses.append(status)
        if job not in done or job.cancelled() or job.exception() is not None:
            continue
        try:
            source = job.result()
            if url == PRESS:
                articles=press_hours(source,now)
                records.update({a['id']:a for a in articles})
                status.update(ok=True,count=len(articles))
                continue
            if url == RENFE:
                rows = _renfe(source, now)
            elif url == WORKS:
                rows = _works(source, now, starts)
            else:
                rows = _crtm(source, name.removeprefix('CRTM '), now)
            allowed = {l for s in catalogues[network] for l in s['lines']}
            batch = {}
            for title, body, anchor in rows:
                text = ' '.join((title + ' — ' + body).split())
                if not IMPACT.search(text) or len(text) > 2500 or len(anchor) > 300:
                    continue
                lines = list(dict.fromkeys(l for l in _lines(title, network) if l in allowed))
                if url == CRTM + 'metro/' and len(lines) == 1:
                    starts[lines[0]] = datetime.strptime(anchor.split()[0], '%d_%m_%Y').date()
                identity = anchor if url.startswith(CRTM) else title
                key = 'extra:' + sha256((url + '\n' + identity).encode()).hexdigest()[:24]
                link = url + ('#' + quote(anchor, safe='') if anchor else '')
                batch[key] = dict(id=key, network=network, lines=lines, text=text,
                                  url=link, publishedAt=None)
                if url.startswith(CRTM):
                    day=datetime.strptime(anchor.split()[0], '%d_%m_%Y').replace(tzinfo=MADRID)
                    batch[key]['serviceDate']=day.isoformat()
                if len(records) + len(batch) >= 30:
                    break
            if len(records) < 30:
                records.update(batch)
                status['count'] = len(batch)
            status['ok'] = True
        except (ValueError, KeyError, TypeError, IndexError, AttributeError, OverflowError, requests.RequestException, TimeoutError):
            continue
    return list(records.values()), statuses