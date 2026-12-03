import unittest
from app_provider import parse_app_arrivals

STATION={'id':'410','name':'Almendrales','appId':'351'}
def xml(next_value='7',generated='2026-12-01T23:20:52.000+01:00'):
 return f'''<VtelindicadoresCollection><Vtelindicadores><linea>3</linea><idnumerica>351</idnumerica><nombreest>Almendrales</nombreest><anden>1</anden><sentido>Moncloa</sentido><proximo>0</proximo><siguiente>{next_value}</siguiente><fechaHoraEmisionPrevision>{generated}</fechaHoraEmisionPrevision><fechaHoraRegistro>2026-12-01T23:20:57.000+01:00</fechaHoraRegistro></Vtelindicadores></VtelindicadoresCollection>'''
class AppTests(unittest.TestCase):
 def test_second_train_and_real_generation_timestamp(self):
  a=parse_app_arrivals(xml(),STATION)['arrivals'][0]
  self.assertEqual(a['minutes'],0);self.assertEqual(a['nextMinutes'],7);self.assertEqual(a['platform'],'1');self.assertEqual(a['generatedAt'],'2026-12-01T23:20:52+01:00')
 def test_missing_second_not_zero(self):
  for value in ['', ' ', '-1', 'null', 'abc']:
   self.assertIsNone(parse_app_arrivals(xml(value),STATION)['arrivals'][0]['nextMinutes'])
 def test_second_zero_preserved(self):
  self.assertEqual(parse_app_arrivals(xml('0'),STATION)['arrivals'][0]['nextMinutes'],0)
 def test_missing_generation_time_is_not_fetch_time(self):
  self.assertIsNone(parse_app_arrivals(xml(generated=''),STATION)['arrivals'][0]['generatedAt'])
 def test_rejects_mismatched_station_and_empty_payload(self):
  for value in [xml().replace('<idnumerica>351','<idnumerica>999'),'<VtelindicadoresCollection/>','<html>blocked</html>']:
   with self.assertRaises(ValueError):parse_app_arrivals(value,STATION)
 def test_invalid_date_is_unknown(self):
  self.assertIsNone(parse_app_arrivals(xml(generated='garbage'),STATION)['arrivals'][0]['generatedAt'])
if __name__=='__main__':unittest.main()
