import sqlite3
import json
import time
import unittest
from datetime import datetime
from unittest.mock import patch
import rail_backup as rb
import renfe_provider as rp


class Live(unittest.TestCase):
    def setUp(self):
        self.now = int(datetime(2026,12,20,13,tzinfo=rb.MADRID).timestamp())
        self.db = sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        rb.dirs.create_index(self.db)
        self.station = dict(id='b',name='B')
        self.vehicle = dict(timestamp=self.now,stopId='b',currentStatus='STOPPED_AT')
        self.change = {}
        self.db.execute('INSERT INTO runs VALUES (?,?)',('t',json.dumps(list(zip('abc','ABC')))))
        for seq,stop in enumerate('abc'):
            t=self.now+(seq-1)*300-40
            self.db.execute('INSERT INTO timetable VALUES (?,?,?,?,?,?,?,?,?)',
                            ('t','20261220',stop,seq,t,t,seq<2,'route','C1'))

    def live(self):
        data=((self.now,{'t':self.change}),(self.now,{'t':self.vehicle}))
        with patch.object(rb.dirs,'enrich',return_value=[]):
            return rb.build(self.db,self.station,self.now,data,live=True)

    def test_priority_and_count(self):
        self.vehicle.update(stopId='a',currentStatus='IN_TRANSIT_TO')
        self.change['delay']=120
        train=dict(tripId='t',line='C1',platform='5',destination='Short',realtime=False,
                   scheduleAt=rb.iso(self.now-40),departureAt=rb.iso(self.now+30))
        def merged():
            return rb.combine(dict(arrivals=[train]),self.live())['arrivals'][0]
        row=merged()
        self.assertEqual(row['movement']['remaining'],2)
        self.assertEqual(row['prediction'],'estimated')
        self.assertEqual(row['departureAt'],rb.iso(self.now+80))
        self.assertEqual(row['destination'],'Short')
        self.assertEqual(row['platform'],'5')
        train['realtime']=True
        self.assertEqual(merged()['departureAt'],train['departureAt'])
        self.vehicle.update(stopId='b',currentStatus='STOPPED_AT')
        self.change['delay']=900
        self.assertNotIn('movement',merged())

    @patch('rail_backup.warm')
    def test_optional_failure(self, _warm):
        primary=dict(arrivals=[],routes=[],station=self.station)
        with patch.object(rp,'_renfe_board',return_value=(primary,False)), \
             patch.object(rb,'optional_feeds',side_effect=TimeoutError) as feeds:
            self.assertIs(rp.fetch_arrivals({'id':'18000'}),primary)
            feeds.assert_called_once()

    def test_origin_preassignment_is_not_progress(self):
        self.vehicle.update(stopId='a',currentStatus='STOPPED_AT')
        self.db.execute('UPDATE timetable SET arrival=arrival+1200,departure=departure+1200')
        self.assertNotIn('movement',self.live()['arrivals'][0])

    def test_only_confirmed_past_departure(self):
        for state in ('STOPPED_AT','INCOMING_AT'):
            self.vehicle['currentStatus']=state
            rows=rb.combine({'arrivals':[],'routes':[]},self.live())['arrivals']
            self.assertEqual(len(rows),1)
            self.assertEqual(rows[0]['movement']['status'],state)
            self.assertTrue(rows[0]['positionOnly'])
            self.assertIsNone(rows[0]['platform'])
        for change in (dict(stopId='c'),dict(timestamp=self.now-80),dict(currentStatus='IN_TRANSIT_TO'),
                       dict(trip={'startDate':'20261219'}),dict(trip={'routeId':'bad'})):
            with patch.dict(self.vehicle,change):
                self.assertFalse(self.live()['arrivals'])
        self.change['trip']={'scheduleRelationship':'CANCELED'}
        self.assertFalse(self.live()['arrivals'])
        self.change.clear()
        self.station['id']='c'
        self.vehicle['stopId']='c'
        self.assertFalse(self.live()['arrivals'])
