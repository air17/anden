import unittest
from datetime import datetime
from renfe_directions import orientation, lookup, create_index
import sqlite3

class Directions(unittest.TestCase):
    def test_corridors(self):
        for destination in ('35012','35010','37001'):
            self.assertEqual(orientation('C5',['18000','18003','35702',destination]),'right')
        self.assertEqual(orientation('C5',['35702','18003','18000','35609']),'left')
        self.assertEqual(orientation('C7',['18001','18000','18003']),'right')
        self.assertEqual(orientation('C7',['70002','18000','18001']),'left')
        self.assertEqual(orientation('C4b',['60100','18000','18101']),'left')
        self.assertIsNone(orientation('C5',['18000','99999']))
        self.assertIsNone(orientation('C5',['18000','18003','18000']))

    def test_exact_trip_only(self):
        db=sqlite3.connect(':memory:');self.addCleanup(db.close);create_index(db)
        db.execute("INSERT INTO legs VALUES ('trip','route','C5','18000','2026-12-17T00:12','right','Méndez Álvaro')")
        args=['trip','route','C5','18000',datetime(2026,12,17,0,12)]
        self.assertEqual(lookup(db,*args),{'direction':'right','nextStop':'Méndez Álvaro'})
        for i in range(len(args)):
            bad=args.copy();bad[i]='unknown' if i<4 else datetime(2026,12,16,0,12)
            self.assertEqual(lookup(db,*bad),{})
