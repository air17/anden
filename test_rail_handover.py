import json
import sqlite3
import unittest
from datetime import datetime
from unittest.mock import patch

import rail_backup as rb
import renfe_directions as dirs


class Handover(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        dirs.create_index(self.db)
        self.now = int(datetime(2026,12,20,13,0,tzinfo=rb.MADRID).timestamp())
        self.seqs = {'in': [(1,'s','12:55:00'),(2,'hub','13:15:00')],
                     'out': [(2,'hub','13:15:00'),(3,'end','14:00:00')]}
        self.trips = {'in':('r1','sun','train'), 'out':('r2','sun','train')}
        self.routes = {'r1':'C2','r2':'C8b'}

    def links(self):
        return dirs.handovers(self.seqs, self.trips, self.routes)

    def test_strict_matching(self):
        self.assertEqual(self.links(), {'in':'out'})
        for other in [('r1','sun','train'),('r2','sat','train'),('r2','sun','other')]:
            with self.subTest(other=other), patch.dict(self.trips, out=other):
                self.assertEqual(self.links(),{})
        with patch.dict(self.trips,other=self.trips['out']), patch.dict(self.seqs,other=self.seqs['out']):
            self.assertEqual(self.links(),{})
        for stop in [(4,'hub','13:15:00'),(2,'hub','13:16:00'),(2,'z','13:15:00')]:
            with patch.dict(self.seqs,out=[stop,self.seqs['out'][1]]):
                self.assertEqual(self.links(),{})

    def board(self, updates=None):
        with patch.object(dirs,'enrich',return_value=[]), patch('requests.get',side_effect=AssertionError('network')):
            return rb.build(self.db,dict(id='hub',name='Hub'),self.now,((self.now,updates or {}),(None,{})))['arrivals']

    def test_verified_pair_only(self):
        for trip in ['in','out','terminal']:
            route,line = ('r2','C8b') if trip=='out' else ('r1','C2')
            path = [('s','Start'),('hub','Hub'),('end','End'),('more','Beyond')]
            self.db.execute('INSERT INTO runs VALUES (?,?)',(trip,json.dumps(path)))
            for seq,sid,clock in self.seqs.get(trip,self.seqs['in']):
                dep = self.now + {1:-300,2:900,3:3600}[seq]
                self.db.execute('INSERT INTO timetable VALUES (?,?,?,?,?,?,?,?,?)',
                                (trip,'20261220',sid,seq,dep-60,dep,seq==1 or trip=='out' and seq==2,route,line))
        self.assertEqual([x['tripId'] for x in self.board()],['out'])
        self.db.execute("INSERT INTO handovers VALUES ('in','out')")
        byid = {r['tripId']:r for r in self.board({'in':{'stopTimeUpdate':[{'stopId':'s','arrival':{'delay':130}}]}})}
        self.assertEqual(set(byid), {'in','out'})
        self.assertEqual(byid['in']['destination'],'End')
        self.assertEqual(byid['out']['destination'],'Beyond')
        self.assertEqual(byid['in']['prediction'],'estimated')
        self.assertEqual(byid['in']['departureAt'],rb.iso(self.now+970))
        self.assertEqual(byid['in']['scheduleAt'],rb.iso(self.now+900))
        self.assertEqual(byid['out']['departureAt'],rb.iso(self.now+900))
        for change, expected, kind in [({'arrival':{'time':self.now+851}},851,'estimated'),
                                       ({'departure':{'time':self.now+980}},980,'realtime')]:
            rows = self.board({'in':{'stopTimeUpdate':[dict(stopId='hub',**change)]}})
            row = next(r for r in rows if r['tripId']=='in')
            self.assertEqual((row['departureAt'],row['prediction']),(rb.iso(self.now+expected),kind))
        self.assertFalse(byid['out']['realtime'])
        self.assertFalse(self.board({'out':{'trip':{'scheduleRelationship':'CANCELED'}}}))
        self.assertFalse(self.board({'out':{'stopTimeUpdate':[{'stopId':'hub','scheduleRelationship':'SKIPPED'}]}}))
        self.db.execute("UPDATE timetable SET boarding=0 WHERE trip='out'")
        self.assertFalse(self.board())
        self.db.execute('DROP TABLE handovers')
        self.db.execute("UPDATE timetable SET boarding=1 WHERE trip='out' AND station='hub'")
        self.assertEqual([x['tripId'] for x in self.board()],['out'])
