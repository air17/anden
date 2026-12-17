import unittest
from renfe_directions import through_run, itinerary

class Routes(unittest.TestCase):
    def test_old_index_keeps_every_departure(self):
        import sqlite3, tempfile
        from pathlib import Path
        from unittest.mock import patch
        import renfe_directions as d
        with tempfile.TemporaryDirectory() as tmp, patch.object(d,'INDEX',Path(tmp)/'old.db'):
            db=sqlite3.connect(d.INDEX)
            d.create_index(db);db.execute('DROP TABLE runs')
            rows=[dict(line='C5',tripId=t,scheduleAt='2026-12-16T08:00:00') for t in ['a','b']]
            for row in rows:
                db.execute('INSERT INTO legs VALUES (?,?,?,?,?,?,?)',(row['tripId'],'r','C5','s','2026-12-16T08:00','left','Next'))
            db.commit();db.close()
            self.assertEqual(d.enrich(rows,'s',{'a':'r','b':'r'},{}),[])
            self.assertEqual([r.get('nextStop') for r in rows],['Next','Next'])

    def test_connections_require_same_stop_sequence_and_time(self):
        a=[(1,'a','08:00'),(2,'b','08:10')]
        b=[(2,'b','08:10'),(3,'c','08:20'),(4,'d','08:30')]
        self.assertEqual(through_run(a,[a,b]),a+b[1:])
        self.assertEqual(through_run(b,[a,b]),a+b[1:])
        self.assertEqual(through_run(a,[a,[(2,'b','08:11'),b[1]]]),a)
    def test_short_turn_and_unknown(self):
        stops=[['a','A'],['b','B'],['c','C'],['d','D']]
        self.assertEqual(itinerary(stops,'b','c'),{'stops':['A','B','C'],'stopIds':['a','b','c'],'current':1})
        for dest in ['z','b','a',None]:self.assertIsNone(itinerary(stops,'b',dest))
        self.assertIsNone(itinerary(stops,'z','c'))
