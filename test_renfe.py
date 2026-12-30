"""Deterministic Renfe board, network boundary and API regression tests."""
import concurrent.futures
from copy import deepcopy
from datetime import datetime, timezone
import json
import threading
import time
import unittest
from unittest.mock import Mock, patch

import requests
import renfe_provider as renfe
import server

STATION = {'id': '35702', 'name': 'Doce de Octubre'}
FETCHED = datetime(2026, 12, 3, 11, 0, tzinfo=timezone.utc)


def row(**changes):
    value = {'linea': 'C5', 'destinoNombre': 'Humanes', 'horaSalida': '03-12-2026 12:05:00',
             'horaSalidaReal': '03-12-2026 12:07:00', 'horaSalidaPlanificada': '03-12-2026 12:04:00',
             'tripId': 'trip1', 'trenId': 'train1', 'via': '2'}
    value.update(changes)
    return value


def board(rows=None):
    return {'fechaActualizacion': '03-12-2026 12:00:00',
            'estacion': {'stopId': '35702', 'salidas': [row()] if rows is None else rows}}


class VallecasBoardTest(unittest.TestCase):
    def test_operator_board_id_does_not_change_public_station_id(self):
        station = {'id': '70001', 'name': 'Vallecas'}
        now = datetime.now(timezone.utc).astimezone(renfe.MADRID)
        from datetime import timedelta
        clock = (now + timedelta(minutes=5)).strftime('%d-%m-%Y %H:%M:%S')
        data = {'fechaActualizacion': now.strftime('%d-%m-%Y %H:%M:%S'),
                'estacion': {'stopId': '70005', 'salidas': [row(linea='C2', horaSalidaReal=clock)]}}
        with patch.object(renfe, 'official_json', return_value=data) as get:
            result, has_rows = renfe._renfe_board(station)
        self.assertIn('/70005.json?v=', get.call_args.args[0])
        self.assertTrue(has_rows)
        self.assertEqual(result['station'], station)
        self.assertTrue(result['arrivals'][0]['realtime'])


class ParserTests(unittest.TestCase):
    def parse(self, data):
        return renfe.parse_arrivals(data, STATION, 'official', FETCHED)

    def test_forecast_does_not_mean_departed_and_separate_trains_preserved(self):
        result = self.parse(board([row(), row(tripId='trip2')]))
        self.assertEqual(len(result['arrivals']), 2)
        arrival = result['arrivals'][0]
        self.assertEqual(arrival['departureAt'], '2026-12-03T12:07:00+01:00')
        self.assertEqual(arrival['scheduleAt'], '2026-12-03T12:04:00+01:00')
        self.assertEqual(arrival['minutes'], 7)
        self.assertTrue(arrival['realtime'])
        self.assertEqual(arrival['platform'], '2')
        self.assertIsNone(arrival['nextMinutes'])
        self.assertEqual(result['updatedAt'], '12:00:00')
        self.assertEqual(result['generatedAt'], arrival['generatedAt'])
        self.assertEqual(result['fetchedAt'], '2026-12-03T11:00:00Z')

    def test_null_or_absent_real_uses_timetable_and_missing_platform(self):
        for real in [None, '']:
            arrival = self.parse(board([row(horaSalidaReal=real, via=None, horaSalidaPlanificada=None)]))['arrivals'][0]
            self.assertFalse(arrival['realtime'])
            self.assertEqual(arrival['minutes'], 5)
            self.assertIsNone(arrival['platform'])
            self.assertIsNone(arrival['scheduleAt'])
        value = row()
        del value['horaSalidaReal']
        del value['via']
        self.assertFalse(self.parse(board([value]))['arrivals'][0]['realtime'])

    def test_midnight_full_dates_and_summer_timezone(self):
        fetched = datetime(2026, 6, 1, 21, 59, tzinfo=timezone.utc)
        value = board([row(horaSalidaReal='02-06-2026 00:01:00')])
        value['fechaActualizacion'] = '01-06-2026 23:59:00'
        result = renfe.parse_arrivals(value, STATION, 'official', fetched)
        self.assertEqual(result['arrivals'][0]['minutes'], 2)
        self.assertEqual(result['arrivals'][0]['departureAt'], '2026-06-02T00:01:00+02:00')
        self.assertIsNone(renfe.provider_time('29-03-2026 02:30:00'))
        self.assertIsNotNone(renfe.provider_time('25-10-2026 02:30:00'))
        self.assertIsNone(renfe.provider_time('00:01:00'))

    def test_madrid_clock_change_uses_elapsed_time_and_orders_mixed_forecasts(self):
        # Excerpts in the same shape as row(); the times are controlled variants.
        # Madrid jumps from 01:59 CET to 03:00 CEST on 29 March 2026.
        fetched = datetime(2026, 3, 29, 0, 59, tzinfo=timezone.utc)
        data = board([
            row(tripId='later', horaSalidaReal='29-03-2026 03:04:00'),
            row(tripId='gone', horaSalidaReal='29-03-2026 01:58:59'),
            row(tripId='next', horaSalidaReal=None, horaSalida='29-03-2026 03:01:00'),
        ])
        data['fechaActualizacion'] = '29-03-2026 01:59:00'
        for record in data['estacion']['salidas']:
            record['horaSalidaPlanificada'] = None
        result = renfe.parse_arrivals(data, STATION, 'fixture', fetched)
        self.assertEqual([(r['tripId'], r['minutes'], r['realtime']) for r in result['arrivals']],
                         [('next', 2, False), ('later', 5, True)])

    def test_empty_and_past_are_not_failures(self):
        self.assertEqual(self.parse(board([]))['arrivals'], [])
        self.assertEqual(self.parse(board([row(horaSalidaReal='03-12-2026 11:59:00')]))['arrivals'], [])

    def test_malformed_row_skipped_without_fabrication(self):
        result = self.parse(board([None, {}, row(horaSalidaReal='bad'), row()]))
        self.assertEqual(len(result['arrivals']), 1)
        for value in [None, [], {}, board([{}]), board([row(horaSalidaReal='bad')])]:
            with self.assertRaises(renfe.RenfeUpstreamError):
                self.parse(value)

    def test_station_and_envelope_validation(self):
        for key, value in [('stopId', '18000'), ('stopId', 35702), ('salidas', None)]:
            data = board()
            data['estacion'][key] = value
            with self.assertRaises(renfe.RenfeUpstreamError):
                self.parse(data)
        data = board()
        data['fechaActualizacion'] = 'bad'
        with self.assertRaises(renfe.RenfeUpstreamError):
            self.parse(data)


class NetworkTests(unittest.TestCase):
    def response(self, status=200, chunks=None, headers=None):
        response = Mock(status_code=status, headers=headers or {})
        response.iter_content.return_value = chunks or [b'{}']
        response.__enter__ = Mock(return_value=response)
        response.__exit__ = Mock(return_value=False)
        return response

    def test_timeout_redirect_oversize_malformed(self):
        url = renfe.ORIGIN + renfe.BOARD_PATH + '35702.json?v=123'
        responses = [self.response(302, headers={'Location': 'https://evil.test'}),
                     self.response(headers={'Content-Length': str(renfe.MAX_BYTES + 1)}),
                     self.response(chunks=[b'x' * (renfe.MAX_BYTES + 1)]),
                     self.response(chunks=[b'not json'])]
        for response in responses:
            with patch.object(renfe.requests, 'get', return_value=response) as get:
                with self.assertRaises(renfe.RenfeUpstreamError):
                    renfe.official_json(url)
                self.assertFalse(get.call_args.kwargs['allow_redirects'])
                self.assertEqual(get.call_args.kwargs['timeout'], (4, 8))
        with patch.object(renfe.requests, 'get', side_effect=requests.Timeout):
            with self.assertRaises(renfe.RenfeUpstreamError):
                renfe.official_json(url)

    def test_invalid_urls_and_ids_never_requested(self):
        with patch.object(renfe.requests, 'get') as get:
            for sid in ['https://evil.test', '../35702', '35702?x', '1234', '１２３４５']:
                with self.assertRaises(ValueError):
                    renfe.fetch_arrivals({'id': sid})
            with self.assertRaises(renfe.RenfeUpstreamError):
                renfe.official_json('https://evil.test')
            get.assert_not_called()

    @patch('rail_backup.warm')
    @patch('rail_backup.optional_feeds',return_value=((None,{}),(None,{})))
    def test_fetch_cache_busting_and_source(self, _feeds, _warm):
        with (patch.object(renfe, 'official_json', return_value=board([])) as get,
              patch.object(renfe.time, 'time', return_value=FETCHED.timestamp())):
            result = renfe.fetch_arrivals(STATION)
        self.assertRegex(get.call_args.args[0], r'/35702.json\?v=\d+$')
        self.assertTrue(result['source'].endswith('/35702.json'))

    @patch('rail_backup.warm')
    @patch('rail_backup.fetch')
    def test_old_empty_board_uses_backup(self, backup, _warm):
        backup.return_value = {'arrivals': [{'tripId': 'fallback'}]}
        with (patch.object(renfe, 'official_json', return_value=board([])),
              patch.object(renfe.time, 'time', return_value=FETCHED.timestamp() + 301)):
            result = renfe.fetch_arrivals(STATION)
        backup.assert_called_once_with(STATION)
        self.assertEqual(result['backupReason'], 'outdated')
        self.assertEqual(result['arrivals'], [{'tripId': 'fallback'}])


class ServiceTests(unittest.TestCase):
    def test_distinct_station_concurrency_bounded_to_eight(self):
        lock = threading.Lock()
        active = 0
        peak = 0
        def fetch(station):
            nonlocal active, peak
            with lock:
                active += 1
                peak = max(active, peak)
            time.sleep(.04)
            with lock:
                active -= 1
            return board([])
        stations = [{'id': str(10000 + i)} for i in range(20)]
        service = server.ArrivalService(stations, fetcher=fetch)
        with concurrent.futures.ThreadPoolExecutor(max_workers=20) as pool:
            list(pool.map(lambda station: service.get(station['id']), stations))
        self.assertLessEqual(peak, 8)
        self.assertGreater(peak, 1)

    def test_ttl_and_coalescing(self):
        calls = []
        def fetch(station):
            calls.append(station)
            time.sleep(.03)
            return board([])
        service = server.ArrivalService([STATION], fetcher=fetch)
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(lambda _: service.get('35702'), range(8)))
        self.assertEqual(len(calls), 1)
        self.assertTrue(all(result == results[0] for result in results))
        service.get('35702')
        self.assertEqual(len(calls), 1)
        with service.lock:
            service.cache['35702'] = (time.monotonic() - 12, results[0])
        service.get('35702')
        self.assertEqual(len(calls), 2)

    def test_errors_not_cached_and_capacity_released(self):
        fetch = Mock(side_effect=[renfe.RenfeUpstreamError('offline'), board([])])
        service = server.ArrivalService([STATION], fetcher=fetch)
        with self.assertRaises(renfe.RenfeUpstreamError):
            service.get('35702')
        self.assertEqual(service.cache, {})
        self.assertEqual(service.inflight, {})
        self.assertEqual(service.get('35702'), board([]))
        with self.assertRaises(ValueError):
            service.get('18000')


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

    def test_catalogue(self):
        response = requests.get(self.base + '/api/renfe/stations', timeout=2)
        self.assertEqual(response.status_code, 200)
        stations = response.json()['stations']
        doce = next(s for s in stations if s['id'] == '35702')
        self.assertEqual(doce['name'], 'Doce de Octubre')
        self.assertEqual(doce['lines'], ['C5'])
        self.assertAlmostEqual(doce['lat'], 40.378921071109104)
        self.assertTrue(any(s['id'] == '18000' for s in stations))
        self.assertTrue(all(s['lat'] and s['lon'] and s['lines'] for s in stations))

    def test_validation(self):
        with patch.object(self.http.renfe_service, 'fetcher') as fetch:
            for query in ['', '?station=', '?station=evil', '?station=99999', '?station=35702&station=18000', '?station=35702&station=']:
                response = requests.get(self.base + '/api/renfe/arrivals' + query, timeout=2)
                self.assertEqual(response.status_code, 400)
            fetch.assert_not_called()

    def test_success_and_error_code(self):
        data = renfe.parse_arrivals(board([]), STATION, 'official', FETCHED)
        with patch.object(self.http.renfe_service, 'get', return_value=data):
            response = requests.get(self.base + '/api/renfe/arrivals?station=35702', timeout=2)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json(), data)
            self.assertEqual(response.headers['Cache-Control'], 'no-store')
        with patch.object(self.http.renfe_service, 'get', side_effect=renfe.RenfeUpstreamError('offline')):
            response = requests.get(self.base + '/api/renfe/arrivals?station=35702', timeout=2)
            self.assertEqual(response.status_code, 502)
            self.assertEqual(response.json(), {'error': 'Renfe is temporarily unavailable.', 'code': 'RENFE_UPSTREAM_UNAVAILABLE'})

    def test_redirect(self):
        response = requests.get(self.base + '/renfe?lang=en', allow_redirects=False, timeout=2)
        self.assertEqual(response.status_code, 308)
        self.assertEqual(response.headers['Location'], '/renfe/?lang=en')


if __name__ == '__main__':
    unittest.main()
