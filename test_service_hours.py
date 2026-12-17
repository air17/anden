import unittest
from test_analysis import CAT,RESULT
from service_hours import hours

class ServiceHours(unittest.TestCase):
    def test_hours(self):
        now='2026-12-17T14:00:00+01:00'
        raw=dict(id='extra:h',network='metro',lines=[],text='El 24 de diciembre Metro de Madrid finalizará el servicio a las 23:00 horas.',url='https://www.metromadrid.es/')
        item=dict(RESULT,hours=[dict(day='2026-12-24',close='23:00',networkWide=True)])
        row,=hours(raw,item,CAT,now)
        self.assertEqual(row['alert']['closing'],'23:00')
        self.assertEqual(row['alert']['start'],'2026-12-24T00:00:00+01:00')
        item['hours'][0]['close']='22:00'
        self.assertFalse(hours(raw,item,CAT,now))
