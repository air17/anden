import concurrent.futures
import json

import threading
import time
import unittest
from unittest.mock import Mock, patch
from urllib.request import urlopen
from urllib.error import HTTPError
import requests
import server


def payload(html):
    return [{'command': 'openDialog', 'data': html, 'dialogOptions': {'title': 'NEXT TRAINS - Station Almendrales'}}]


class ParserTests(unittest.TestCase):
    def test_drupal_embedded_platform(self):
        data=payload('<span class="tiempo-espera__destino color__linea-6">Direction Lucero - Andén 1</span>'
                     '<span class="tiempo-espera__minutos">5 min</span><img class="linea-11"><p>Currently no forecast</p>')
        a,b=server.parse_arrivals(data,{'id':'410','name':'Almendrales'},'url')['arrivals']
        self.assertEqual((a['destination'],a['platform']),('Lucero','1'))
        self.assertNotIn('platform',b)

    def test_first_second_and_missing_forecast(self):
        data = payload('''<div class="next-trains-last-update"><span>Last update:</span>12:34:56</div>
        <img class="linea-3" src="linea-3.svg"><span class="tiempo-espera__destino color__linea-3">Direction Moncloa</span>
        <span class="tiempo-espera__minutos"><strong>1st train:</strong>2 min</span>
        <span class="tiempo-espera__minutos"><strong>2nd train:</strong>7 min</span>
        <span class="tiempo-espera__destino color__linea-3">Direction El Casar</span>
        <span class="tiempo-espera__minutos"><strong>1st train:</strong>No forecast</span>''')
        from datetime import datetime
        with patch('server.datetime', wraps=datetime) as clock:
            clock.now.return_value = datetime.fromisoformat('2026-07-12T10:35:00+00:00')
            result = server.parse_arrivals(data, {'id': '410', 'name': 'Almendrales'}, 'https://official.test')
        self.assertTrue(all(r.get('boardUpdatedAt')=='2026-07-12T10:34:56+00:00' for r in result['arrivals']))
        self.assertEqual(result['updatedAt'], '12:34:56')
        self.assertEqual([x['minutes'] for x in result['arrivals']], [2, 7, None])
        self.assertEqual(result['arrivals'][1]['destination'], 'Moncloa')
        self.assertEqual(result['arrivals'][2]['label'], '1st train: No forecast')
        self.assertEqual(result['arrivals'][0]['line'], '3')
        self.assertTrue(result['fetchedAt'].endswith('Z'))

    def test_explicit_no_forecast(self):
        result = server.parse_arrivals(payload('<span class="tiempo-espera__destino color__linea-2">Dirección Sol</span><span class="tiempo-espera__minutos">Sin previsión</span>'), {'id': '410', 'name': 'Almendrales'}, 'url')
        self.assertIsNone(result['arrivals'][0]['minutes'])
        self.assertEqual(result['arrivals'][0]['label'], 'Sin previsión')

    def test_line_wide_no_forecast_is_preserved(self):
        data = payload('<img class="ramal" src="ramal.svg"><p>Currently no forecast</p><img class="linea-2"><span class="tiempo-espera__destino color__linea-2">Direction Sol</span><span class="tiempo-espera__minutos">4 min</span>')
        result = server.parse_arrivals(data, {'id': '410', 'name': 'Almendrales'}, 'url')
        self.assertEqual(result['arrivals'][0], {'line': 'R', 'destination': '', 'minutes': None, 'label': 'Currently no forecast'})
        self.assertEqual(result['arrivals'][1]['minutes'], 4)

    def test_entering_station_is_zero_not_missing_forecast(self):
        for label in ['1st train: Train entering in the station', '1er tren: Tren entrando en la estación']:
            data = payload('<span class="tiempo-espera__destino color__linea-3">Direction Moncloa</span><span class="tiempo-espera__minutos">' + label + '</span>')
            result = server.parse_arrivals(data, {'id': '410', 'name': 'Almendrales'}, 'url')
            self.assertEqual(result['arrivals'][0]['minutes'], 0)
            self.assertEqual(result['arrivals'][0]['label'], label)

    def test_map_only_stations_are_discovered_without_crtm_guessing(self):
        html = '<li class="list-line__element"><a href="#estacion-5212"><p class="list-line__btn__text">Prado de la Vega</p></a><a href="/en/metro_map/modal/660">Map</a><img class="ml2"></li>'
        self.assertEqual(server.parse_stations(html), [{'id': '660', 'name': 'Prado de la Vega', 'lines': ['ML2']}])

    def test_bad_upstream_does_not_look_live(self):
        for data in [[], {}, payload('<h1>Access denied</h1>')]:
            with self.assertRaises(server.UpstreamError):
                server.parse_arrivals(data, {'id': '410', 'name': 'Almendrales'}, 'url')

    def test_station_discovery_uses_modal_not_crtm(self):
        html = '''<li class="list-line__element"><a href="#estacion-267"><p class="list-line__btn__text">Almendrales</p></a><a href="/en/metro_next_trains/modal/410">Next trains</a><a href="/en/linea/linea-3#line-timetable"><img class="linea-3"></a></li>'''
        self.assertEqual(server.parse_stations(html), [{'id': '410', 'name': 'Almendrales', 'lines': ['3']}])


class ServiceTests(unittest.TestCase):
    def setUp(self):
        self.service = server.ArrivalService([{'id': '410', 'name': 'Almendrales', 'lines': ['3']}])

    def test_unknown_id_never_fetches(self):
        with patch.object(server, 'fetch_arrivals') as fetch:
            with self.assertRaises(ValueError):
                self.service.get('https://evil.example')
            fetch.assert_not_called()

    def test_coalescing_and_cache(self):
        count = []
        def fetch(station):
            count.append(1)
            time.sleep(.05)
            return {'arrivals': []}
        with patch.object(server, 'fetch_arrivals', side_effect=fetch):
            with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
                results = list(pool.map(lambda _: self.service.get('410'), range(8)))
            self.service.get('410')
        self.assertEqual(len(count), 1)
        self.assertEqual(len(results), 8)

    def test_offline_error_not_cached_as_empty_success(self):
        with patch.object(server, 'fetch_arrivals', side_effect=server.UpstreamError('offline')):
            with self.assertRaises(server.UpstreamError):
                self.service.get('410')

    def test_default_cache_reused_before_but_not_at_twelve_seconds(self):
        with patch.object(server, 'fetch_arrivals', side_effect=['first', 'second']) as fetch, patch.object(server.time, 'monotonic') as clock:
            clock.return_value = 100
            self.assertEqual(self.service.get('410'), 'first')
            clock.return_value = 111.999
            self.assertEqual(self.service.get('410'), 'first')
            clock.return_value = 112
            self.assertEqual(self.service.get('410'), 'second')
            self.assertEqual(fetch.call_count, 2)

    def test_expired_cache_fetches_again(self):
        self.service.ttl = 0
        with patch.object(server, 'fetch_arrivals', return_value={'arrivals': []}) as fetch:
            self.service.get('410')
            self.service.get('410')
        self.assertEqual(fetch.call_count, 2)

    def test_timeout_and_language_fallback(self):
        response = Mock()
        response.status_code = 200
        response.json.return_value = payload('<span class="tiempo-espera__destino color__linea-3">Direction Moncloa</span><span class="tiempo-espera__minutos">3 min</span>')
        with patch.object(requests, 'get', side_effect=[requests.Timeout('offline'), response]) as get:
            result = server.fetch_arrivals(self.service.stations['410'])
        self.assertEqual(get.call_count, 2)
        self.assertIn('/es/', result['source'])
        self.assertIn('timeout', get.call_args.kwargs)


class HTTPTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.http = server.make_server('127.0.0.1', 0)
        cls.thread = threading.Thread(target=cls.http.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = 'http://127.0.0.1:' + str(cls.http.server_port)

    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown()
        cls.http.server_close()
        cls.thread.join()

    def test_catalogue_default_station(self):
        with urlopen(self.base + '/api/stations') as response:
            data = json.load(response)
        station = next(s for s in data['stations'] if s['id'] == '410')
        self.assertEqual({k: station[k] for k in ('id', 'name', 'lines')}, {'id': '410', 'name': 'Almendrales', 'lines': ['3']})
        self.assertAlmostEqual(station['lat'], 40.38423149, places=5)
        self.assertAlmostEqual(station['lon'], -3.69814468, places=5)
        self.assertTrue(all(isinstance(s.get('lat'), (int, float)) and isinstance(s.get('lon'), (int, float)) for s in data['stations']))
        self.assertGreater(len(data['stations']), 200)

    def test_unknown_station(self):
        with self.assertRaises(HTTPError) as caught:
            urlopen(self.base + '/api/arrivals?station=267')
        self.assertEqual(caught.exception.code, 400)
        caught.exception.close()

    def test_traversal_is_not_served(self):
        for path in ['/../server.py', '/%2e%2e/server.py', '/data/stations.json']:
            with self.assertRaises(HTTPError) as caught:
                urlopen(self.base + path)
            self.assertIn(caught.exception.code, [403, 404])
            caught.exception.close()

    def test_head_returns_headers_without_body(self):
        response = requests.head(self.base + '/api/stations', timeout=2)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.content, b'')
        self.assertGreater(int(response.headers['Content-Length']), 0)

    def test_offline_http_502(self):
        with patch.object(self.http.arrival_service, 'get', side_effect=server.UpstreamError('offline')):
            with self.assertRaises(HTTPError) as caught:
                urlopen(self.base + '/api/arrivals?station=410')
        self.assertEqual(caught.exception.code, 502)
        caught.exception.close()


if __name__ == '__main__':
    unittest.main()
