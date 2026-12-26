"""Public operator bus notices, refreshed by maintenance only.

EMT's GTFS-RT feed is explicitly catalogued as ODbL open data:
https://datos.emtmadrid.es/dataset/incidencias-o-alteraciones-del-servicio-de-emt/resource/c8f76c1f-7419-45ce-9e7c-18cdf7b24ea8
CRTM permits reuse with attribution and retrieval date (https://www.crtm.es/aviso-legal/).
No credentials, live requests, or redirects in the public read path.
"""
from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from time import monotonic
from urllib.parse import urljoin, urlsplit
from zoneinfo import ZoneInfo

import requests
from google.transit import gtfs_realtime_pb2
from google.protobuf.message import DecodeError

from bus_catalogue import atomic_write, cache_dir
from extra_sources import _clean

MADRID = ZoneInfo('Europe/Madrid')
EMT = 'https://openapi.emtmadrid.es/v1/bus/servicealerts/proto'
EMT_SOURCE = 'https://datos.emtmadrid.es/dataset/incidencias-o-alteraciones-del-servicio-de-emt'
CRTM = 'https://www.crtm.es/informacion-actualizada?lang=es'
FILE = 'bus-incidents.json'
MAX_BYTES = 1_000_000
STALE_AFTER = timedelta(minutes=45)
MAX_ALERTS = 300
def _now():
    return datetime.now(MADRID)
def parse_time(value):
    dt = datetime.fromisoformat(value)
    if dt.tzinfo is None:
        raise ValueError('Missing timezone')
    return dt
def stamp(n):
    return datetime.fromtimestamp(n, MADRID).isoformat()
def normalized(s):
    return ' '.join(s.split())
def text_value(s, limit=5000):
    if not isinstance(s,str):
        raise ValueError('Invalid notice text')
    return normalized(s)[:limit]
def fetch(url, html=False):
    deadline = monotonic()+14
    with requests.get(url,timeout=(4,8),allow_redirects=False,stream=True,headers={'Accept-Encoding':'identity'}) as response:
        if response.status_code!=200:
            raise ValueError('Operator HTTP '+str(response.status_code))
        if html and not response.headers.get('Content-Type','').lower().startswith('text/html'):
            raise ValueError('Expected HTML')
        raw=bytearray()
        for block in response.iter_content(16384):
            if monotonic()>deadline or len(raw)+len(block)>MAX_BYTES:
                raise ValueError('Operator response limit')
            raw.extend(block)
    if not raw:
        raise ValueError('Empty operator response')
    return bytes(raw)

def empty(partial=True):
    return {'updatedAt':None,'stale':True,'partial':partial,'alerts':[]}
def pack(rows,updated,partial=False):
    if len(rows)>MAX_ALERTS:
        raise ValueError('Too many bus notices')
    return {'updatedAt':updated,'partial':partial,'alerts':rows}
def row(text, start=None, end=None, url=None, lines=None):
    return {'text':text_value(text),'start':start,'end':end,'lines':lines or [],'planned':False,'url':url}

def spanish(value):
    return next((text_value(t.text) for t in value.translation if t.language.lower().split('-')[0]=='es' and t.text.strip()),'')
def parse_emt(raw,now):
    if not raw or len(raw)>MAX_BYTES:
        raise ValueError('EMT response limit')
    feed=gtfs_realtime_pb2.FeedMessage()
    feed.ParseFromString(raw)
    if not feed.IsInitialized() or feed.header.gtfs_realtime_version!='2.0' or not feed.header.HasField('timestamp') or len(feed.entity)>1500:
        raise ValueError('Invalid EMT service alerts feed')
    # A differential feed cannot establish full coverage or an empty list.
    if feed.header.incrementality!=gtfs_realtime_pb2.FeedHeader.FULL_DATASET:
        raise ValueError('Differential feed')
    updated=datetime.fromtimestamp(feed.header.timestamp,MADRID)
    if not -timedelta(minutes=2)<=now-updated<=STALE_AFTER:
        raise ValueError('Stale/future EMT feed timestamp')
    groups={}
    partial=False
    for entity in feed.entity:
        if entity.is_deleted or not entity.HasField('alert'):
            continue
        a=entity.alert
        title=spanish(a.header_text)
        body=spanish(a.description_text)
        if not title and not body:
            partial=True
            continue
        text=title+(' — '+body if title and body and body!=title else body if not title else '')
        # A commercial line name in the operator notice is safe; internal
        # GTFS route IDs are not necessarily the numbers on the bus.
        periods=list(a.active_period) or [None]
        for p in periods:
            start=stamp(p.start) if p is not None and p.HasField('start') else None
            end=stamp(p.end) if p is not None and p.HasField('end') else None
            if end and parse_time(end)<=now:
                continue
            if start and end and parse_time(start)>=parse_time(end):
                partial=True
                continue
            # One operator notice is often replicated once per affected route.
            key=(text,start,end)
            groups[key]=row(text,start,end,EMT_SOURCE)
    return pack(list(groups.values()),updated.isoformat(),partial)

class CRTMBoard(HTMLParser):
    """Read only complete direct child divs of the operator's notice board."""
    def __init__(self,source):
        super().__init__(convert_charrefs=True)
        self.depth=0;self.blocks=[];self.boards=0;self.current=None;self.heading=None
        self.feed(_clean(source));self.close()
        if self.depth or self.boards!=1:
            raise ValueError('Invalid CRTM notice board')
    def handle_starttag(self,tag,attributes):
        attrs=dict(attributes)
        if tag=='div':
            if self.depth:
                self.depth+=1
                if self.depth==2:
                    self.current={'text':[],'head':[],'kind':None,'id':None,'links':[]}
            elif 'contAvisosInfo' in attrs.get('class','').split():
                self.depth=1;self.boards+=1
        if self.current is None:
            return
        if tag=='h3' or (tag=='p' and 'avisoInfo' in attrs.get('class','').split()):
            self.current['kind']=tag;self.current['id']=attrs.get('id');self.heading=tag
        elif tag=='a':
            self.current['links'].append(attrs.get('href',''))
        elif tag in ('p','br','li'):
            self.current['text'].append(' ')
    def handle_endtag(self,tag):
        if tag==self.heading:
            self.heading=None;self.current['text'].append(' ')
        if tag=='div' and self.depth:
            if self.depth==2:
                self.blocks.append(self.current);self.current=None;self.heading=None
            self.depth-=1
        elif self.current and tag in ('p','br','li'):
            self.current['text'].append(' ')
    def handle_data(self,data):
        if self.current is not None:
            self.current['text'].append(data)
            if self.heading:
                self.current['head'].append(data)

def official_link(href):
    if not isinstance(href,str):
        return None
    absolute=urljoin(CRTM,href)
    u=urlsplit(absolute)
    if u.scheme=='https' and u.netloc=='www.crtm.es' and u.path.startswith('/') and len(absolute)<=500:
        return absolute
    return None

def exact_window(anchor,body):
    # Only an unambiguous single-day "De HH:MM a HH:MM horas" notice.
    # A publication date, old open-ended works, or links are not expiry dates.
    m=re.match(r'(\d\d_\d\d_\d{4})\s',anchor or '')
    t=re.match(r'^De (\d{1,2}):(\d\d) a (\d{1,2}):(\d\d) horas\b',body,re.I)
    if not m or not t:
        return None,None
    try:
        d=datetime.strptime(m[1],'%d_%m_%Y').replace(tzinfo=MADRID)
        start=d.replace(hour=int(t[1]),minute=int(t[2]))
        end=d.replace(hour=int(t[3]),minute=int(t[4]))
        if end<=start:
            return None,None
        return start.isoformat(),end.isoformat()
    except ValueError:
        return None,None

def parse_crtm(raw,now):
    source=raw.decode('utf-8')
    match=re.search(r'Estado del sistema de transporte.{0,220}?(\d\d/\d\d/\d\d \d\d:\d\d) h',source,re.S)
    if not match:
        raise ValueError('CRTM timestamp missing')
    updated=datetime.strptime(match[1],'%d/%m/%y %H:%M').replace(tzinfo=MADRID)
    if not -timedelta(minutes=2)<=now-updated<=STALE_AFTER:
        raise ValueError('CRTM timestamp out of date')
    board=CRTMBoard(source)
    mode=None;seen=set();rows={'emt':{},'regional':{}};explicit_empty=set()
    for b in board.blocks:
        heading=normalized(''.join(b['head']))
        text=normalized(''.join(b['text']))
        if b['kind']=='h3' and not b['id']:
            mode='emt' if heading.startswith('Autobuses EMT:') else 'regional' if heading.startswith('Autobuses Interurbanos:') else None
            if mode:seen.add(mode)
            continue
        if not b['kind']:
            if mode and 'no hay incidencias' in text.lower():explicit_empty.add(mode)
            continue
        if not heading or not b['id']:
            continue
        body=text.removeprefix(heading).strip()
        body=re.sub(r'^Más información[.\s]*$','',body,flags=re.I)
        # Shared notices in the overview can occur under EMT before the
        # regional section. Classify them only from the actual title/body.
        if b['kind']=='h3':
            names=(b['id']+' '+heading+' '+body).casefold()
            networks=[]
            if re.search(r'\bemt\b',names):networks.append('emt')
            if re.search(r'\binterurban[oa]s?\b',names):networks.append('regional')
            if not networks:
                continue
        else:
            networks=[mode] if mode else []
        if not networks:
            continue
        start,end=exact_window(b['id'],body)
        if end and parse_time(end)<=now:
            continue
        href=next((x for h in b['links'] if (x:=official_link(h))),CRTM)
        data=row(heading+(' — '+body if body and body!=heading else ''),start,end,href)
        for net in networks:
            rows[net][b['id']]=data
    if seen!={'emt','regional'} or any(not rows[n] and n not in explicit_empty for n in seen):
        raise ValueError('Incomplete CRTM bus coverage')
    # CRTM is a selected bulletin, not a complete operator-wide alert feed.
    return {net:pack(list(items.values()),updated.isoformat(),True) for net,items in rows.items()}

def saved(directory):
    p=directory/FILE
    try:
        if p.stat().st_size>MAX_BYTES:
            raise ValueError('Oversized cached notices')
        data=json.loads(p.read_bytes())
        if data.get('version')!=1:
            raise ValueError('Wrong bus notice version')
        return data
    except (OSError,ValueError,TypeError):
        return {'version':1}

def current(source,now):
    if not isinstance(source,dict):return empty()
    try:
        u=parse_time(source['updatedAt'])
        old=not -timedelta(minutes=2)<=now-u<=STALE_AFTER
        alerts=source['alerts']
        if not isinstance(alerts,list) or len(alerts)>MAX_ALERTS:raise ValueError('Invalid cache')
        result=[]
        for a in alerts:
            if a.get('end') and parse_time(a['end'])<=now:continue
            planned=bool(a.get('start') and parse_time(a['start'])>now)
            if not isinstance(a.get('text'),str):raise ValueError('Invalid notice')
            result.append(dict(a,planned=planned))
        return dict(updatedAt=u.isoformat(),stale=old,partial=bool(source.get('partial')),alerts=result)
    except (ValueError,TypeError,KeyError,AttributeError,OverflowError):
        return empty()

def public_bus_incidents(directory=None,now=None):
    """Safe read-only cached representation; no transport requests."""
    now=now or _now()
    data=saved(Path(directory) if directory is not None else cache_dir())
    emt=current(data.get('emt'),now)
    regional=current(data.get('regional'),now)
    backup=current(data.get('crtm_emt'),now)
    if emt['stale'] and not backup['stale']:
        emt=backup
    return {'emt':emt,'regional':regional}

def publish(directory=None,now=None):
    directory=Path(directory) if directory is not None else cache_dir()
    clock=lambda:now if now is not None else _now()
    data=saved(directory)
    succeeded=0
    # Fixed public URLs; keep each last-good snapshot on independent failure.
    for source in ('emt','crtm'):
        try:
            if source=='emt':
                data['emt']=parse_emt(fetch(EMT),clock())
            else:
                r=parse_crtm(fetch(CRTM,html=True),clock())
                data['crtm_emt'],data['regional']=r['emt'],r['regional']
            succeeded+=1
        except (requests.RequestException,ValueError,DecodeError,UnicodeError,OverflowError,OSError) as exc:
            print('Bus notice source unavailable:',source,type(exc).__name__)
    if succeeded:
        content=json.dumps(data,ensure_ascii=False,separators=(',',':')).encode()
        if len(content)>MAX_BYTES:raise ValueError('Bus notice cache limit')
        atomic_write(directory/FILE,content)
    print('Bus notice sources refreshed:',succeeded,'/ 2')
    return succeeded

if __name__=='__main__':
    raise SystemExit(0 if publish() else 1)
