"""Offline bus headways: EMT's published frequency windows and CRTM's planned departures.

No operator requests are made on page views. A bounded weekly refresh derives the
next 35 service dates from fixed official feeds and retains the previous file on failure.
"""
import argparse
import csv
from collections import Counter, defaultdict
from datetime import datetime, timedelta
import gzip
import hashlib
import io
import json
from pathlib import Path
import re
import tempfile
from urllib.parse import urlsplit
from zipfile import ZipFile
from zoneinfo import ZoneInfo
from bus_catalogue import atomic_write, cache_dir

MADRID = ZoneInfo('Europe/Madrid')
DAYS = 35
FILE = 'bus-intervals.json.gz'
SEED = Path(__file__).parent / 'data' / FILE
SOURCES = {
    'emt': ('https://datos.emtmadrid.es/dataset/9b23259a-4491-494b-9695-36a7709b2c12/resource/3cba2058-9833-422c-a704-bf992d31d2ee/download/gtfs_emt.zip',
            'https://datos.emtmadrid.es/es/dataset/gtfs-de-emtmadrid'),
    'regional': ('https://www.arcgis.com/sharing/rest/content/items/885399f83408473c8d815e40c5e702b7/data',
                 'https://datos.crtm.es/datasets/885399f83408473c8d815e40c5e702b7')
}
MAX_ZIP = 128 * 1024**2
MAX_SOURCE = 250 * 1024**2   # limit for any single CSV actually read
MAX_ROWS = 5_000_000
MAX_SNAPSHOT = 24 * 1024**2
ALLOWED_HOSTS = ('arcgis.com', 'arcgisusercontent.com', 'emtmadrid.es')
MIN_ACTIVE = {'emt': 160, 'regional': 230}
WK = ('monday','tuesday','wednesday','thursday','friday','saturday','sunday')
BANDS=(0, 6*3600, 10*3600, 16*3600, 20*3600, 24*3600, 48*3600)
CODE = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,20}\Z')


def text(x,n=200):
    return ' '.join((x or '').split())[:n]


def secs(value):
    h,m,s=map(int,value.split(':'))
    if not (0<=h<48 and 0<=m<60 and 0<=s<60): raise ValueError('bad GTFS time')
    return h*3600+m*60+s


def rows(z,name,optional=False):
    candidates=[i for i in z.infolist() if i.filename.rsplit('/',1)[-1]==name+'.txt']
    if not candidates and optional:return
    if len(candidates)!=1 or candidates[0].file_size>MAX_SOURCE:raise ValueError('missing or oversized '+name)
    with z.open(candidates[0]) as raw,io.TextIOWrapper(raw,encoding='utf-8-sig',newline='') as stream:
        for i,r in enumerate(csv.DictReader(stream)):
            if i>=MAX_ROWS:raise ValueError('oversized '+name)
            yield r


def calendars(z,base):
    dates=[base+timedelta(days=i) for i in range(DAYS)]
    codes=[v.strftime('%Y%m%d') for v in dates]
    masks={}
    for c in rows(z,'calendar',True):
        sid=c['service_id']
        if sid in masks:raise ValueError('duplicate calendar')
        masks[sid]=sum(1<<i for i,(dt,code) in enumerate(zip(dates,codes)) if c['start_date']<=code<=c['end_date'] and c[WK[dt.weekday()]]=='1')
    index={v:i for i,v in enumerate(codes)}
    for c in rows(z,'calendar_dates',True):
        if c['date'] not in index:continue
        sid=c['service_id'];bit=1<<index[c['date']];typ=c['exception_type']
        if typ=='1':masks[sid]=masks.get(sid,0)|bit
        elif typ=='2':masks[sid]=masks.get(sid,0)&~bit
        else:raise ValueError('bad calendar exception')
    return {s:m for s,m in masks.items() if m}


def summarize(deps):
    t=sorted(set(deps))
    if not t:return []
    def gap(v):
        gaps=[b-a for a,b in zip(v,v[1:]) if b>a]
        return [v[0],v[-1],len(v),min(gaps) if gaps else 0,max(gaps) if gaps else 0]
    # The first row describes all origin departures on this service date.
    # Within each part of the day compare only departures in that time band.
    return [gap(t)]+[[i,*gap(part)] for i,(a,b) in enumerate(zip(BANDS,BANDS[1:]))
                       if (part:=[v for v in t if a<=v<b]) and len(part)!=len(t)]


def compact_windows(windows):
    # EMT repeats a frequency window for many trip IDs. Do not expand each band
    # or sum their rates. Preserve overlapping *different* operator estimates.
    out=[]
    for a,b,h in sorted(set(windows),key=lambda v:(v[2],v[0],v[1])):
        if out and h==out[-1][2] and a<=out[-1][1]+1: out[-1][1]=max(out[-1][1],b)
        else:out.append([a,b,h])
    return sorted(out)


def compile_network(path,base):
    with ZipFile(path) as z:
        if len(z.infolist())>100:raise ValueError('unexpected ZIP structure')
        masks=calendars(z,base)
        routes={}
        codes=Counter()
        for r in rows(z,'routes'):
            if r.get('route_type')!='3':continue
            code=r['route_short_name'].strip(); key=code.lower()
            if not CODE.fullmatch(code) or r['route_id'] in routes: raise ValueError('invalid route identifier')
            codes[key]+=1;routes[r['route_id']]=[code,text(r.get('route_long_name')),{}]
        stops={r['stop_id']:text(r['stop_name']) for r in rows(z,'stops')}
        # Only trips with at least one valid date in the actual calendar window.
        trips={}
        for r in rows(z,'trips'):
            mask=masks.get(r['service_id'])
            if not mask or r['route_id'] not in routes:continue
            if len(trips)>=200000:raise ValueError('too many active trips')
            trips[r['trip_id']]=(r['route_id'],mask,text(r.get('trip_headsign')),text(r.get('direction_id'),3),text(r.get('shape_id')))
        # stream large stop_times.txt; select first scheduled pickup regardless of file order.
        first={}
        with z.open(next(i for i in z.infolist() if i.filename.rsplit('/',1)[-1]=='stop_times.txt' and i.file_size<=MAX_SOURCE)) as raw,io.TextIOWrapper(raw,encoding='utf-8-sig',newline='') as stream:
            tab=csv.reader(stream);head=next(tab);ti,si,de,st=map(head.index,('trip_id','stop_sequence','departure_time','stop_id'))
            pu=head.index('pickup_type') if 'pickup_type' in head else -1
            for i,r in enumerate(tab):
                if i>=MAX_ROWS:raise ValueError('too many stop times')
                tid=r[ti]
                if tid not in trips or (pu>=0 and r[pu]=='1') or not r[de]:continue
                seq=int(r[si]);cur=first.get(tid)
                if cur is None or seq<cur[0]:first[tid]=(seq,r[st],r[de])
        used_frequency=set()
        def bucket(tid):
            rid,mask,dest,direction,shape=trips[tid]
            origin=stops.get(first[tid][1],first[tid][1])
            variant=(direction,origin,dest,shape)
            return routes[rid][2].setdefault(mask,{}).setdefault(variant,[set(),set()])
        for r in rows(z,'frequencies',True):
            tid=r['trip_id']
            if tid not in trips or tid not in first:continue
            a,b,h=secs(r['start_time']),secs(r['end_time']),int(r['headway_secs'])
            if not (a<b and 0<h<=86400):raise ValueError('bad published headway')
            bucket(tid)[0].add((a,b,h));used_frequency.add(tid)
        for tid,(_,stop,departure) in first.items():
            if tid not in used_frequency:bucket(tid)[1].add(secs(departure))
        del first,trips
        feed=next(rows(z,'feed_info',True),{})
        # GTFS metadata release, not the timestamp of a local HTTP fetch.
        version=text(feed.get('feed_version'),80)
        updated=max((str(i.date_time[0])+'-%02d-%02d'%i.date_time[1:3] for i in z.infolist()
                     if i.filename.rsplit('/',1)[-1] in ('routes.txt','trips.txt','frequencies.txt','calendar.txt')),default='')
    result={}
    for rid,(code,label,by_mask) in routes.items():
        days={}
        for i in range(DAYS):
            key=tuple(m for m in by_mask if m&(1<<i))
            if key:days[key]=days.get(key,0)|(1<<i)
        profiles=[]
        for active,bitset in days.items():
            v={}
            for m in active:
                for k,(windows,deps) in by_mask[m].items():
                    f,t=v.setdefault(k,[set(),set()]);f.update(windows);t.update(deps)
            parts=[]
            collisions=defaultdict(int)
            for d,orig,dest,shape in sorted(v):
                collisions[(d,orig,dest)]+=1
            indices=defaultdict(int)
            for k,(windows,deps) in sorted(v.items()):
                d,orig,dest,shape=k;indices[k[:3]]+=1
                parts.append([orig,dest,indices[k[:3]] if collisions[k[:3]]>1 else 0,compact_windows(windows),summarize(deps)])
            if parts:profiles.append([format(bitset,'x'),parts])
        slug=code.lower()
        if codes[slug]>1:slug+='-'+hashlib.sha256(rid.encode()).hexdigest()[:10]
        if slug in result:raise ValueError('duplicate route slug')
        result[slug]=[code,label,profiles]
    return {'version':version,'sourceDate':updated,'routes':result}


def fetch_zip(url,dest):
    from urllib.request import build_opener, HTTPRedirectHandler, Request
    def allowed(target):
        h=urlsplit(target)
        if (h.scheme!='https' or h.port not in (443,None) or not h.hostname or h.username or h.password
                or not any(h.hostname==d or h.hostname.endswith('.'+d) for d in ALLOWED_HOSTS)):
            raise ValueError('unexpected GTFS distribution host')
    class DistributionRedirect(HTTPRedirectHandler):
        max_redirections=4
        def redirect_request(self,req,fp,code,msg,headers,newurl):
            allowed(newurl)
            return super().redirect_request(req,fp,code,msg,headers,newurl)
    # Read a whole static file, caching the derivative. Never resolve an arbitrary
    # location from a GTFS row or let a redirect downgrade TLS.
    allowed(url)
    req=Request(url,headers={'User-Agent':'Anden Madrid public transport schedules (github.com/air17/anden)'})
    with build_opener(DistributionRedirect).open(req,timeout=35) as res,open(dest,'wb') as out:
        if res.status!=200:raise ValueError('expected full schedule file')
        if int(res.headers.get('Content-Length') or 0)>MAX_ZIP:raise ValueError('oversized GTFS archive')
        size=0
        while chunk:=res.read(256*1024):
            size+=len(chunk)
            if size>MAX_ZIP:raise ValueError('oversized GTFS archive')
            out.write(chunk)


def refresh(directory=None,local=None,base=None,minimum=MIN_ACTIVE):
    directory=Path(directory or cache_dir())
    base=base or datetime.now(MADRID).date()
    snap={'schema':1,'base':base.isoformat(),'days':DAYS,'networks':{}}
    # Sequential: at most one temporary archive on the existing catalogue volume.
    for key,(url,_) in SOURCES.items():
        if local and key in local: model=compile_network(local[key],base)
        else:
            with tempfile.NamedTemporaryFile(dir=directory,suffix='.zip') as tmp:
                fetch_zip(url,tmp.name)
                model=compile_network(tmp.name,base)
        active=sum(bool(v[2]) for v in model['routes'].values())
        if active<minimum.get(key,1):raise ValueError('incomplete or expired '+key+' GTFS')
        snap['networks'][key]=model
    raw=json.dumps(snap,ensure_ascii=False,separators=(',',':'),sort_keys=True).encode()
    if len(raw)>MAX_SNAPSHOT:raise ValueError('oversized derived data')
    blob=gzip.compress(raw,compresslevel=6,mtime=0)
    target=directory/FILE
    if not target.is_file() or target.read_bytes()!=blob:atomic_write(target,blob)
    return snap


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--publish',action='store_true',required=True)
    p.add_argument('--directory',type=Path)
    p.add_argument('--emt-zip',type=Path)
    p.add_argument('--regional-zip',type=Path)
    args=p.parse_args()
    refresh(args.directory,{k:v for k,v in [('emt',args.emt_zip),('regional',args.regional_zip)] if v})
