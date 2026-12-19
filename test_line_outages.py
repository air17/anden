import unittest
from line_outages import interior, annotate, rail_stops
import sqlite3
import tempfile
from pathlib import Path
from contextlib import closing

class Outages(unittest.TestCase):
    def test_endpoints_and_branch(self):
        self.assertEqual(interior(['a','b','c','d'],['d','a']),{'b','c'})
        self.assertFalse(interior(['a','b','a','c'],['a','c']))
        self.assertFalse(interior(['a','b','c'],['a','x']))
    def test_rail_intersection(self):
        with tempfile.TemporaryDirectory() as tmp:
            index = Path(tmp)/'legs.db'
            with closing(sqlite3.connect(index)) as db:
                db.executescript("""CREATE TABLE runs(trip,stops); CREATE TABLE legs(trip,line,station);
                  INSERT INTO runs VALUES (1,'[["a"],["b"],["c"],["d"]]'),(2,'[["d"],["b"],["a"]]'),(3,'[["a"],["d"]]');
                  INSERT INTO legs VALUES (1,'C5','a'),(1,'C5','d'),(2,'C5','a'),(2,'C5','d'),(3,'C10','a'),(3,'C10','d');""")
            self.assertEqual(rail_stops(index,0,'C5',('d','a')),{'b'})
            self.assertFalse(rail_stops(index,0,'C10',('d','a')))

    def test_only_affected_line(self):
        a=dict(kind='suspension',segment=['a','c'],lines=['3','6'],stations=[])
        result=annotate(dict(alerts=[a]),'metro',{'3':['a','b','c'],'6':['a','z','c']})
        self.assertEqual(result['alerts'][0]['lineStops'],{'3':['b']})
        self.assertNotIn('lineStops',a)
        self.assertNotIn('lineStops',annotate(dict(alerts=[dict(a,directionId='c')]),'metro',{'3':['a','b','c']})['alerts'][0])
