"""Small, offline-only fallback for public planned Cercanías timetables.

Reuses the validated railway GTFS builder when the normal legs database is
unavailable/outdated; stores ONLY published timetable facts, not live arrivals
or geometry, in the already shared catalogue volume. One daily maintenance job.
The packaged seed was built from the official Renfe GTFS (CC BY 4.0).
"""
from collections import defaultdict
from datetime import date, datetime, timedelta
import argparse
import gzip
import io
import json
from pathlib import Path
import re
import tempfile
from threading import RLock
import time
from zoneinfo import ZoneInfo
import requests

from bus_catalogue import atomic_write, cache_dir

MADRID=ZoneInfo('Europe/Madrid')
FILE='renfe-planned.json.gz'
SEED=Path(__file__).parent/'data'/FILE
MAX_RAW=4_000_000
MAX_COMPRESSED=1_000_000
MAX_GROUPS=10000
MAX_VALUES=200000
SID=re.compile(r'[0-9]{5}')
LINE=re.compile(r'C[1-9][0-9]?[a-z]?')

def today():
    return datetime.now(MADRID).date()

def low(day):
    return int(datetime.combine(day,datetime.min.time(),MADRID).timestamp())

def encode_index(index,day):
    # Import lazily so the renderer can import this module without a cycle.
    from renfe_timetable import _read
    days={}
    for offset in range(4):
        d=day+timedelta(days=offset)
        facts=_read(Path(index),d)
        if facts is None:
            continue
        st,orig,served,_=facts
        start=low(d)
        days[d.isoformat()]=[
            [[sid,line,dst,[x-start for x in times]] for sid,groups in st.items() for (line,dst),times in groups.items()],
            [[line,src,dst,[x-start for x in times]] for line,groups in orig.items() for (src,dst),times in groups.items()],
            [[line,sorted(ids)] for line,ids in served.items()]
        ]
    if day.isoformat() not in days or not days[day.isoformat()][0]:
        raise ValueError('No published departures on current Madrid date')
    raw=json.dumps({'version':1,'base':day.isoformat(),'days':days},ensure_ascii=False,separators=(',',':')).encode()
    if len(raw)>MAX_RAW:raise ValueError('Oversized scheduled facts')
    blob=gzip.compress(raw,compresslevel=9,mtime=0)
    # Validate exactly what the read-side will accept.
    decode(blob)
    return blob

def decode(blob):
    if not blob or len(blob)>MAX_COMPRESSED:raise ValueError('Invalid compressed schedule')
    with gzip.GzipFile(fileobj=io.BytesIO(blob)) as stream:
        raw=stream.read(MAX_RAW+1)
    if len(raw)>MAX_RAW:raise ValueError('Oversized schedule')
    data=json.loads(raw)
    if data['version']!=1:raise ValueError('Unknown schedule version')
    base=date.fromisoformat(data['base'])
    all_days=data['days']
    if not isinstance(all_days,dict) or not 1<=len(all_days)<=4:raise ValueError('Invalid days')
    dates=set()
    facts={}
    count=0
    def station(x):
        if not isinstance(x,str) or not SID.fullmatch(x):raise ValueError('Invalid station')
        return x
    def line(x):
        if not isinstance(x,str) or not LINE.fullmatch(x):raise ValueError('Invalid line')
        return x
    for ds,groups in all_days.items():
        d=date.fromisoformat(ds)
        if not base<=d<=base+timedelta(days=3) or len(groups)!=3:raise ValueError('Invalid service date')
        if any(not isinstance(g,list) or len(g)>MAX_GROUPS for g in groups):raise ValueError('Oversized schedule groups')
        start=low(d);length=low(d+timedelta(days=1))-start
        st=defaultdict(dict);ori=defaultdict(dict);served={}
        def times(xs):
            nonlocal count
            if not isinstance(xs,list) or len(xs)>2000:raise ValueError('Invalid departures')
            count+=len(xs)
            if count>MAX_VALUES or any(type(x) is not int or not 0<=x<length for x in xs):raise ValueError('Departure outside service date')
            return [start+x for x in xs]
        for sid,ln,dst,xs in groups[0]:
            key=(line(ln),station(dst));s=station(sid)
            if key in st[s]:raise ValueError('Duplicate schedule group')
            st[s][key]=times(xs)
        for ln,src,dst,xs in groups[1]:
            ln=line(ln);key=(station(src),station(dst))
            if key in ori[ln]:raise ValueError('Duplicate origin group')
            ori[ln][key]=times(xs)
        for ln,ids in groups[2]:
            if not isinstance(ids,list) or len(ids)>500:raise ValueError('Invalid served stations')
            ln=line(ln)
            if ln in served:raise ValueError('Duplicate served group')
            served[ln]={station(x) for x in ids}
        dates.add(d.strftime('%Y%m%d'))
        facts[d]=(st,ori,served)
    if base not in facts or not facts[base][0]:raise ValueError('Empty base day')
    return base,{d:(*parts,dates) for d,parts in facts.items()}

class PlannedCache:
    def __init__(self,directory=None,bundled=SEED):
        self.target=(Path(directory) if directory is not None else cache_dir())/FILE
        self.bundled=Path(bundled);self.lock=RLock();self.sig=None;self.loaded=None
    def signature(self):
        def signature(p):
            try:
                s=p.stat();return s.st_dev,s.st_ino,s.st_mtime_ns,s.st_size
            except OSError:return None
        return (signature(self.target),signature(self.bundled))
    def facts(self,day):
        with self.lock:
            sig=self.signature()
            if sig!=self.sig or self.loaded is None:
                best=self.loaded
                for candidate in (self.bundled,self.target):
                    try:
                        if candidate.stat().st_size>MAX_COMPRESSED:raise ValueError('Oversized fallback')
                        value=decode(candidate.read_bytes())
                        if best is None or value[0]>=best[0]:best=value
                    except (OSError,ValueError,TypeError,KeyError,AttributeError,OverflowError,EOFError):
                        pass
                self.loaded=best;self.sig=sig
            return self.loaded[1].get(day) if self.loaded else None

def refresh(directory=None,index=None,day=None,archive=None):
    """Reuse the local current GTFS when possible, else obtain the same official
    ZIP once in a maintenance process. Never replace the live directions DB."""
    from renfe_directions import INDEX, URL, build
    import sqlite3,zipfile
    from contextlib import closing
    directory=Path(directory or cache_dir())
    day=day or today();index=Path(index or INDEX)
    try:
        if archive is not None:raise ValueError('Explicit archive requested')
        content=encode_index(index,day)
        # Reuse only if the existing index covers the ordinary next three days,
        # otherwise refresh the entire available operator calendar.
        if len(decode(content)[1])<4:raise ValueError('Incomplete local calendar')
    except (OSError,sqlite3.Error,ValueError,TypeError,OverflowError):
        with tempfile.TemporaryDirectory(dir=directory) as tmp:
            root=Path(tmp);source=Path(archive) if archive is not None else root/'source.zip'
            if archive is None:
                deadline=time.monotonic()+90
                with requests.get(URL,stream=True,timeout=(6,30),allow_redirects=False) as response:
                    response.raise_for_status()
                    if response.status_code!=200:raise ValueError('Expected full GTFS archive')
                    with source.open('wb') as out:
                        for block in response.iter_content(65536):
                            out.write(block)
                            if out.tell()>50_000_000 or time.monotonic()>deadline:
                                raise ValueError('GTFS download limit')
            temp_index=root/'temporary.db'
            with zipfile.ZipFile(source) as z,closing(sqlite3.connect(temp_index)) as db:
                if sum(item.file_size for item in z.infolist())>800_000_000:raise ValueError('Oversized GTFS')
                build(z,db,day)
            content=encode_index(temp_index,day)
    atomic_write(directory/FILE,content)
    print('Planned Cercanías fallback:',len(decode(content)[1]),'days,',len(content),'bytes')
    return len(content)

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--publish',action='store_true')
    p.add_argument('--seed-index',type=Path)
    p.add_argument('--archive',type=Path)
    p.add_argument('--directory',type=Path)
    args=p.parse_args()
    if args.seed_index is not None:
        SEED.write_bytes(encode_index(args.seed_index,today()))
        print('Packaged seed bytes:',SEED.stat().st_size)
    elif args.publish:
        refresh(args.directory,archive=args.archive)
    else:p.error('use --publish or --seed-index')
