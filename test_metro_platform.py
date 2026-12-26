import unittest
from datetime import datetime, timezone, timedelta
from app_provider import parse_app_arrivals
from metro_backup import parse_board
from metro_platform import line6_platform
from server import parse_arrivals

STATION = {'id': '539', 'name': 'Legazpi', 'lines': ['3','6'], 'appId': '301'}
NOW = datetime(2026, 12, 26, 22, 30, tzinfo=timezone.utc)


class MetroPlatform(unittest.TestCase):
    def test_operator_direction_not_guessed_from_terminus(self):
        for dest, platform in [('Sentido antihorario','1'),('Sentido horario','2'),
                               ('Andén 2 - Sentido horario','2'),('Counter-clockwise','1'),
                               ('Lucero - Platform 1','1'),('Laguna',None),('Lucero',None),('Horario',None)]:
            self.assertEqual(line6_platform(dest),platform)
        self.assertEqual(line6_platform('Sentido horario','1'),'1')

    def test_web_preserves_platform_and_parses_direction(self):
        rows = [('Laguna - Andén 1','1'),('Laguna - Platform 2','2'),('Sentido horario','2'),('Laguna',None)]
        html = ''.join(f'<span class="tiempo-espera__destino color__linea-6">Direction {dest}</span>'
                       '<span class="tiempo-espera__minutos">3 min</span>' for dest,_ in rows)
        actual = parse_arrivals([{'command':'openDialog','data':html}],STATION,'url')['arrivals']
        self.assertEqual([r.get('platform') for r in actual],[p for _,p in rows])
        self.assertEqual(actual[0]['destination'],'Laguna')

    def test_xml_preserves_actual_platform_or_recovers_explicit_direction(self):
        for platform, dest, expected in [('1','Laguna','1'),('','Sentido horario','2'),('','Laguna',None)]:
            text = f'<VtelindicadoresCollection><Vtelindicadores><linea>6</linea><idnumerica>301</idnumerica><nombreest>Legazpi</nombreest><anden>{platform}</anden><sentido>{dest}</sentido><proximo>2</proximo></Vtelindicadores></VtelindicadoresCollection>'
            self.assertEqual(parse_app_arrivals(text,STATION)['arrivals'][0]['platform'],expected)

    def test_crtm_two_directions_same_terminus_are_not_combined(self):
        trips = [dict(line={'shortDescription':'6'}, destination='LAGUNA', direction=d,
                      time=(NOW+timedelta(minutes=m)).isoformat()) for d,m in [(1,3),(2,5),(1,9),(2,12)]]
        data = {'stopTimes':{'stop':{'codStop':'4_43'},'actualDate':NOW.isoformat(),'times':{'Time':trips}}}
        rows = parse_board('crtm',data,STATION,'4_43','url',NOW)['arrivals']
        self.assertEqual({r['platform']:(r['destination'],r['minutes'],r['nextMinutes']) for r in rows},
                         {'1':('Laguna',3,9),'2':('Laguna',5,12)})

    def test_ok_uses_bound_not_conflicting_numeric_line_direction(self):
        rows = [dict(transportTypeCode='4',lineNumber='6',lineBound=bound,lineDirection=d,isRealTime=True,
                     departureExpectedTime=(NOW+timedelta(minutes=i+2)).isoformat())
                for i,(bound,d) in enumerate([('Andén 2 - Sentido horario','1'),('Andén 1 - Sentido antihorario','2'),('Laguna','1')])]
        actual = parse_board('ok',dict(currentTime=NOW.isoformat(),arrivals=rows),STATION,'4_43','url',NOW)['arrivals']
        self.assertEqual([(r['platform'],r['destination']) for r in actual],
                         [('2','Sentido horario'),('1','Sentido antihorario'),(None,'Laguna')])
