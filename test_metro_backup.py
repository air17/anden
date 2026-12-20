import unittest
from datetime import datetime, timezone, timedelta
from unittest.mock import patch, Mock
import requests
import server

STATION = dict(id='410', name='Almendrales', lines=['3'], appId='351')

class Backup(unittest.TestCase):
    def setUp(self):
        now = datetime.now(timezone.utc).replace(microsecond=0)
        self.at = lambda m: (now + timedelta(minutes=m)).isoformat()
        self.crtm = dict(actualDate=self.at(0), stop={'codStop':'4_267'}, times={})
        self.trip = dict(line={'shortDescription':'3'}, destination='Moncloa', time=self.at(2))
        self.ok = dict(transportTypeCode='4', lineNumber='3', lineBound='El Casar',
                       departureExpectedTime=self.at(3), isRealTime=True)

    def fetch(self):
        def response(data):
            r = Mock(status_code=200, content=b"{}")
            r.json.return_value = data
            return r
        with patch('requests.get', side_effect=[requests.Timeout(), requests.Timeout(),
                   requests.ConnectionError(), response({'stopTimes':self.crtm}),
                   response(dict(currentTime=self.at(0), arrivals=self.trips))]) as get:
            self.get = get
            return server.fetch_arrivals(STATION)

    def test_order_and_ok(self):
        self.trips = [self.ok, dict(self.ok, cancelled=True), dict(self.ok, isRealTime=False)]
        board = self.fetch()
        self.assertEqual([x['minutes'] for x in board['arrivals']], [3])
        for call, url in zip(self.get.call_args_list, ['/en/', '/es/', 'teleindicadores/351',
                              'codStop=4_267', '4-267/arrivals'], strict=True):
            self.assertIn(url, call.args[0])

    def test_crtm(self):
        self.trips = []
        self.crtm['times']['Time'] = [dict(self.trip,time=self.at(m)) for m in [8,0,2,-1]]
        row, = self.fetch()['arrivals']
        self.assertEqual((row['minutes'],row['nextMinutes']), (0,2))
        self.assertEqual(self.get.call_count,4)

    def test_invalid(self):
        self.trips = []
        self.crtm['times']['Time'] = self.trip
        self.crtm['stop']['codStop'] = '4_999'
        with self.assertRaises(server.UpstreamError): self.fetch()
        self.crtm['stop']['codStop'] = '4_267'
        self.crtm['actualDate'] = self.at(-10)
        with self.assertRaises(server.UpstreamError): self.fetch()
        self.crtm['times'] = None
        with self.assertRaises(server.UpstreamError): self.fetch()
