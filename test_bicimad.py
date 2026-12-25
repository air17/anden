import asyncio
import copy
import json
from pathlib import Path
import unittest
from unittest.mock import patch, AsyncMock
from aiohttp import web
from aiohttp.test_utils import TestClient,TestServer
import bicimad as bikes

FIX=json.loads((Path(__file__).parent/'tests/fixtures/bicimad-gbfs.json').read_text())
class GBFS(unittest.TestCase):
    def test_real_trimmed_operator_rows(self):
        info=bikes.normalize('stations',FIX['stations'])
        self.assertEqual([(r['code'],r['name'],r['virtual']) for r in info['stations']],
                         [('392','Metro Almendrales',False),('8012','Parking Recoletos - Estación Virtual',True)])
        status=bikes.normalize('availability',FIX['availability'])
        raw=FIX['availability']['data']['stations'][0];self.assertEqual(status['stations'][0]['id'],str(raw['station_id']))
        self.assertEqual(status['stations'][0]['bikes'],raw['num_bikes_available'])
        self.assertEqual(status['stations'][0]['docks'],raw['num_docks_available'])
        self.assertIsNone(status['stations'][1]['at'])  # source reported 0, not "updated now"
        self.assertTrue(status['stations'][1]['returns'])
    def test_invalid_counts_flags_and_times_are_unknown_not_zero(self):
        bad=copy.deepcopy(FIX['availability']);r=bad['data']['stations'][0]
        r.update(num_bikes_available=-1,num_docks_available=None,is_renting='false',last_reported='not-a-time')
        parsed=bikes.normalize('availability',bad)['stations'][0]
        for k in ('bikes','docks','rent','at'):self.assertIsNone(parsed[k])
        for obj in ({},dict(last_updated=1,data={'stations':[]}),dict(last_updated=1,data={'stations':[{}]*4001})):
            with self.assertRaises((ValueError,KeyError)):bikes.normalize('stations',obj)

class BikeHTTP(unittest.IsolatedAsyncioTestCase):
    async def test_lazy_join_and_bounded_endpoints(self):
        app=web.Application();bikes.install_bikes(app)
        async with TestClient(TestServer(app)) as c:
            async def fetch(session,kind):
                await asyncio.sleep(.02);return bikes.normalize(kind,FIX[kind])
            with patch.object(bikes,'fetch_feed',AsyncMock(side_effect=fetch)) as fn:
                self.assertEqual((await c.get('/api/bus/bikes/bad')).status,404);fn.assert_not_awaited()
                results=await asyncio.gather(*(c.get('/api/bus/bikes/stations') for _ in range(6)))
                for r in results:self.assertEqual((await r.json())['stations'][0]['id'],'2008')
                self.assertEqual(fn.await_count,1)
                for _ in range(2):self.assertEqual((await c.get('/api/bus/bikes/availability')).status,200)
                self.assertEqual(fn.await_count,2)
    async def test_failure_does_not_invent_availability(self):
        app=web.Application();bikes.install_bikes(app)
        async with TestClient(TestServer(app)) as c:
            with patch.object(bikes,'fetch_feed',AsyncMock(side_effect=ValueError())) as fn:
                for _ in range(2):
                    r=await c.get('/api/bus/bikes/availability');self.assertEqual(r.status,502)
                    self.assertNotIn('stations',await r.json())
                self.assertEqual(fn.await_count,1)
