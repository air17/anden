import copy
from datetime import datetime, timezone, timedelta
import json
from pathlib import Path
import unittest
from unittest.mock import patch
from aiohttp import web, ClientSession
from aiohttp.test_utils import TestServer
import oktransit_bus as ok


FIXTURE=json.loads((Path(__file__).parent/'tests/fixtures/bus-oktransit.json').read_text())


class OkContracts(unittest.TestCase):
    def test_recorded_real_stop_payloads(self):
        for stop,data in FIXTURE.items():
            now=ok.instant(data['currentTime'])
            board=ok.normalize(data,stop,now)
            self.assertEqual(board['source'],'ok')
            self.assertEqual(board['stop'],stop)
            self.assertGreater(len(board['arrivals']),0)
            self.assertTrue(all(isinstance(x['vehicle'],bool) for x in board['arrivals']))
            self.assertEqual(board['asOf'],now.isoformat())
            self.assertEqual(board['arrivals'],sorted(board['arrivals'],key=lambda x:x['at']))
            with self.assertRaises(ValueError):ok.normalize(data,stop,now+timedelta(seconds=91))
            with self.assertRaises(ValueError):ok.normalize(data,'8_06669',now)
            with self.assertRaises(ValueError):ok.normalize(data,stop,now,{'IMPOSSIBLE'})
        board=ok.normalize(FIXTURE['6_78'],'6_78',ok.instant(FIXTURE['6_78']['currentTime']))
        self.assertIn('001',{x['line'] for x in board['arrivals']})

    def test_no_timetable_guesses_cancelled_or_earliest_bound(self):
        payload=copy.deepcopy(FIXTURE['6_5703'])
        trip=next(row for row in payload['arrivals'] if row.get('isRealTime') is True)
        now=ok.instant(payload['currentTime'])
        for changes in ({'isRealTime':False},{'isCancelled':True},{'transportTypeCode':'8'},
                        {'departureRealTime':'bad','departureExpectedTime':'bad'}):
            payload['arrivals']=[dict(trip,**changes)]
            with self.assertRaises(ValueError):ok.normalize(payload,'6_5703',now)
        payload['arrivals']=[dict(trip,isDepartureExpectedTimeEarliest=True)]
        with self.assertRaises(ValueError):ok.normalize(payload,'6_5703',now)
        payload['arrivals']=[trip,dict(trip,isDepartureExpectedTimeEarliest=True)]
        board=ok.normalize(payload,'6_5703',now)
        self.assertEqual(len(board['arrivals']),1);self.assertTrue(board['outsideHorizon'])
        payload['arrivals']=[]
        with self.assertRaises(ValueError):ok.normalize(payload,'6_5703',now)

    def test_uses_real_timestamp_not_fabricated_departure_minutes(self):
        payload=copy.deepcopy(FIXTURE['6_5703'])
        trip=next(row for row in payload['arrivals'] if row.get('isRealTime') is True)
        now=ok.instant(payload['currentTime'])
        trip.update(departureTime='0 min',departureExpectedTime=(now+timedelta(minutes=1)).isoformat(),
                    departureRealTime=(now+timedelta(minutes=5)).isoformat())
        payload['arrivals']=[trip,trip]
        board=ok.normalize(payload,'6_5703',now)
        self.assertEqual(len(board['arrivals']),1)
        self.assertEqual(board['arrivals'][0]['at'],(now+timedelta(minutes=5)).isoformat())


class OkHTTP(unittest.IsolatedAsyncioTestCase):
    async def test_printed_stop_url_and_cooldown(self):
        calls=[]
        async def handler(request):
            calls.append(request.match_info['id'])
            if request.match_info['id']=='6-78':
                return web.json_response({},status=429,headers={'Retry-After':'60'})
            data=copy.deepcopy(FIXTURE['6_5703'])
            recorded=ok.instant(data['currentTime']);now=datetime.now(timezone.utc)
            data['currentTime']=now.isoformat()
            for row in data['arrivals']:
                for key in ('departureExpectedTime','departureRealTime'):
                    t=ok.instant(row.get(key))
                    if t:row[key]=(now+(t-recorded)).isoformat()
            return web.json_response(data)
        app=web.Application();app.router.add_get('/v1/stops/madrid/{id}/arrivals',handler)
        server=TestServer(app);await server.start_server()
        try:
            async with ClientSession() as session:
                with patch.object(ok,'BASE',str(server.make_url('/v1/stops/madrid/'))):
                    p=ok.Provider()
                    got=await p.board(session,'6_5703',{'86'})
                    self.assertEqual(got['source'],'ok')
                    self.assertIsNone(await p.board(session,'8_06669'))
                    self.assertIsNone(await p.board(session,'6_78'))
                    self.assertIsNone(await p.board(session,'6_5703'))
                    self.assertEqual(calls,['6-5703','6-78'])
        finally:
            await server.close()
