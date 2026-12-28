"""Contract examples from EMT's public API docs, with controlled timestamps and fake credentials."""
import asyncio
import copy
from datetime import datetime, timezone, timedelta
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch, AsyncMock, Mock
from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

import emt_provider as emt
import bus_service as bus
from test_bus import FIXTURE


RAW=json.dumps({'clientId':'application-test','passKey':'private-test'})
NOW=datetime.now(timezone.utc)
EXAMPLE={'code':'00','datetime':NOW.isoformat(),'data':[{'Arrive':[{'line':'45','stop':'62','bus':6746,
         'destination':'REINA VICTORIA','estimateArrive':71,'DistanceBus':363,
         'geometry':{'type':'Point','coordinates':[-3.6928,40.4132]},'positionTypeBus':'0'}]}]}


class EmtParsing(unittest.TestCase):
    def test_arrival(self):
        got=emt.normalize(EXAMPLE,'6_62',NOW)
        self.assertEqual(got['arrivals'],[dict(line='45',destination='REINA VICTORIA',at=(NOW+timedelta(seconds=71)).isoformat())])
        self.assertEqual(got['source'],'emt')
        for q in ['6_63','6_510']:
            with self.assertRaises(emt.Unavailable):emt.normalize(EXAMPLE,q,NOW)
        with self.assertRaises(emt.Unavailable):emt.normalize(EXAMPLE,'6_62',NOW+timedelta(minutes=4))

    def test_sentinel_and_empty(self):
        obj=copy.deepcopy(EXAMPLE); obj['data'][0]['Arrive'][0]['estimateArrive']=999999
        got=emt.normalize(obj,'6_62',NOW);self.assertEqual(got['arrivals'],[]);self.assertTrue(got['outsideHorizon'])
        obj['data'][0]['Arrive']=[]
        self.assertFalse(emt.normalize(obj,'6_62',NOW)['outsideHorizon'])


class EmtFlow(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        tmp=tempfile.TemporaryDirectory();self.addCleanup(tmp.cleanup)
        self.settings=emt.Settings(Path(tmp.name));self.logins=0;self.boards=0;self.fail=0;self.bad_login=False;self.login_code="00";self.login_entry=None;self.board_code="00"
        async def login(r):
            self.logins+=1
            self.assertEqual((r.headers['X-ClientId'],r.headers['passKey']),('application-test','private-test'))
            if self.bad_login:return web.json_response({'code':'99','description':'DO NOT EXPOSE private-test'})
            entry=self.login_entry if self.login_entry is not None else {'accessToken':'private-token','tokenSecExpiration':800,'apiCounter':{'current':2,'dailyUse':25000}}
            return web.json_response({'code':self.login_code,'description':'Token extend into control-cache Data recovered OK' if self.login_code=='01' else 'OK','data':[entry]})
        async def board(r):
            self.boards+=1
            self.assertEqual(r.headers['accessToken'],'private-token');self.assertNotIn('passKey',r.headers)
            self.assertEqual((await r.json())['Text_EstimationsRequired_YN'],'Y')
            if self.fail:
                code=self.fail
                if code==401:self.fail=0
                return web.json_response({'code':'80','description':'private-token'},status=code,headers={'Retry-After':'60'})
            obj=copy.deepcopy(EXAMPLE);obj['code']=self.board_code;obj['datetime']=datetime.now(timezone.utc).isoformat();obj['data'][0]['Arrive'][0]['stop']=r.match_info['id']
            return web.json_response(obj)
        upstream=web.Application()
        upstream.router.add_get('/mobilitylabs/user/login/',login)
        upstream.router.add_post('/transport/busemtmad/stops/{id}/arrives/all/',board)
        self.server=TestServer(upstream);await self.server.start_server()
        patcher=patch.object(emt,'BASE',str(self.server.make_url('/')).rstrip('/'));patcher.start();self.addCleanup(patcher.stop)
        self.ok=Mock(board=AsyncMock(return_value=None));app=web.Application();bus.install_buses(app,self.settings,ok_provider=self.ok)
        self.client=TestClient(TestServer(app));await self.client.start_server()
        def fake(sess,stop):
            d=FIXTURE[stop]
            return bus.normalize(d,stop,bus.stamp(d['stopTimes']['actualDate']))
        self.mock=AsyncMock(side_effect=fake);p=patch.object(bus,'fetch_board',self.mock);p.start();self.addCleanup(p.stop)

    async def asyncTearDown(self):
        await self.client.close();await self.server.close()

    async def get(self,stop='6_78'):
        r=await self.client.get('/api/bus/arrivals',params={'stop':stop})
        self.assertEqual(r.status,200)
        s=await r.text()
        for secret in ['private-test','application-test','private-token']:self.assertNotIn(secret,s)
        return json.loads(s)

    async def test_switch_cache_and_no_network_for_green(self):
        self.assertEqual((await self.get())['source'],'crtm');self.assertEqual(self.logins,0)
        self.settings.configure('saveEmt',RAW)
        a,b=await asyncio.gather(self.get(),self.get())
        self.assertEqual(a,b);self.assertEqual(a['source'],'emt');self.assertEqual(a['stop'],'6_78')
        self.assertEqual((self.logins,self.boards),(1,1))
        await self.get('8_06669');self.assertEqual(self.boards,1)
        self.settings.configure('deleteEmt','')
        self.assertEqual((await self.get())['source'],'crtm')
        self.assertFalse(self.settings.path.exists())

    async def test_expired_login_refresh_once(self):
        self.settings.configure('saveEmt',RAW);self.fail=401
        self.assertEqual((await self.get())['source'],'emt');self.assertEqual((self.logins,self.boards),(2,2))
        self.assertEqual(self.settings.public_status(),{'configured':True,'state':'ok'})

    async def test_extended_login_token_reused_and_official_emt_wins(self):
        self.login_code='01'
        self.settings.configure('saveEmt',RAW)
        self.ok.board.return_value=dict(stop='6_78',source='ok',asOf=NOW.isoformat(),arrivals=[])
        self.assertEqual((await self.get('6_78'))['source'],'emt')
        self.assertEqual((await self.get('6_62'))['source'],'emt')
        self.assertEqual((self.logins,self.boards),(1,2))
        self.assertEqual(self.settings.public_status(),{'configured':True,'state':'ok'})
        self.ok.board.assert_not_awaited()

    async def test_extended_token_accepted_after_expiry(self):
        self.login_code='01'
        self.settings.configure('saveEmt',RAW);self.fail=401
        self.assertEqual((await self.get())['source'],'emt')
        self.assertEqual((self.logins,self.boards),(2,2))
        self.assertEqual(self.settings.public_status(),{'configured':True,'state':'ok'})

    async def test_extended_login_requires_valid_header_token_and_ttl(self):
        self.login_code='01'
        for entry in [{}, {'accessToken':'','tokenSecExpiration':800},
                      {'accessToken':'private-token\n','tokenSecExpiration':800},
                      {'accessToken':'private-token','tokenSecExpiration':0},
                      {'accessToken':'private-token','tokenSecExpiration':True},
                      {'accessToken':'private-token','tokenSecExpiration':0.5}]:
            with self.subTest(entry=entry):
                self.login_entry=entry
                self.settings.configure('saveEmt',RAW)
                self.assertEqual((await self.get())['source'],'crtm')
                self.assertEqual(self.boards,0)
        self.assertEqual(self.logins,6)

    async def test_code01_not_accepted_for_arrival_boards(self):
        self.login_code='01';self.board_code='01'
        self.settings.configure('saveEmt',RAW)
        self.assertEqual((await self.get())['source'],'crtm')
        self.assertEqual((self.logins,self.boards),(1,1))
        self.assertNotEqual(self.settings.public_status()['state'],'ok')

    async def test_quota_falls_back_and_backs_off(self):
        self.settings.configure('saveEmt',RAW);self.fail=429
        self.assertEqual((await self.get())['source'],'crtm');self.assertEqual(self.settings.public_status()['state'],'quota')
        self.assertEqual(self.boards,1)
        self.mock.side_effect=lambda sess,stop:dict(stop=stop,source='crtm',asOf=NOW.isoformat(),arrivals=[])
        self.assertEqual((await self.get('6_62'))['source'],'crtm');self.assertEqual(self.boards,1)

    async def test_token_expires_and_many_stops_share_login(self):
        self.settings.configure('saveEmt',RAW)
        current=emt.Provider(self.settings);v,k=self.settings.snapshot()
        current.request=AsyncMock(return_value={'code':'00','data':[{'accessToken':'one','tokenSecExpiration':90,'apiCounter':{'dailyUse':0,'current':9}}]})
        start=emt.time.monotonic()
        first=await asyncio.gather(*(current.ensure_token(None,v,k) for _ in range(6)))
        self.assertEqual(first,['one']*6);self.assertEqual(current.request.await_count,1)
        self.assertGreater(current.expires,start+60);self.assertLessEqual(current.expires,emt.time.monotonic()+90)
        self.assertEqual(current.allowance,25000)
        current.expires=start-1
        current.request.return_value={'code':'00','data':[{'accessToken':'two','tokenSecExpiration':90,'apiCounter':{'dailyUse':100,'current':90}}]}
        self.assertEqual(await current.ensure_token(None,v,k),'two')
        self.assertEqual(current.request.await_count,2)
        self.assertEqual(current.allowance-current.used,10)

    async def test_auth_failure_and_storage(self):
        self.settings.configure('saveEmt',RAW);self.bad_login=True
        self.assertEqual((await self.get())['source'],'crtm');self.assertEqual(self.settings.public_status(),{'configured':True,'state':'auth'})
        self.assertEqual(self.boards,0)
        self.assertEqual(self.settings.path.stat().st_mode & 0o777,0o600)
        self.assertEqual(emt.Settings(self.settings.path.parent).snapshot()[1],('application-test','private-test'))
        with self.assertRaises(ValueError):self.settings.configure('saveEmt','{"clientId":"bad","passKey":"a\\nb"}')
        self.assertEqual(self.settings.snapshot()[1],('application-test','private-test'))


    async def test_official_emt_wins_and_oktransit_is_the_next_fallback(self):
        self.ok.board.return_value=dict(stop='6_78',source='ok',asOf=NOW.isoformat(),arrivals=[])
        self.assertEqual((await self.get())['source'],'ok')
        self.assertEqual(self.ok.board.await_count,1)
        self.settings.configure('saveEmt',RAW)
        self.assertEqual((await self.get())['source'],'emt')
        self.assertEqual(self.ok.board.await_count,1)
        self.fail=429
        self.ok.board.return_value=dict(stop='6_62',source='ok',asOf=NOW.isoformat(),arrivals=[])
        self.assertEqual((await self.get('6_62'))['source'],'ok')
        self.mock.assert_not_awaited()
