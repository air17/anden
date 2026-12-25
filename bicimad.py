"""On-demand BiciMAD GBFS. Only two fixed URLs, shared concurrent requests, bounded memory."""
import asyncio
import json
import os
import time
from aiohttp import ClientError, ClientSession, ClientTimeout, web

ROOT='https://madrid.publicbikesystem.net/customer/gbfs/v2/es/'
FEEDS={'stations':'station_information','availability':'station_status'}


def count(v):
    return v if type(v) is int and 0<=v<=100000 else None


def flag(v):
    return bool(v) if type(v) in (bool,int) and v in (0,1) else None


def stamp(v):
    return v if type(v) is int and 0<v<4102444800 else None


def normalize(kind, doc):
    if not isinstance(doc,dict) or not isinstance(doc.get('data'),dict):raise ValueError('invalid GBFS object')
    updated=stamp(doc.get('last_updated'))
    rows=doc['data']['stations']
    if updated is None or not isinstance(rows,list) or not 0<len(rows)<=4000:
        raise ValueError('invalid GBFS')
    clean=[];seen=set()
    for r in rows:
        if not isinstance(r,dict):continue
        ident=str(r.get('station_id') or '')
        if not ident or len(ident)>80 or ident in seen:continue
        if kind=='stations':
            lat,lon=r.get('lat'),r.get('lon');name=r.get('name')
            if not(isinstance(lat,(int,float)) and isinstance(lon,(int,float)) and 39<lat<42 and -5.5<lon<-2 and isinstance(name,str) and name.strip()):continue
            code=str(r.get('short_name') or r.get('obcn') or '')[:30];prefix=code+' - '
            clean.append(dict(id=ident,code=code,name=(name[len(prefix):] if code and name.startswith(prefix) else name)[:180],
                              lat=round(lat,6),lon=round(lon,6),virtual=flag(r.get('is_virtual_station'))))
        else:
            clean.append(dict(id=ident,bikes=count(r.get('num_bikes_available')),docks=count(r.get('num_docks_available')),
                              at=stamp(r.get('last_reported')),installed=flag(r.get('is_installed')),
                              rent=flag(r.get('is_renting')),returns=flag(r.get('is_returning'))))
        seen.add(ident)
    if not clean:raise ValueError('empty GBFS')
    return dict(updated=updated,stations=clean)


async def fetch_feed(session,kind):
    async with session.get(ROOT+FEEDS[kind],allow_redirects=False) as res:
        if res.status!=200:raise ValueError('unavailable GBFS')
        body=bytearray()
        async for block in res.content.iter_chunked(65536):
            body.extend(block)
            if len(body)>5*1024*1024:raise ValueError('oversize GBFS')
    return normalize(kind,json.loads(body))


def install_bikes(app):
    session=None;pending={};cache={}
    enabled=os.getenv('ANDEN_BICIMAD','1')!='0'
    async def update(kind):
        try:
            try:
                data=await fetch_feed(session,kind)
                status,ttl=200,(1800 if kind=='stations' else 25)
            except (ClientError,TimeoutError,ValueError,TypeError,KeyError):
                status,ttl,data=502,8,{'error':'bike_feed_unavailable'}
            cache[kind]=(time.monotonic()+ttl,status,data)
            return status,data
        finally:pending.pop(kind,None)
    async def handle(req):
        nonlocal session
        kind=req.match_info['kind']
        if not enabled or kind not in FEEDS:return web.json_response({'error':'unavailable'},status=404)
        hit=cache.get(kind)
        if hit and hit[0]>time.monotonic():status,data=hit[1:]
        else:
            if kind not in pending:
                if session is None:session=ClientSession(trust_env=True,timeout=ClientTimeout(total=7))
                pending[kind]=asyncio.create_task(update(kind))
            status,data=await asyncio.shield(pending[kind])
        return web.json_response(data,status=status,headers={'Cache-Control':'no-store'})
    async def close(_):
        jobs=list(pending.values())
        for job in jobs:job.cancel()
        if jobs:await asyncio.gather(*jobs,return_exceptions=True)
        if session is not None:await session.close()
    app.router.add_get('/api/bus/bikes/{kind}',handle)
    app.on_cleanup.append(close)
