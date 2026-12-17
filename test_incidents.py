import json
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

import incidents as inc


def catalogue(network):
    filename = 'stations.json' if network == 'metro' else 'renfe-stations.json'
    return json.loads((Path(__file__).parent / 'data' / filename).read_text())['stations']


def feed(text, route='10T0017C5'):
    return {'header': {'timestamp': '1797512074'}, 'entity': [{'id': 'a', 'alert': {
        'activePeriod': [{'start': '1797332340'}], 'informedEntity': [{'routeId': route}],
        'descriptionText': {'translation': [{'language': 'en', 'text': 'ignore'},
                                            {'language': 'es', 'text': text}]}}}]}


SOL = ('El viernes 18 de diciembre desde las 17:00h hasta las 20:30h, los trenes no '
       'efectuarán parada en la estación de SOL, que permanecerá cerrada.')


class Parsing(TestCase):
    def test_sol(self):
        row, = inc.renfe_alerts(feed(SOL, '10T0013C4a'), catalogue('renfe'))
        self.assertEqual(row['lines'], ['C4a'])
        self.assertEqual(row['stations'], ['18101'])
        self.assertEqual(row['text'], SOL)
        self.assertEqual(row['kind'], 'closure')
        self.assertEqual(row['start'], '2026-12-18T17:00:00+01:00')
        self.assertEqual(row['end'], '2026-12-18T20:30:00+01:00')

    def test_works(self):
        row, = inc.renfe_alerts(feed('Durante los días 19 y 20 de diciembre, los trenes no '
            'prestarán servicio entre las estaciones de Villaverde Alto y Atocha. Durante este '
            'tiempo, las estaciones de Puente Alcocer, Orcasitas y Doce de Octubre permanecerán '
            'cerradas.'), catalogue('renfe'))
        self.assertEqual(row['stations'], ['35704', '35703', '35702'])
        self.assertEqual(row['segment'], ['37001', '18000'])
        self.assertEqual(row['kind'], 'suspension')
        self.assertEqual(row['start'], '2026-12-19T00:00:00+01:00')
        self.assertEqual(row['end'], '2026-12-21T00:00:00+01:00')

    def test_conservative(self):
        self.assertEqual(inc.renfe_alerts(feed(SOL, '20T0013C4a'), catalogue('renfe')), [])
        row, = inc.renfe_alerts(feed('Retrasos entre Atocha y Villaverde Alto. La estación de '
            'Orcasitas permanecerá abierta.'), catalogue('renfe'))
        self.assertEqual((row['stations'], row['segment'], row['kind']), ([], [], 'delay'))
    def test_metro(self):
        page = ('<li class="list-line__element accordion-item"><p class="list-line__btn__text">'
                'Nuevos Ministerios</p></li><li class="list-line__element accordion-item">'
                '<p class="list-line__btn__text">Santiago Bernabéu</p>'
                '<strong class="close--station">Estación Cerrada</strong></li>'
                '<div id="line-incidents"><h3>Circulación interrumpida</h3>'
                '<div class="text__incidencia"><p>Suspendido el servicio en Línea 10 entre las '
                'estaciones de Nuevos Ministerios y Cuzco, en ambos sentidos.<br/>'
                'Existe un servicio especial de autobús.</p></div></div>')
        row, = inc.metro_line(page, '10', 'https://www.metromadrid.es', catalogue('metro'))
        self.assertEqual(row['stations'], ['621'])
        self.assertEqual(row['segment'], ['562', '477'])
        self.assertTrue(row['bus'])
        self.assertIsNone(row['end'])
        with self.assertRaises(ValueError):
            inc.metro_line('captcha', '10', '', catalogue('metro'))

    def test_c9(self):
        row, = inc.renfe_alerts(feed('Suspendido el servicio entre las estaciones de '
            'Cercedilla-Puerto de Navacerrada-Los Cotos. Servicio especial de autobuses.',
            '10T0111C9'), catalogue('renfe'))
        self.assertTrue(row['bus'])
        self.assertEqual(row['segment'], ['12006', '12023'])
        self.assertEqual(row['stations'], [])

class Lifecycle(TestCase):
    def test_on_demand_per_operator(self):
        with TemporaryDirectory() as folder, patch.object(inc,'metro_alerts',return_value=[]) as metro, patch.object(inc.time,'monotonic',return_value=0) as clock:
            service=inc.Incidents(catalogue,Path(folder))
            service.get('metro')  # admin status is passive
            clock.return_value=9000
            metro.assert_not_called()
            service.request('metro');service.request('metro')
            clock.return_value+=599
            service.request('metro');self.assertEqual(metro.call_count,1)
            clock.return_value+=1
            service.request('metro');self.assertEqual(metro.call_count,2)
            self.assertIsNone(service.get('renfe')['updatedAt'])

    def test_expiry_even_during_outage(self):
        with TemporaryDirectory() as folder, patch.object(inc.time, 'time', return_value=1797512075) as clock, \
                patch.object(inc, 'download', return_value=json.dumps(feed(SOL, '10T0007C3'))) as get, \
                patch.object(inc, 'metro_alerts', return_value=[]):
            service = inc.Incidents(catalogue, Path(folder))
            self.assertTrue(service.get('metro')['stale'])
            service.refresh()
            self.assertFalse(service.get('metro')['stale'])
            snapshot = service.get('renfe')
            self.assertFalse(snapshot['stale'])
            self.assertTrue(snapshot['alerts'][0]['planned'])
            get.return_value = '{}'
            with self.assertLogs('incidents'):
                service.refresh()
            self.assertEqual(service.get('renfe'), dict(snapshot, stale=True))
            service = inc.Incidents(catalogue, Path(folder))
            self.assertTrue(service.get('renfe')['stale'])
            self.assertEqual(service.get('renfe')['alerts'],snapshot['alerts'])
            clock.return_value = datetime.fromisoformat('2026-12-18T17:00:00+01:00').timestamp()
            self.assertFalse(service.get('renfe')['alerts'][0]['planned'])
            clock.return_value = datetime.fromisoformat('2026-12-18T20:30:00+01:00').timestamp()
            self.assertEqual(service.get('renfe')['alerts'], [])

    def test_frozen_source_and_recovery(self):
        with TemporaryDirectory() as folder, patch.object(inc.time, 'time', return_value=1797512075) as clock, \
                patch.object(inc, 'download', return_value=json.dumps(feed(SOL, '10T0007C3'))) as get:
            service = inc.Incidents(catalogue, Path(folder))
            service._poll('renfe')
            clock.return_value += 400
            with self.assertLogs('incidents'):
                service._poll('renfe')
            self.assertTrue(service.get('renfe')['stale'])
            self.assertTrue(service.get('renfe')['alerts'])
            get.return_value = json.dumps({'header': {'timestamp': clock.return_value}, 'entity': []})
            service._poll('renfe')
            self.assertFalse(service.get('renfe')['stale'])
            self.assertEqual(service.get('renfe')['alerts'], [])

class Guardrails(TestCase):
    def test_ambiguous_window_keeps_only_line(self):
        text = ('Los días 18 y 22 de diciembre la estación de Sol permanecerá cerrada.')
        row, = inc.renfe_alerts(feed(text, '10T0007C3'), catalogue('renfe'))
        self.assertEqual(row['lines'], ['C3'])
        self.assertEqual(row['stations'], [])
        self.assertEqual(row['kind'], 'notice')

    def test_invalid_cached_feed(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / 'incidents-renfe.json'
            path.write_text(json.dumps({'updatedAt': '2026-12-17T17:00:00+01:00', 'alerts': []}))
            with self.assertLogs('incidents'):
                service = inc.Incidents(catalogue, Path(folder))
            self.assertIsNone(service.get('renfe')['updatedAt'])

    def test_wrong_metro_line(self):
        home = ''.join(f'icons-line/linea-{i}.svg" alt="x"></a><span class="state--'
                       + ('red' if i == 10 else 'green') + '">' for i in range(1, 17))
        home += '<a href="/es/linea/linea-1#line-incidents">'
        with patch.object(inc, 'download', return_value=home) as get:
            with self.assertRaises(ValueError):
                inc.metro_alerts(catalogue('metro'))
            self.assertEqual(get.call_count, 1)
