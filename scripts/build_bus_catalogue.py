"""Build the hidden bus map from the official CRTM M6/M8 open-data services.

Builds the bundled release asset on request; the weekly runtime refresh also
uses the same source parser through bus_catalogue_update. No requests during
rail startup.
"""
import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date
import gzip
import json
import math
from pathlib import Path
import re
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen

BASE = 'https://services5.arcgis.com/UxADft6QPcvFyDU1/arcgis/rest/services/M{}_Red/FeatureServer/{}/query'
ROOT = Path(__file__).resolve().parents[1]
FIELDS = 'IDESTACION,CODIGOESTACION,CODIGOEMPRESA,DENOMINACION,LINEAS,FECHAACTUAL,FECHAINICIO,FECHAFIN'
ROUTES = 'IDFITINERARIO,IDFESTACION,NUMEROORDEN,NUMEROLINEAUSUARIO,FECHAINICIO,FECHAFIN'
def query(mode, layer, **params):
    url = BASE.format(mode, layer)+'?'+urlencode(dict(f='json',where='1=1',**params))
    for attempt in range(3):
        try:
            with urlopen(Request(url,headers={'User-Agent':'Anden bus catalogue/1.0'}),timeout=45) as res:
                obj=json.load(res)
            if 'error' in obj: raise ValueError(obj['error'])
            return obj
        except (OSError,ValueError):
            if attempt==2: raise
            time.sleep(2**attempt)

def rows(mode, layer, fields):
    count=query(mode,layer,returnCountOnly='true')['count']
    # ORDER BY plus an independent total count detects incomplete paging.
    def page(offset):
        data=query(mode,layer,outFields=fields,orderByFields='OBJECTID ASC',outSR=4326,
                   returnGeometry='true' if layer==0 else 'false',
                   resultRecordCount=1000,resultOffset=offset)
        return data['features']
    with ThreadPoolExecutor(4) as pool:
        result=[f for batch in pool.map(page,range(0,count,1000)) for f in batch]
    if len(result)!=count: raise ValueError(f'Incomplete M{mode}/{layer} snapshot')
    return result

def current(a,today):
    start=str(a.get('FECHAINICIO') or '');end=str(a.get('FECHAFIN') or '')
    return not(start and start>today or end and end<today)

def build(mode):
    today=date.today().strftime('%Y%m%d')
    stops={}; directed=defaultdict(set); bearings=defaultdict(set); dates=[]
    for f in rows(mode,0,FIELDS):
        a=f['attributes']; g=f['geometry']
        if not current(a,today):continue
        station=a['IDESTACION']
        if station in stops:raise ValueError('Duplicate station in upstream snapshot')
        code=str(a.get('CODIGOEMPRESA' if mode==6 else 'CODIGOESTACION') or '').strip()
        # The EMT printed stop number is CODIGOEMPRESA, *not* internal CODIGOESTACION.
        # If absent do not silently substitute a different EMT stop's number.
        if not re.fullmatch(r'\d{1,7}',code):code=''
        label=a['DENOMINACION']; lat=round(g['y'],6);lon=round(g['x'],6)
        if not (38<lat<43 and -7<lon<-1):raise ValueError((station,lat,lon))
        stops[station]=[station,code,label,lat,lon,None,[],a.get('LINEAS') or '']
        if a.get('FECHAACTUAL'):dates.append(a['FECHAACTUAL'])
    groups=defaultdict(list)
    for f in rows(mode,3,ROUTES):
        a=f['attributes']
        if current(a,today) and a.get('IDFITINERARIO') and a.get('IDFESTACION') and a.get('NUMEROORDEN') is not None:
            groups[a['IDFITINERARIO']].append((int(a['NUMEROORDEN']),a['IDFESTACION'],str(a['NUMEROLINEAUSUARIO']).strip()))
    for route in groups.values():
        route.sort()
        if len(route)<2 or route[-1][1] not in stops:continue
        dest=stops[route[-1][1]][2]
        for (_,sid,line),(_,nid,_) in zip(route,route[1:]):
            if sid not in stops:continue
            directed[sid].add((line,dest))
            if nid not in stops:continue
            _,_,_,lat,lon,*_=stops[sid];_,_,_,ny,nx,*_=stops[nid]
            if (lat,lon)!=(ny,nx):
                bearings[sid].add((nid,round(math.degrees(math.atan2((nx-lon)*math.cos(math.radians(lat)),ny-lat)))%360))
    for sid,s in stops.items():
        labels=set(x.strip() for x in s.pop().split(',') if x.strip())
        labels-=set(l for l,_ in directed[sid])
        s[6]=sorted(directed[sid]|{(l,'') for l in labels})
        # Only draw a directional arrow if outgoing adjacent stops agree.
        angles=[math.radians(a) for _,a in bearings[sid]]
        if angles:
            heading=math.atan2(sum(math.sin(a) for a in angles),sum(math.cos(a) for a in angles))
            if all(math.cos(a-heading)>.84 for a in angles):s[5]=round(math.degrees(heading))%360
    if len(stops)<(4000 if mode==6 else 7000) or not any(s[6] for s in stops.values()):
        raise ValueError('Refusing to publish incomplete bus catalogue')
    return max(dates),sorted(stops.values())

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--output',type=Path,default=ROOT/'data/bus-catalogue.json.gz')
    path=parser.parse_args().output
    sources={};stops=[]
    for mode in (6,8):
        stamp,items=build(mode);sources[str(mode)]=stamp;stops.extend(items)
        print(f'M{mode}: {len(items)} stops, edited {stamp}',flush=True)
    data=json.dumps(dict(version=1,sources=sources,stops=stops),ensure_ascii=False,separators=(',',':')).encode()
    tmp=path.with_suffix('.tmp');tmp.write_bytes(gzip.compress(data,compresslevel=9,mtime=0));tmp.replace(path)
    print(f'{len(stops)} stops; {path.stat().st_size} compressed bytes',flush=True)
if __name__=='__main__':main()
