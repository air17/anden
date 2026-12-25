"""Validated, versioned bus stop snapshot shared by the API and refresh worker."""
from dataclasses import dataclass
from datetime import datetime, timezone
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
from threading import RLock

BUNDLED = Path(__file__).parent / 'data/bus-catalogue.json.gz'
CACHE_DIR = Path('/var/cache/anden-catalogues')
MIN_STOPS = {'6': 4000, '8': 7000}
MAX_RAW = 12 * 1024 * 1024


def cache_dir():
    return Path(os.getenv('ANDEN_CATALOGUES', CACHE_DIR / 'catalogues.json')).parent


def iso_now():
    return datetime.now(timezone.utc).isoformat()


def atomic_write(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as out:
        temp = Path(out.name)
        try:
            out.write(data)
            out.flush()
            os.fchmod(out.fileno(), 0o644)
            os.fsync(out.fileno())
            out.close()
            os.replace(temp, path)
        finally:
            temp.unlink(missing_ok=True)


def validate(data):
    if data['version'] != 1 or not isinstance(data['stops'], list):
        raise ValueError('Invalid catalogue version')
    if any(not isinstance(data['sources'].get(k), str) or not re.fullmatch(r'\d{8}', data['sources'][k]) for k in MIN_STOPS):
        raise ValueError('Invalid source date')
    counts = dict.fromkeys(MIN_STOPS, 0)
    ids = set()
    codes = {}
    for row in data['stops']:
        if not isinstance(row,list) or len(row)!=7:
            raise ValueError('Invalid stop format')
        sid,code,name,lat,lon,bearing,routes = row
        if (not isinstance(sid,str) or not re.fullmatch(r'[68]_\d+',sid) or sid in ids
                or not isinstance(code,str) or (code and not re.fullmatch(r'\d{1,7}',code))
                or (name is not None and (not isinstance(name,str) or len(name)>300))
                or not (38<lat<43 and -7<lon<-1)
                or (bearing is not None and (not isinstance(bearing,(int,float)) or not 0<=bearing<360))
                or not isinstance(routes,list) or any(not isinstance(r,list) or len(r)!=2 or not all(isinstance(x,str) and len(x)<=300 for x in r) for r in routes)):
            raise ValueError('Invalid or duplicate stop')
        ids.add(sid)
        net=sid[0]
        counts[net]+=1
        if code:
            codes.setdefault(f'{net}_{code}',set()).update(r[0] for r in routes)
    if any(counts[k]<v for k,v in MIN_STOPS.items()):
        raise ValueError('Incomplete stop catalogue')
    return counts,codes


def decode(blob):
    if not blob or len(blob)>MAX_RAW:
        raise ValueError('Invalid compressed catalogue size')
    import io
    with gzip.GzipFile(fileobj=io.BytesIO(blob)) as stream:
        raw=stream.read(MAX_RAW+1)
    if len(raw)>MAX_RAW:
        raise ValueError('Oversized catalogue')
    return json.loads(raw)


@dataclass(frozen=True)
class Snapshot:
    blob: bytes
    version: str
    data: dict
    counts: dict
    codes: dict
    cached: bool


class CatalogueStore:
    def __init__(self, directory=None, bundled=BUNDLED):
        self.directory=Path(directory) if directory is not None else cache_dir()
        self.bundled=Path(bundled)
        self.path=self.directory/'bus-catalogue.json.gz'
        self.report=self.directory/'bus-catalogue-status.json'
        self.lock=RLock()
        self.signature=None
        self.snapshot=None

    @staticmethod
    def file_signature(path):
        try:
            s=path.stat()
            return s.st_ino,s.st_mtime_ns,s.st_size
        except OSError:
            return None

    def current(self):
        with self.lock:
            sig=self.file_signature(self.path),self.file_signature(self.bundled)
            if self.snapshot is not None and sig==self.signature:
                return self.snapshot
            for path in (self.path,self.bundled):
                try:
                    blob=path.read_bytes()
                    data=decode(blob)
                    counts,codes=validate(data)
                    result=Snapshot(blob,hashlib.sha256(blob).hexdigest(),data,counts,codes,path==self.path)
                except (OSError,ValueError,TypeError,KeyError,AttributeError,OverflowError,EOFError):
                    continue
                self.snapshot,self.signature=result,sig
                return result
            # No publish occurs until a complete new snapshot has been validated.
            if self.snapshot is not None:
                return self.snapshot
            raise ValueError('No valid bus catalogue available')

    def read_report(self):
        try:
            data=json.loads(self.report.read_text())
            if not isinstance(data,dict):return {}
            return data
        except (OSError,ValueError):
            return {}

    def status(self):
        report=self.read_report()
        try:snapshot=self.current()
        except ValueError:return {'state':'error','counts':{},'sources':{},'checkedAt':report.get('checkedAt'),'cached':False}
        changed=report.get('changedAt')
        if snapshot.cached and not changed:
            try:changed=datetime.fromtimestamp(self.path.stat().st_mtime,timezone.utc).isoformat()
            except OSError:pass
        return {'state':report.get('state','unknown'),'checkedAt':report.get('checkedAt'),
                'changedAt':changed if snapshot.cached else None,
                'counts':snapshot.counts,'sources':snapshot.data['sources'],
                'observedSources':report.get('observedSources'),
                'changes':report.get('changes'),'cached':snapshot.cached}
