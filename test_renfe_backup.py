import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
import renfe_provider as rp


class Backup(unittest.TestCase):
    station = dict(id='18000', name='Atocha', lines=['C4a', 'C4b'])

    def setUp(self):
        now = datetime.now(timezone.utc)
        self.at = lambda m: (now + timedelta(minutes=m)).isoformat()
        self.row = dict(transportTypeCode='5', lineNumber='C4A', vehicleId='27203',
                        lineBound='Sol ▶ Chamartín ▶ Alcobendas', platform='3',
                        isRealTime=False, departureScheduledTime=self.at(13),
                        departureExpectedTime=self.at(13))
        self.data = dict(currentTime=self.at(0), arrivals=[self.row])

    def fetch(self):
        with patch.object(rp, 'official_json', side_effect=rp.RenfeUpstreamError('offline')), \
                patch('requests.get') as get:
            response = get.return_value.__enter__.return_value
            response.status_code = 200
            response.headers = {}
            import json
            response.iter_content.return_value = [json.dumps(self.data).encode()]
            result = rp.fetch_arrivals(self.station)
            self.assertEqual(get.call_args.args[0], 'https://api-u.oktransit.app/v1/stops/madrid/5-11/arrivals')
            self.assertFalse(get.call_args.kwargs['allow_redirects'])
            return result

    def test_backup(self):
        self.data['arrivals'] += [dict(self.row, vehicleId='27204', isRealTime=True,
                                       departureExpectedTime=self.at(5)),
                                  dict(self.row, cancelled=True), dict(self.row, transportTypeCode='4'),
                                  dict(self.row, departureExpectedTime=self.at(-1))]
        board = self.fetch()
        first, second = board['arrivals']
        self.assertEqual((first['trainId'],first['line'],first['destination'],first['platform']),
                         ('27204','C4a','Alcobendas','3'))
        self.assertTrue(first['realtime'])
        self.assertFalse(second['realtime'])
        self.assertNotEqual(first['scheduleAt'],first['departureAt'])
        self.assertIsNone(first['tripId'])
        self.assertEqual(board['routes'], [])

    def test_expired_predictions_not_a_fresh_empty_board(self):
        data = dict(fechaActualizacion='01-01-2024 12:00:00', estacion=dict(stopId='18000',
                    salidas=[dict(linea='C5', destinoNombre='Humanes', horaSalida='01-01-2024 12:05:00')]))
        with patch.object(rp, 'official_json', return_value=data), \
                patch.object(rp, '_ok_board', return_value={'arrivals': [], 'source':'backup'}):
            self.assertEqual(rp.fetch_arrivals(self.station)['source'], 'backup')

    def test_reject_invalid(self):
        for change in [dict(currentTime=self.at(-9)),dict(arrivals=[]),dict(arrivals=[None]),
                       dict(arrivals=[dict(self.row, departureExpectedTime=self.at(1500))])]:
            with self.subTest(change=change), patch.dict(self.data,change):
                with self.assertRaises(rp.RenfeUpstreamError): self.fetch()
