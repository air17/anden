"""Read-only, on-demand bus stop boards. Isolated from rail workers and polling."""
import math
import asyncio
from collections import OrderedDict
from datetime import datetime, timezone
import json
import re
import time
from threading import Lock

from aiohttp import ClientSession, ClientTimeout, ClientError, web
from emt_provider import Provider
from oktransit_bus import Provider as OkProvider
from map_settings import MODERN
from arrival_cache_settings import DEFAULT as DEFAULT_ARRIVAL_CACHE

from bus_catalogue import CatalogueStore
UPSTREAM = 'https://www.crtm.es/widgets/api/GetStopsTimes.php'
LIMIT = 384 * 1024
CODE = re.compile(r'[68]_[0-9]{1,7}\Z')


def stamp(value):
    if not isinstance(value, str):return None
    try:
        x=datetime.fromisoformat(value.replace('Z','+00:00'))
        return x if x.utcoffset() is not None else None
    except (ValueError,TypeError,OverflowError):return None


def normalize(data, stop, now):
    board=data['stopTimes']
    if board['stop']['codStop']!=stop:raise ValueError('stop mismatch')
    updated=stamp(board['actualDate'])
    if updated is None or not -30<=(now-updated).total_seconds()<=120:
        raise ValueError('stale operator response')
    times=board.get('times')
    if not isinstance(times,dict):raise ValueError('malformed times')
    entries=times.get('Time',[])
    if isinstance(entries,dict):entries=[entries]
    if not isinstance(entries,list):raise ValueError('malformed trips')
    result=[];seen=set()
    for entry in entries:
        if not isinstance(entry,dict):continue
        line=entry.get('line')
        if not isinstance(line,dict) or str(line.get('codMode'))!=stop[0]:continue
        name=str(line.get('shortDescription') or '').strip()[:20]
        terminal=entry.get('destinationStop')
        dest=(terminal.get('name') if isinstance(terminal,dict) else '') or entry.get('destination')
        eta=stamp(entry.get('time'))
        if not name or not isinstance(dest,str) or not dest.strip() or eta is None:continue
        if not -30<=(eta-now).total_seconds()<=86400:continue
        dest=dest.strip()[:160]
        key=(name,dest,eta)
        if key in seen:continue
        seen.add(key)
        # A fresh operator response may also contain timetable-based entries.
        # A vehicle ID is merely attribution, not proof of GPS measurement.
        result.append(dict(line=name,destination=dest,at=eta.isoformat(),
                           vehicle=bool(str(entry.get('codVehicle') or '').strip())))
    result.sort(key=lambda t:datetime.fromisoformat(t['at']))
    board=dict(stop=stop,asOf=updated.isoformat(),arrivals=result[:80])
    if stop.startswith('6_'):board['source']='crtm'
    return board


async def fetch_board(session,stop):
    async with session.get(UPSTREAM,params={'codStop':stop,'type':'1','orderBy':'2','stopTimesByIti':'3'},
                           allow_redirects=False) as res:
        if res.status!=200:raise ValueError('operator unavailable')
        payload=bytearray()
        async for part in res.content.iter_chunked(16384):
            payload.extend(part)
            if len(payload)>LIMIT:raise ValueError('response too large')
    return normalize(json.loads(payload),stop,datetime.now(timezone.utc))


class BusStatus:
    """Anonymous, in-memory status of real on-demand board checks; no polling."""
    def __init__(self,catalogues=None):
        self.lock=Lock()
        self.catalogues=catalogues or CatalogueStore()
        self.last={}

    def record(self, network, board, status, now=None):
        with self.lock:
            self.last[network]=(time.time() if now is None else now,
                                status==200, board.get('source','crtm') if status==200 else None)

    def snapshot(self, now=None):
        now=time.time() if now is None else now
        with self.lock:
            try:
                current=self.catalogues.current()
                counts,dates=current.counts,current.data['sources']
            except ValueError:
                counts,dates={'6':None,'8':None},{}
            result={}
            for key,network in (('6','bus_emt'),('8','bus_regional')):
                last=self.last.get(network)
                timestamp,ok,source=last or (None,None,None)
                state='unknown' if last is None else 'old' if now-timestamp>300 else 'ok' if ok else 'error'
                date=dates.get(key)
                result[network]={'stops':counts[key],
                    'catalogueDate':date if isinstance(date,str) and re.fullmatch(r'\d{8}',date) else None,
                    'state':state,'lastCheck':datetime.fromtimestamp(timestamp,timezone.utc).isoformat() if last else None,
                    'lastOk':ok,'source':source}
            return result


def install_buses(app, emt_settings=None, bus_status=None, monitor=None, board_key=None, map_settings=None, ok_provider=None, force_refresh_key=None, cache_settings=None):
    from bicimad import install_bikes
    install_bikes(app)
    emt=Provider(emt_settings)
    ok=ok_provider if ok_provider is not None else OkProvider()
    # No catalogue load, network connection or background timer on rail visits.
    catalogues=bus_status.catalogues if bus_status else CatalogueStore()
    session=None;pending={};cache=OrderedDict()
    def response(data,status=200,**headers):
        return web.json_response(data,status=status,headers={'Cache-Control':'no-store',**headers})
    def expires(cached):
        # Re-evaluate the lifetime of successful boards on every request.
        # Error cooldown remains fixed even when the setting changes.
        ttl = (cache_settings.current() if cache_settings else DEFAULT_ARRIVAL_CACHE) if cached[2]==200 else 6
        return cached[0]+ttl
    def board_response(key,board,status):
        cached=cache.get(key)
        remaining=(max(0,math.ceil((expires(cached)-time.monotonic())*1000))
                   if status==200 and cached and cached[1] is board else 0)
        return response(board,status,**{'X-Anden-Refresh-After-Ms':str(remaining)})
    async def map_config(request):
        return response({'version':map_settings.current() if map_settings else MODERN})
    async def catalogue(request):
        try:current=await asyncio.to_thread(catalogues.current)
        except ValueError:return response({'error':'catalogue_unavailable'},503)
        headers={'ETag':'"'+current.version+'"','Cache-Control':'public, no-cache','X-Content-Type-Options':'nosniff'}
        if any(tag.value in ('*',current.version) for tag in request.if_none_match or []):
            return web.Response(status=304,headers=headers)
        return web.Response(body=current.blob,headers={**headers,'Content-Type':'application/json','Content-Encoding':'gzip'})
    async def update(key,lines):
        stop,_,_=key
        network='bus_emt' if stop.startswith('6_') else 'bus_regional'
        if monitor:monitor.count(network,'calls')
        try:
            try:
                blue=stop.startswith('6_')
                deadline=time.monotonic()+9
                board=await emt.board(session,stop) if blue else None
                if blue and board is None:
                    # Prefer genuine third-party forecasts over timetable-like
                    # CRTM data, but reserve time for the proven fallback.
                    try:
                        async with asyncio.timeout(max(.1,min(3.5,deadline-time.monotonic()-2.5))):
                            board=await ok.board(session,stop,lines)
                    except TimeoutError:
                        board=None
                if board is None:
                    if blue:
                        async with asyncio.timeout(max(.1,deadline-time.monotonic())):board=await fetch_board(session,stop)
                    else:board=await fetch_board(session,stop)
                status=200
            except (ClientError,TimeoutError,ValueError,KeyError,TypeError,AttributeError):
                board={'error':'operator_unavailable'};status=502
                if monitor:monitor.count(network,'failed')
            if bus_status:bus_status.record(network,board,status)
            cache[key]=(time.monotonic(),board,status)
            cache.move_to_end(key)
            if len(cache)>512:cache.popitem(last=False)
            return board,status
        finally:pending.pop(key,None)
    async def arrivals(request):
        nonlocal session
        codes=request.query.getall('stop',[])
        if len(codes)!=1 or not CODE.fullmatch(codes[0]):return response({'error':'invalid_stop'},400)
        stop=codes[0]
        try:current=await asyncio.to_thread(catalogues.current)
        except ValueError:return response({'error':'catalogue_unavailable'},503)
        if stop not in current.codes:return response({'error':'unknown_stop'},404)
        network='bus_emt' if stop.startswith('6_') else 'bus_regional'
        if board_key is not None:request[board_key]=network
        key=(stop,emt_settings.snapshot()[0] if stop.startswith('6_') and emt_settings else 0,current.version)
        cached=cache.get(key)
        force=bool(force_refresh_key is not None and request.get(force_refresh_key,False))
        # Never bypass a failed-provider cooldown; the override only skips a successful board cache.
        if cached and expires(cached)>time.monotonic() and (not force or cached[2]!=200):
            if monitor:monitor.count(network,'hits')
            return board_response(key,*cached[1:])
        if key in pending:
            if monitor:monitor.count(network,'joined')
        else:
            if len(pending)>=6:return response({'error':'busy'},503)
            if session is None:session=ClientSession(trust_env=True,timeout=ClientTimeout(total=7))
            pending[key]=asyncio.create_task(update(key,current.codes[stop]))
        return board_response(key,*(await asyncio.shield(pending[key])))
    async def close(_):
        tasks=list(pending.values())
        for task in tasks:task.cancel()
        if tasks:await asyncio.gather(*tasks,return_exceptions=True)
        if session is not None:await session.close()
    app.router.add_get('/api/bus/map-config',map_config)
    app.router.add_get('/api/bus/stops',catalogue)
    app.router.add_get('/api/bus/arrivals',arrivals)
    app.on_cleanup.append(close)
