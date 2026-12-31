import asyncio, time, unittest, tempfile, sqlite3, threading
from pathlib import Path
from datetime import datetime, timezone
from aiohttp.test_utils import TestClient, TestServer
from async_api import create_app, Limiter
from server import UpstreamError, services
from usage_log import UsageLog, UsageWriter

class API(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.http=services()
        self.service=self.http.arrival_service
        self.client=TestClient(TestServer(create_app(self.http)))
        await self.client.start_server()
        self.url='/api/arrivals?station=410'
    async def asyncTearDown(self):
        await self.client.close()

    async def test_station_alert_from_live_source_before_any_model_analysis(self):
        from unittest.mock import patch,Mock
        from operations import Control
        from incidents import timestamp
        from test_analysis import ROW
        with tempfile.TemporaryDirectory() as state:
            self.http.control=Control(self.http,state,'http://127.0.0.1')
            self.http.incidents=Mock()
            self.http.incidents.get.return_value=dict(updatedAt=timestamp(time.time()).isoformat(),stale=False,
                alerts=[dict(ROW,kind='transferOnly',lines=['1','2','3'],stations=[],affected=['627'])])
            with patch('incident_analysis.analyze') as analyze:
                resp=await self.client.get('/api/incidents?network=metro')
                self.assertEqual(resp.status,200)
                data=await resp.json();self.assertEqual(data['alerts'][0]['affected'],['627']);self.assertEqual(data['alerts'][0]['kind'],'transferOnly')
                self.assertFalse(data['alerts'][0]['stations']);analyze.assert_not_called()
                self.http.incidents.refresh.assert_not_called()
                self.assertEqual(self.http.control.analysis.snapshot('metro')['alerts'],[])

    async def test_station_switch_restarts_at_en(self):
        from unittest.mock import patch, Mock
        with patch('server.official_get',return_value=Mock()) as get, patch('server.parse_arrivals',side_effect=[UpstreamError('empty'),{'source':'es'}, {'source':'en'}]):
            for station,expected in [('410','es'),('627','en'),('410','es')]:
                resp=await self.client.get('/api/arrivals?station='+station)
                self.assertEqual((await resp.json())['source'],expected)
            self.assertEqual([x.args[0] for x in get.call_args_list],[
                '/en/metro_next_trains/modal/410','/es/metro_next_trains/modal/410','/en/metro_next_trains/modal/627'])

    async def test_sources(self):
        from unittest.mock import patch, Mock
        import requests
        self.service.stations['410']['appId']='351'
        denied=requests.Response();denied.status_code=429
        with patch('app_provider.fetch_app_arrivals',side_effect=requests.ConnectionError('private')), \
             patch('server.official_get',side_effect=[requests.HTTPError(response=denied),Mock()]), \
             patch('server.parse_arrivals',return_value={'arrivals':[]}):
            for _ in range(2):
                self.assertEqual((await self.client.get(self.url)).status,200)
        stats=self.http.monitor.snapshot()['windows']['15']['metro']
        self.assertEqual((stats['failed'],stats['hits']),(0,1))
        sources=stats['sources']
        self.assertEqual(sources['xml']['attempts'],0)
        self.assertEqual(sources['crtm']['attempts'],0)
        self.assertEqual(sources['en']['errors'],{'HTTP 429':1})
        self.assertEqual(sources['es']['success'],1)
        self.assertNotIn('private',str(stats))
        self.service.cache.clear()
        with patch('server.official_get',side_effect=requests.ConnectionError('private')), \
             patch('app_provider.fetch_app_arrivals',return_value={'arrivals':[]}):
            await self.client.get(self.url)
        sources=self.http.monitor.snapshot()['windows']['15']['metro']['sources']
        self.assertEqual(sources['xml']['success'],1)
        self.assertEqual(sources['en']['attempts'],2)
        self.assertEqual(sources['crtm']['attempts'],0)
        self.assertEqual(sources['ok']['attempts'],0)
        self.assertEqual(sources['es']['errors'],{'connection':1})

    async def test_renfe_sources(self):
        from unittest.mock import patch
        from renfe_provider import RenfeUpstreamError
        url='/api/renfe/arrivals?station=18000'
        self.enterContext(patch('rail_backup.warm'))
        with patch('renfe_provider.official_json',side_effect=RenfeUpstreamError('private')), \
             patch('rail_backup.fetch',return_value={'backup':True,'arrivals':[]}) as reserve, \
             patch('requests.get') as other_request:
            for _ in range(2):
                result=await self.client.get(url)
                self.assertEqual(result.status,200)
                self.assertEqual((await result.json())['backupReason'],'unavailable')
            reserve.assert_called_once()
            other_request.assert_not_called()
        stats=self.http.monitor.snapshot()['windows']['15']['renfe']
        self.assertEqual(stats['sources']['renfe_board']['errors'],{'unavailable':1})
        self.assertEqual(stats['sources']['renfe_gtfs']['success'],1)
        self.assertEqual((stats['calls'],stats['hits'],stats['failed']),(1,1,0))
        self.http.renfe_service.cache.clear()
        fresh={'arrivals':[], 'generatedAt':datetime.now(timezone.utc).isoformat()}
        with patch('renfe_provider._renfe_board',return_value=(fresh,False)), \
             patch('rail_backup.fetch') as reserve:
            self.assertNotIn('backup',await (await self.client.get(url)).json())
            reserve.assert_not_called()

    async def test_refresh_header_tracks_remaining_cache_lifetime(self):
        for service,url,station in [(self.service,self.url,'410'),
                                   (self.http.renfe_service,'/api/renfe/arrivals?station=18000','18000')]:
            calls=[]
            def fetch(s):
                calls.append(s['id'])
                return {'fetchedAt':'provider time is not cache time','arrivals':[]}
            service.fetcher=fetch
            first=await self.client.get(url)
            self.assertEqual(first.status,200)
            self.assertGreater(int(first.headers['X-Anden-Refresh-After-Ms']),9000)
            self.assertLessEqual(int(first.headers['X-Anden-Refresh-After-Ms']),10000)
            data=service.cache[station][1]
            service.cache[station]=(time.monotonic()-6,data)
            hit=await self.client.get(url)
            self.assertGreater(int(hit.headers['X-Anden-Refresh-After-Ms']),3500)
            self.assertLessEqual(int(hit.headers['X-Anden-Refresh-After-Ms']),4000)
            self.assertEqual(await hit.json(),data)
            self.assertEqual(len(calls),1)
            service.cache[station]=(time.monotonic()-11,data)
            new=await self.client.get(url)
            self.assertGreater(int(new.headers['X-Anden-Refresh-After-Ms']),9000)
            self.assertEqual(len(calls),2)

    async def test_merge_and_stale(self):
        calls=[]
        def fetch(station):
            calls.append(1)
            time.sleep(.04)
            if len(calls)>1: raise UpstreamError('offline')
            return {'fetchedAt':'original','arrivals':[]}
        self.service.fetcher=fetch
        results=await asyncio.gather(*(self.client.get(self.url) for _ in range(20)))
        self.assertTrue(all(r.status==200 for r in results))
        self.assertEqual(len(calls),1)
        for age,expected in [(15,200),(125,502)]:
            self.service.cache['410']=(time.monotonic()-age,{'fetchedAt':'original','arrivals':[]})
            r=await self.client.get(self.url)
            self.assertEqual(r.status,expected)
            if expected==200:
                data=await r.json();self.assertTrue(data['stale']);self.assertEqual(data['fetchedAt'],'original');self.assertEqual(r.headers['X-Anden-Refresh-After-Ms'],'0')
        self.assertEqual(len(calls),2)  # next caller shares the failure cooldown
        w=self.http.monitor.snapshot()['windows']['15']
        self.assertEqual(w['metro']['joined']+w['metro']['hits'],19)
        self.assertEqual((w['errors'],w['metro']['stale'],w['metro']['failed']),(1,1,1))

    async def test_limits(self):
        for _ in range(30):
            r=await self.client.get('/api/arrivals?station=x');self.assertEqual(r.status,400)
        r=await self.client.get(self.url);self.assertEqual(r.status,429);self.assertIn('Retry-After',r.headers)
        self.assertEqual((await self.client.post('/api/admin',json={})).status,403)
        self.assertEqual((await self.client.get('/api/admin')).status,404)

    async def test_overload_does_not_block_catalogue(self):
        gate=threading.Event()
        self.service.fetcher=lambda s: (gate.wait(4), {'arrivals':[]})[1]
        ids=list(self.service.stations)[:20]
        tasks=[asyncio.create_task(self.client.get('/api/arrivals',params={'station':k})) for k in ids]
        try:
            r=await asyncio.wait_for(self.client.get('/api/stations'),1.5)
            self.assertEqual(r.status,200)
            done,_=await asyncio.wait(tasks,timeout=2.5,return_when=asyncio.FIRST_COMPLETED)
            self.assertTrue(done)
            failure=next(iter(done)).result()
            self.assertEqual(failure.status,503)
            self.assertEqual(failure.headers['Retry-After'],'2')
        finally:
            gate.set()
            await asyncio.gather(*tasks)

    async def test_signed_admin(self):
        import test_control
        from operations import Control
        user=test_control.ControlTest()
        user.setUp();self.addCleanup(user.doCleanups)
        origin=str(self.client.make_url('/')).rstrip('/')
        self.http.control=Control(self.http,user.path,origin)
        async def submit(action,token=''):
            return await self.client.post('/api/admin',headers={'Origin':origin},json=user.signed(action,token))
        self.assertEqual((await submit('status')).status,403)
        self.assertEqual((await submit('enroll',user.token)).status,200)
        r=await submit('status');self.assertEqual(r.status,200)
        self.assertFalse((await r.json())['ai']['configured'])
        # Control may replace the service when it loads a published catalogue.
        self.http.arrival_service.fetcher=lambda s: {'arrivals':[]}
        await self.client.get(self.url);await self.client.get(self.url)
        r=await submit('monitor');self.assertEqual(r.status,200)
        window=(await r.json())['windows']['15']
        self.assertEqual(window['total'],2)
        self.assertEqual(window['metro']['hits'],1)
        self.assertEqual(window['metro']['calls'],1)
        self.assertEqual((await self.client.get('/api/monitor')).status,404)

    async def test_nonblocking(self):
        gate=threading.Event()
        self.service.fetcher=lambda s: (gate.wait(2), {'arrivals':[]})[1]
        job=asyncio.create_task(self.client.get(self.url));await asyncio.sleep(.02)
        try:
            r=await asyncio.wait_for(self.client.get('/api/stations'),1)
            self.assertEqual(r.status,200);self.assertFalse(job.done())
        finally:gate.set();await job

class Stats(unittest.TestCase):
    def test_batch(self):
        with tempfile.TemporaryDirectory() as tmp:
            db=UsageLog(Path(tmp)/'stats.db');writer=UsageWriter(db)
            for i in range(250):writer.record('ip','browser',metadata={'station_id':str(i)})
            writer.close()
            c=sqlite3.connect(db.path)
            self.assertEqual(c.execute('select request_count,station_id from sessions').fetchall(),[(250,'249')]);c.close()
    def test_bucket(self):
        b=Limiter(2,1);self.assertTrue(b.allow('a',1));self.assertTrue(b.allow('a',1))
        self.assertFalse(b.allow('a',1));self.assertTrue(b.allow('a',2));self.assertTrue(b.allow('b',2))
