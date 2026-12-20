import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import requests

import catalogue_update as c


class CatalogueTests(unittest.TestCase):
    def test_report(self):
        from copy import deepcopy
        old: dict = dict(metro=[dict(id='1',name='Uno',lines=['2','1'],appId='11'),
                          dict(id='2',name='Dos',lines=['1'])],renfe=[],
                   colors={'1':'#FF0000'},lines={'1':['1','2']},updatedAt='old')
        new = deepcopy(old)
        new['updatedAt']='new'
        new['metro'].reverse()
        new['metro'][1]['lines'].reverse()
        new['colors']['1']='#ff0000'
        self.assertEqual(c.catalogue_report(old,new)['items'],[])
        new['metro'][1].update(name='Uno Norte',appId='12',lines=['1','2','3'])
        new['renfe'].append(dict(id='30000',name='Tres',lines=['C3']))
        new['lines']['1'].reverse()
        new['colors']['1']='#00FF00'
        report=c.catalogue_report(old,new)
        self.assertEqual(report['since'],'old')
        self.assertEqual(len(report['items']),4)
        self.assertEqual(report['items'][0]['fields']['name'],['Uno','Uno Norte'])
        self.assertEqual(report['items'][1]['kind'],'added')
        self.assertEqual(report['items'][2]['fields']['route'],['Uno → Dos','Dos → Uno Norte'])
        self.assertEqual(report['items'][3]['fields']['color'],['#FF0000','#00FF00'])

    def test_atomic_snapshot(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'catalogues.json'
            c.publish(path, {'name': 'Sol'})
            with patch('os.replace', side_effect=OSError), self.assertRaises(OSError):
                c.publish(path, {'name': 'Ópera'})
            self.assertEqual(json.loads(path.read_text()), {'name': 'Sol'})
            self.assertEqual(list(path.parent.iterdir()), [path])
            self.assertEqual(path.stat().st_mode & 0o777, 0o644)

    def test_enrichment(self):
        previous = [{'id': '410', 'appId': '351', 'name': 'Almendrales', 'lat': 40.38, 'lon': -3.69}]
        rows = [{'id': '410', 'name': 'Almendrales'}, {'id': '411', 'name': 'O´Donnell'}]
        features = [{'attributes': {'Estacion': "O'Donnell", 'CodigoEstacion': 123},
                     'geometry': {'x': -3.71, 'y': 40.4}}]
        c.enrich(rows, features, previous)
        self.assertEqual(rows[0], previous[0])
        self.assertEqual(rows[1]['appId'], '123')
        self.assertEqual(rows[1]['lon'], -3.71)
        features[0]['geometry']['x'] = 999
        with self.assertRaises(ValueError):
            c.enrich(rows, features, previous)
        with self.assertRaises(ValueError):
            c.enrich([{'id': '999', 'name': 'New'}], [], previous)

    def test_build(self):
        def source(url):
            if url == c.RENFE:
                return json.dumps({'features': [{'properties': {'NUCLEO': 10, 'CODIGO_ESTACION': 18000,
                    'NOMBRE_ESTACION': 'Atocha', 'LINEAS': 'C4,C4a'},
                    'geometry': {'coordinates': [-3.7, 40.4]}}, {'properties': {'NUCLEO': 20}}]})
            if url.endswith('linea-3'):
                return ('<li class="list__lineas__element"><a href="/en/node/329">'
                        '<img src="/themes/custom/buson8/images/icons-line/linea-3.svg"></a></li>'
                        '<div class="list-line__element"><span class="list-line__btn__text">Sol</span>'
                        '<a href="/en/metro_map/modal/630"></a><img class="linea-2"></div>')
            raise requests.Timeout()
        old = {'metro': [dict(id='630', appId='1', name='Sol', lon=-3.7, lat=40.4)],
               'colors': {'3': '#FFFF00'}}
        with patch.object(c, 'download', source), self.assertLogs(level='WARNING'):
            result = c.build(old)
        self.assertEqual(result['metro'][0]['lines'], ['2', '3'])
        self.assertEqual(result['lines'], {'3': ['630']})
        self.assertEqual(result['colors']['3'], '#FFFF00')
        self.assertEqual([s['lines'] for s in result['renfe']], [['C4', 'C4a']])

    def test_validate_snapshot(self):
        from copy import deepcopy
        previous = c.bundled()
        lines = {}
        for station in previous['metro']:
            for line in station['lines']:
                lines.setdefault(line, []).append(station['id'])
        current = dict(previous, lines=lines, colors=c.DEFAULTS)
        c.validate(current, previous)
        partial = deepcopy(current)
        partial['lines']['3'].remove('627')  # Sol still appears on other lines
        with self.assertRaises(ValueError):
            c.validate(partial, previous)
        for damage in (lambda d: d['metro'].pop(), lambda d: d['renfe'].pop(),
                       lambda d: d['lines']['3'].remove('410'),
                       lambda d: d['lines']['R'].append('410'),
                       lambda d: d['metro'][0].update(appId='351'),
                       lambda d: d['renfe'][0].update(lat=float('nan')),
                       lambda d: d['colors'].update(C4a='red'),
                       lambda d: d['lines']['6'].append(d['lines']['6'][0])):
            broken = deepcopy(current)
            damage(broken)
            with self.assertRaises(ValueError):
                c.validate(broken, current)
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'catalogues.json'
            with patch.object(c, 'build', return_value=current):
                c.refresh(path, False)
                self.assertFalse(path.exists())
                c.refresh(path, True)
            with patch.object(c, 'build', return_value=broken), self.assertRaises(ValueError):
                c.refresh(path, True)
            saved=json.loads(path.read_text())
            self.assertEqual(saved.pop('catalogueReport')['items'],[])
            self.assertEqual(saved,current)
