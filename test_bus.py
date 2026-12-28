import copy
from datetime import timedelta
import gzip
import json
from pathlib import Path
import unittest
import tempfile
from map_settings import MapSettings,MODERN,LEGACY
from unittest.mock import patch, AsyncMock, Mock

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

import bus_service as bus
from bus_catalogue import CatalogueStore, atomic_write

FIXTURE=json.loads((Path(__file__).parent/'tests/fixtures/bus-operator.json').read_text())
class BusOperatorTests(unittest.TestCase):
    def test_recorded_operator_payloads(self):
        for stop,payload in FIXTURE.items():
            raw=payload['stopTimes'];now=bus.stamp(raw['actualDate'])
            got=bus.normalize(payload,stop,now)
            self.assertEqual(got['stop'],stop);self.assertEqual(len(got['arrivals']),2)
            self.assertEqual(got['arrivals'][0]['destination'],raw['times']['Time'][0]['destinationStop']['name'])
            self.assertFalse(got['arrivals'][0]['vehicle'])
            with self.assertRaises(ValueError):bus.normalize(payload,'6_2522',now)
            with self.assertRaises(ValueError):bus.normalize(payload,stop,now+timedelta(minutes=3))
    def test_singleton_empty_and_other_network(self):
        p=copy.deepcopy(FIXTURE['8_06669']);raw=p['stopTimes'];t=raw['times']['Time'][0]
        raw['times']['Time']=t;t['codVehicle']='AB';now=bus.stamp(raw['actualDate'])
        self.assertTrue(bus.normalize(p,'8_06669',now)['arrivals'][0]['vehicle'])
        t['line']['codMode']='6';self.assertEqual(bus.normalize(p,'8_06669',now)['arrivals'],[])
        raw['times']={};self.assertEqual(bus.normalize(p,'8_06669',now)['arrivals'],[])
        raw['times']=None
        with self.assertRaises(ValueError):bus.normalize(p,'8_06669',now)

class BusHTTPTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        d=tempfile.TemporaryDirectory();self.addCleanup(d.cleanup);self.store=CatalogueStore(d.name);self.status=bus.BusStatus(self.store);self.map_settings=MapSettings(d.name);self.ok=Mock(board=AsyncMock(return_value=None));app=web.Application();bus.install_buses(app,bus_status=self.status,map_settings=self.map_settings,ok_provider=self.ok);self.client=TestClient(TestServer(app));await self.client.start_server()
    async def asyncTearDown(self):await self.client.close()
    async def test_complete_compressed_snapshot(self):
        res=await self.client.get('/api/bus/stops');self.assertEqual(res.status,200)
        data=await res.json();rows=data['stops']
        self.assertGreater(len(rows),12000);self.assertEqual(len(rows),len({x[0] for x in rows}))
        self.assertEqual([x[1] for x in rows if x[0]=='6_510'],['78'])
        self.assertTrue(any(x[0]=='8_06669' and x[1]=='06669' and x[6] for x in rows))
    async def test_board_identity_cached_and_validated(self):
        stop='6_78';p=FIXTURE[stop];normalized=bus.normalize(p,stop,bus.stamp(p['stopTimes']['actualDate']))
        with patch.object(bus,'fetch_board',AsyncMock(return_value=normalized)) as fetch:
            for _ in range(2):
                res=await self.client.get('/api/bus/arrivals',params={'stop':stop})
                self.assertEqual(await res.json(),normalized)
            self.assertEqual(fetch.await_count,1)
            for path,status in [('?stop=x',400),('?stop=8_9999999',404),('?stop=6_78&stop=8_06669',400)]:
                self.assertEqual((await self.client.get('/api/bus/arrivals'+path)).status,status)
            self.assertEqual(fetch.await_count,1)

    async def test_refresh_header_does_not_restart_cache_on_hit(self):
        import time
        stop='6_78';board={'stop':stop,'asOf':'2026-12-25T10:00:00Z','arrivals':[]}
        clock=Mock(wraps=time)
        clock.monotonic.return_value=100
        with patch.object(bus,'time',clock),patch.object(bus,'fetch_board',AsyncMock(return_value=board)) as fetch:
            first=await self.client.get('/api/bus/arrivals?stop='+stop)
            self.assertEqual(first.headers['X-Anden-Refresh-After-Ms'],'10000')
            clock.monotonic.return_value=106
            second=await self.client.get('/api/bus/arrivals?stop='+stop)
            self.assertEqual(second.headers['X-Anden-Refresh-After-Ms'],'4000')
            self.assertEqual(await second.json(),board)
            self.assertEqual(fetch.await_count,1)
            clock.monotonic.return_value=110
            third=await self.client.get('/api/bus/arrivals?stop='+stop)
            self.assertEqual(third.headers['X-Anden-Refresh-After-Ms'],'10000')
            self.assertEqual(fetch.await_count,2)

    async def test_failure_is_not_scheduled_data(self):
        with patch.object(bus,'fetch_board',AsyncMock(side_effect=ValueError('bad source'))):
            res=await self.client.get('/api/bus/arrivals?stop=8_06669')
            self.assertEqual(res.status,502);self.assertNotIn('arrivals',await res.json());self.assertEqual(res.headers['X-Anden-Refresh-After-Ms'],'0')

    async def test_admin_status_is_observed_not_guessed(self):
        before=self.status.snapshot()
        self.assertEqual(before['bus_emt']['state'],'unknown')
        self.assertGreater(before['bus_emt']['stops'],4000)
        self.assertGreater(before['bus_regional']['stops'],8000)
        p=FIXTURE['6_78'];board=bus.normalize(p,'6_78',bus.stamp(p['stopTimes']['actualDate']))
        with patch.object(bus,'fetch_board',AsyncMock(return_value=board)) as fetch:
            for _ in range(2):
                self.assertEqual((await self.client.get('/api/bus/arrivals?stop=6_78')).status,200)
            self.assertEqual(fetch.await_count,1)
        result=self.status.snapshot()
        self.assertEqual(result['bus_emt']['state'],'ok')
        self.assertEqual(result['bus_emt']['source'],'crtm')
        self.assertEqual(result['bus_regional']['state'],'unknown')
        with patch.object(bus,'fetch_board',AsyncMock(side_effect=ValueError('bad source'))):
            self.assertEqual((await self.client.get('/api/bus/arrivals?stop=8_06669')).status,502)
        result=self.status.snapshot()
        self.assertEqual(result['bus_regional']['state'],'error')
        self.assertIsNone(result['bus_regional']['source'])
        self.assertNotIn('bad source',str(result))
        import time
        self.assertEqual(self.status.snapshot(time.time()+301)['bus_emt']['state'],'old')


    async def test_public_map_version_updates_without_touching_transport_data(self):
        for version in (MODERN,LEGACY,MODERN):
            self.map_settings.configure(version)
            with patch.object(bus,'fetch_board',AsyncMock()) as fetch:
                r=await self.client.get('/api/bus/map-config')
                self.assertEqual(await r.json(),{'version':version})
                self.assertEqual(r.headers['Cache-Control'],'no-store')
                fetch.assert_not_called()
        self.assertEqual(MapSettings(self.map_settings.path.parent).current(),MODERN)


    async def test_oktransit_preferred_for_blue_and_never_used_for_green(self):
        from oktransit_bus import normalize,instant
        fixture=json.loads((Path(__file__).parent/'tests/fixtures/bus-oktransit.json').read_text())
        d=fixture['6_5703'];board=normalize(d,'6_5703',instant(d['currentTime']))
        self.ok.board.return_value=board
        with patch.object(bus,'fetch_board',AsyncMock()) as fetch:
            for _ in range(2):
                response=await self.client.get('/api/bus/arrivals?stop=6_5703')
                self.assertEqual(await response.json(),board)
            self.ok.board.assert_awaited_once()
            args=self.ok.board.await_args.args
            self.assertEqual(args[1],'6_5703')
            self.assertIn('86',args[2])
            fetch.assert_not_called()
        self.assertEqual(self.status.snapshot()['bus_emt']['source'],'ok')
        green=FIXTURE['8_06669']
        with patch.object(bus,'fetch_board',AsyncMock(return_value=bus.normalize(green,'8_06669',bus.stamp(green['stopTimes']['actualDate'])))) as fetch:
            r=await self.client.get('/api/bus/arrivals?stop=8_06669')
            self.assertEqual(r.status,200);fetch.assert_awaited_once()
        self.assertEqual(self.ok.board.await_count,1)


    async def test_only_non_realtime_oktransit_uses_crtm(self):
        from oktransit_bus import normalize,instant
        fixture=json.loads((Path(__file__).parent/'tests/fixtures/bus-oktransit.json').read_text())
        d=fixture['6_78'];raw=copy.deepcopy(d)
        raw['arrivals']=[dict(x,isRealTime=False,isDepartureExpectedTimeEarliest=True) for x in raw['arrivals']]
        with self.assertRaises(ValueError):normalize(raw,'6_78',instant(raw['currentTime']))
        # Provider converts absence of a precise live forecast to None.
        self.ok.board.return_value=None
        p=FIXTURE['6_78'];fallback=bus.normalize(p,'6_78',bus.stamp(p['stopTimes']['actualDate']))
        with patch.object(bus,'fetch_board',AsyncMock(return_value=fallback)) as fetch:
            r=await self.client.get('/api/bus/arrivals?stop=6_78')
            self.assertEqual((await r.json())['source'],'crtm')
            fetch.assert_awaited_once()

    async def test_catalogue_etag_hot_reload_and_codes(self):
        res=await self.client.get('/api/bus/stops');tag=res.headers['ETag']
        old=await res.json();self.assertEqual(res.headers['Cache-Control'],'public, no-cache')
        self.assertEqual((await self.client.get('/api/bus/stops',headers={'If-None-Match':tag})).status,304)
        self.assertEqual((await self.client.get('/api/bus/arrivals?stop=6_9999998')).status,404)
        changed=copy.deepcopy(old)
        row=next(x for x in changed['stops'] if x[0]=='6_510')
        row[1]='9999998'
        self.assertFalse(any(x[0].startswith('6_') and x[1]=='78' for x in changed['stops']))
        atomic_write(self.store.path,gzip.compress(json.dumps(changed).encode(),mtime=0))
        res=await self.client.get('/api/bus/stops',headers={'If-None-Match':tag})
        self.assertEqual(res.status,200);self.assertNotEqual(res.headers['ETag'],tag)
        self.assertEqual((await res.json())['stops'],changed['stops'])
        board={'stop':'6_9999998','asOf':'2026-12-25T10:00:00Z','arrivals':[],'source':'crtm'}
        with patch.object(bus,'fetch_board',AsyncMock(return_value=board)) as fetch:
            self.assertEqual((await self.client.get('/api/bus/arrivals?stop=6_78')).status,404)
            self.assertEqual((await self.client.get('/api/bus/arrivals?stop=6_9999998')).status,200)
            fetch.assert_awaited_once()
        self.assertTrue(self.store.status()['cached'])
