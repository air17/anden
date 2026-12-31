"""Async HTTP, with bounded pools for the existing blocking operator clients."""
import asyncio
from collections import OrderedDict
from functools import partial
from concurrent.futures import ThreadPoolExecutor
import ipaddress
import io
import logging
import math
import os
import re
import time
from types import SimpleNamespace
from pathlib import Path

from aiohttp import web

from admin_control import handle as admin_request
from line_outages import annotate
from push_service import install_push
import renfe_provider
from server import ROOT, UpstreamError, fetch_arrivals, log_usage
from usage_log import UsageWriter
from monitoring import Monitor


BOARD = web.RequestKey('board',str) if hasattr(web,'RequestKey') else 'board'
STALE = web.RequestKey('stale',bool) if hasattr(web,'RequestKey') else 'stale'
FORCE_REFRESH = web.RequestKey('force_refresh',bool) if hasattr(web,'RequestKey') else 'force_refresh'
REFRESH_AUTH_HEADER = 'X-Anden-Refresh-Authorization'
ARRIVAL_PATHS = ('/api/arrivals','/api/renfe/arrivals','/api/bus/arrivals')


class Limiter:
    def __init__(self, burst, rate, capacity=4096):
        self.burst, self.rate, self.capacity = burst, rate, capacity
        self.buckets = OrderedDict()

    def allow(self, key, now):
        tokens, last = self.buckets.pop(key, (self.burst, now))
        tokens = min(self.burst, tokens + max(0, now-last)*self.rate)
        allowed = tokens >= 1
        self.buckets[key] = (tokens - int(allowed), now)
        if len(self.buckets) > self.capacity:
            self.buckets.popitem(last=False)
        return allowed


class Busy(Exception):
    pass


class Boards:
    def __init__(self, monitor, network):
        self.monitor, self.network = monitor, network
        self.pool = ThreadPoolExecutor(8, thread_name_prefix='boards')
        self.slots = asyncio.Semaphore(8)
        self.jobs = {}
        self.failures = {}

    async def get(self, service, station, force=False):
        key = (service, station)
        with service.lock:
            cached = service.cache.get(station)
        now = time.monotonic()
        if cached and not force and now-cached[0] < service.cache_lifetime():
            self.monitor.count(self.network,'hits')
            return cached[1]
        job = self.jobs.get(key)
        if job is not None:
            self.monitor.count(self.network,'joined')
            return await asyncio.shield(job)
        # A hot-swapped catalogue starts with its own station cache.
        if self.failures and next(iter(self.failures))[0] is not service:
            self.failures.clear()
        until, attempts = self.failures.get(key, (0, 0))
        if now < until:
            return self.fallback(cached, 'source')
        if len(self.jobs) >= 16:
            return self.fallback(cached, 'busy')
        job = self.jobs[key] = asyncio.create_task(self.fetch(service,station,key,cached,attempts))
        job.add_done_callback(lambda task: None if task.cancelled() else task.exception())
        return await asyncio.shield(job)

    @staticmethod
    def fallback(cached, reason):
        if cached and time.monotonic()-cached[0] < 120:
            # Keep source, fetchedAt, and individual prediction times unchanged.
            return dict(cached[1], stale=True, staleReason=reason)
        if reason == 'busy':
            raise Busy()
        raise UpstreamError('Metro Madrid is temporarily unavailable; no predictions were invented.')

    async def fetch(self, service, station, key, cached, attempts):
        try:
            try:
                await asyncio.wait_for(self.slots.acquire(), 1.5)
            except TimeoutError:
                return self.fallback(cached, 'busy')
            try:
                self.monitor.count(self.network,'calls')
                data = await asyncio.get_running_loop().run_in_executor(
                    self.pool, service.fetcher or partial(fetch_arrivals,monitor=self.monitor),
                    service.stations[station])
            except (UpstreamError, renfe_provider.RenfeUpstreamError):
                self.monitor.count(self.network,'failed')
                self.failures[key] = (time.monotonic()+min(30, 2**min(5, attempts+1)), attempts+1)
                return self.fallback(cached, 'source')
            finally:
                self.slots.release()
            self.failures.pop(key,None)
            with service.lock:
                service.cache[station] = (time.monotonic(), data)
            return data
        finally:
            self.jobs.pop(key,None)


def client_ip(request):
    peer = request.remote or '127.0.0.1'
    forwarded = request.headers.get('X-Anden-Client-IP')
    proxy_socket = os.getenv('ANDEN_PROXY_SOCKET')
    via_proxy = (not request.remote and proxy_socket and request.transport is not None
                 and request.transport.get_extra_info('sockname') == proxy_socket)
    if forwarded and (via_proxy or (request.remote and ipaddress.ip_address(peer).is_loopback)):
        try:
            return str(ipaddress.ip_address(forwarded))
        except ValueError:
            pass
    return peer


def response(status, data, **headers):
    return web.json_response(data,status=status,headers={'Cache-Control':'no-store',**headers})


def create_app(http):
    if not hasattr(http,'monitor'):
        http.monitor = Monitor()
    monitor = http.monitor
    if http.renfe_service.fetcher is renfe_provider.fetch_arrivals:
        http.renfe_service.fetcher = partial(renfe_provider.fetch_arrivals, monitor=monitor)
    boards = {n: Boards(monitor,n) for n in ('metro','renfe')}
    meta = ThreadPoolExecutor(4,thread_name_prefix='metadata')
    admin_pool = ThreadPoolExecutor(2,thread_name_prefix='admin')
    public_limit, admin_limit = Limiter(30,2), Limiter(24,2)
    admin_slots = asyncio.Semaphore(2)
    # Bound unauthenticated signature attempts independently of the public
    # per-IP bucket. Verified force refreshes still share global/operator caps.
    signature_limit = Limiter(48,8)
    signature_slots = asyncio.Semaphore(6)
    signature_pool = ThreadPoolExecutor(4,thread_name_prefix='refresh-auth')
    active = 0
    from guide_pages import GuideStore, ALL_PATHS, PREFIX
    from incident_guides import IncidentGuides, PATHS as INCIDENT_PATHS
    from renfe_timetable import ScheduledBoards, ALL_PATHS as TIMETABLE_PATHS
    from bus_interval_pages import IntervalStore, is_interval_path
    guides=GuideStore()
    incident_guides=IncidentGuides(http)
    timetables=ScheduledBoards()
    intervals=IntervalStore()
    public_guides=ALL_PATHS | INCIDENT_PATHS.keys() | TIMETABLE_PATHS
    def is_public_guide(path):return path in public_guides or is_interval_path(path)
    guide_limit=Limiter(60,4)
    guide_slots=asyncio.Semaphore(4)

    async def guide(request):
        if not is_public_guide(request.path):raise web.HTTPNotFound()
        if not guide_limit.allow(client_ip(request),time.monotonic()) or guide_slots.locked():
            return response(429,{'error':'Too many guide requests'},**{'Retry-After':'2'})
        async with guide_slots:
            if is_interval_path(request.path):
                status,content_type,data=await asyncio.to_thread(intervals.response,request.path)
                headers={'Cache-Control':'public, max-age=300' if status==200 else 'no-store',
                         'X-Content-Type-Options':'nosniff'}
                if status==503:headers['Retry-After']='60'
                return web.Response(status=status,body=data,content_type=content_type,charset='utf-8',headers=headers)
            if request.path in TIMETABLE_PATHS:
                dates=request.query.getall('date',[])
                if len(dates)>1:raise web.HTTPBadRequest()
                status,data=await asyncio.to_thread(timetables.get,request.path,dates[0] if dates else None)
                headers={'Cache-Control':'public, max-age=60' if status==200 else 'no-store',
                         'X-Content-Type-Options':'nosniff'}
                if status==503:headers['Retry-After']='60'
                return web.Response(status=status,body=data,content_type='text/html',charset='utf-8',headers=headers)
            dynamic=request.path in INCIDENT_PATHS
            data=await asyncio.to_thread((incident_guides if dynamic else guides).get,request.path)
        if data is None:raise web.HTTPGone()
        return web.Response(body=data,content_type='text/html',charset='utf-8',headers={'Cache-Control':('public, max-age=15' if dynamic else 'public, max-age=300'),'X-Content-Type-Options':'nosniff'})

    @web.middleware
    async def measure(request, handler):
        if not request.path.startswith('/api/') or request.path=='/api/admin' or is_public_guide(request.path):
            return await handler(request)
        start = time.monotonic()
        monitor.begin()
        status = 500
        try:
            result = await handler(request)
            status = result.status
            return result
        except web.HTTPException as exc:
            status = exc.status
            raise
        finally:
            monitor.request(status, time.monotonic()-start, request.get(BOARD), request.get(STALE))

    @web.middleware
    async def protect(request, handler):
        nonlocal active
        signed=request.headers.getall(REFRESH_AUTH_HEADER,[])
        if signed:
            if (request.method!='GET' or request.path not in ARRIVAL_PATHS
                    or len(signed)!=1 or not 0<len(signed[0])<=1024):
                return response(403,{'error':'Forbidden','code':'REFRESH_OVERRIDE_FORBIDDEN'})
            if not signature_limit.allow(client_ip(request),time.monotonic()):
                return response(429,{'error':'Too many verification requests'},**{'Retry-After':'2'})
            if active>=384 or signature_slots.locked():
                return response(503,{'error':'Server busy'},**{'Retry-After':'2'})
            active+=1
            try:
                control=getattr(http,'control',None)
                if not control:
                    return response(403,{'error':'Forbidden','code':'REFRESH_OVERRIDE_FORBIDDEN'})
                # A disconnected requester must not release a verification
                # slot while its executor work is still running.
                await signature_slots.acquire()
                try:
                    verification=asyncio.get_running_loop().run_in_executor(
                        signature_pool,control.device.authorize_refresh,signed[0],request.path_qs)
                except BaseException:
                    signature_slots.release()
                    raise
                verification.add_done_callback(lambda _:signature_slots.release())
                valid=await asyncio.shield(verification)
                if not valid:
                    return response(403,{'error':'Forbidden','code':'REFRESH_OVERRIDE_FORBIDDEN'})
                request[FORCE_REFRESH]=True
                return await handler(request)
            finally:
                active-=1
        if (request.path.startswith('/api/') or request.path=='/api') and not is_public_guide(request.path):
            admin = request.path=='/api/admin'
            if not (admin_limit if admin else public_limit).allow(client_ip(request),time.monotonic()):
                return response(429,{'error':'Too many requests'},**{'Retry-After':'2'})
            if not admin and active >= 384:
                return response(503,{'error':'Server busy'},**{'Retry-After':'2'})
            active += int(not admin)
            try:
                return await handler(request)
            finally:
                active -= int(not admin)
        return await handler(request)

    def metadata(network, incidents):
        control = getattr(http,'control',None)
        if control:
            control.reload()
        if incidents:
            live=getattr(http,'incidents',None)
            result = control.analysis.public(network,live.get(network) if live else None) if control else {'alerts':[], 'stale':True, 'updatedAt':None}
            if control and result['alerts'] and not result.get('stale'):
                lines = control.stations('metro').get('lines',{}) if network=='metro' else {}
                return annotate(result,network,lines)
            return result
        if control:
            return control.stations(network)
        service = http.renfe_service if network=='renfe' else http.arrival_service
        return {'stations':list(service.stations.values())}

    async def api(request):
        path = request.path
        is_incidents = path=='/api/incidents'
        network = 'renfe' if '/renfe/' in path else 'metro'
        if is_incidents:
            networks = request.query.getall('network',[])
            if networks not in (['metro'],['renfe']):
                return response(400,{'error':'Unknown network'})
            network = networks[0]
        else:
            log_usage(http,request.method,request.path_qs,request.headers,client_ip(request))
        if is_incidents or path.endswith('/stations'):
            data = await asyncio.get_running_loop().run_in_executor(meta,metadata,network,is_incidents)
            return response(200,data)
        service = http.renfe_service if network=='renfe' else http.arrival_service
        ids = request.query.getall('station',[])
        pattern = r'[0-9]{5}' if network=='renfe' else r'[0-9]{1,8}'
        if len(ids)!=1 or not re.fullmatch(pattern,ids[0]):
            error = 'Supply one valid Renfe station ID' if network=='renfe' else 'Supply one valid station ID'
            return response(400,{'error':error})
        if ids[0] not in service.stations:
            return response(400,{'error':'Unknown station ID'})
        try:
            request[BOARD] = network
            data = await boards[network].get(service,ids[0],force=request.get(FORCE_REFRESH,False))
            request[STALE] = bool(data.get('stale'))
            # Report only the remaining lifetime of this exact cached result.
            # A stale fallback or a replaced/evicted entry is immediately retryable.
            with service.lock:
                cached = service.cache.get(ids[0])
                remaining = (max(0, math.ceil((cached[0]+service.cache_lifetime()-time.monotonic())*1000))
                             if cached and cached[1] is data and not data.get('stale') else 0)
            return response(200,data,**{'X-Anden-Refresh-After-Ms':str(remaining)})
        except Busy:
            return response(503,{'error':'Server busy; please retry shortly'},**{'Retry-After':'2'})
        except UpstreamError as exc:
            if network=='renfe':
                return response(502,{'error':'Renfe is temporarily unavailable.','code':'RENFE_UPSTREAM_UNAVAILABLE'})
            return response(502,{'error':str(exc)})

    async def admin(request):
        # The existing authorization and allowed actions remain the single authority.
        control = getattr(http,'control',None)
        forbidden = response(403,{'error':'Forbidden'})
        if (not control or request.headers.get('Origin')!=control.origin
                or request.headers.get('Content-Type')!='application/json'
                or request.headers.get('Transfer-Encoding') or not 0<(request.content_length or 0)<=2048):
            return forbidden
        if admin_slots.locked():
            return response(503,{'error':'Server busy'},**{'Retry-After':'2'})
        async with admin_slots:
            try:
                body = await asyncio.wait_for(request.read(),5)
            except (TimeoutError,ConnectionError,web.HTTPRequestEntityTooLarge):
                return forbidden
            adapter = SimpleNamespace(server=http,path=request.path_qs,headers=request.headers,
                                      connection=SimpleNamespace(settimeout=lambda _:None),
                                      rfile=io.BytesIO(body),json_response=response)
            return await asyncio.get_running_loop().run_in_executor(admin_pool,admin_request,adapter)

    async def unknown(request):
        return response(404,{'error':'Unknown endpoint'})

    async def static(request):
        # Local development fallback. Public files are served directly by Caddy.
        public = (ROOT/'public').resolve()
        decoded = request.path
        if '\\' in decoded or '\x00' in decoded or '..' in Path(decoded).parts:
            raise web.HTTPForbidden()
        if decoded=='/metro':
            raise web.HTTPPermanentRedirect(request.rel_url.with_path('/metro/',keep_query=True))
        if decoded=='/metro/':decoded='/index.html'
        target = (public/decoded.lstrip('/')).resolve()
        if not target.is_relative_to(public):
            raise web.HTTPForbidden()
        if target.is_dir():
            if not decoded.endswith('/'):
                raise web.HTTPPermanentRedirect(request.rel_url.with_path(decoded+'/',keep_query=True))
            target = target/'index.html'
        if not target.is_file():
            raise web.HTTPNotFound()
        headers = {'X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
                   'Content-Security-Policy':"frame-ancestors 'none'; base-uri 'none'; object-src 'none'"}
        if decoded.startswith('/admin/'):
            headers.update({'Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'"})
        if target.suffix=='.mjs':
            headers['Content-Type']='text/javascript; charset=utf-8'
        return web.FileResponse(target,headers=headers)

    async def lifecycle(_):
        writer = None
        if http.usage_log is not None:
            writer = http.usage_log = UsageWriter(http.usage_log)
        yield
        for board in boards.values():
            pending = list(board.jobs.values())
            if pending:
                await asyncio.gather(*pending,return_exceptions=True)
            board.pool.shutdown()
        meta.shutdown()
        admin_pool.shutdown()
        signature_pool.shutdown()
        if writer:
            await asyncio.to_thread(writer.close)
            if writer.dropped:
                logging.warning('Usage events dropped: %s',writer.dropped)

    app = web.Application(middlewares=[measure,protect],client_max_size=2048)
    app.cleanup_ctx.append(lifecycle)
    app.router.add_get(PREFIX+'{tail:.*}',guide)
    for path in ('/api/incidents','/api/stations','/api/renfe/stations','/api/arrivals','/api/renfe/arrivals'):
        app.router.add_get(path,api)
    app.router.add_post('/api/admin',admin)
    from bus_service import install_buses
    control=getattr(http,'control',None)
    install_buses(app,getattr(control,'emt',None),getattr(control,'bus_status',None),monitor,BOARD,getattr(control,'map_settings',None),force_refresh_key=FORCE_REFRESH,cache_settings=getattr(control,'arrival_cache',None))  # On demand only.
    install_push(app,http)  # Optional. No worker or private storage until configured.
    app.router.add_route('*','/api',unknown)
    app.router.add_route('*','/api/{tail:.*}',unknown)
    app.router.add_get('/{path:.*}',static)
    return app
