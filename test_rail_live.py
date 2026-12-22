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
        self.vehicle: dict = dict(timestamp=self.now,position=dict(latitude=40.44,longitude=-3.69))
        points=[(40.46,-3.69),(40.44,-3.69),(40.42,-3.69)]
        self.db.execute('INSERT INTO tracks VALUES (1,?)',(json.dumps(rb.dirs.track_geometry(points,points)),))
        self.db.execute("INSERT INTO trip_track VALUES ('t',1)")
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

    def test_coordinates_override_renfe_codes(self):
        path = list(zip('abc','ABC'))
        points = [(40.46,-3.69),(40.44,-3.69),(40.42,-3.69)]
        track = rb.dirs.track_geometry(points,points)
        def locate(lat,lon=-3.69):
            v=dict(self.vehicle,position=dict(latitude=lat,longitude=lon))
            return rb.movement(v,self.now,path,'b',self.now,self.now,track)
        self.vehicle.update(stopId='c',currentStatus='STOPPED_AT')
        m=locate(40.445)
        self.assertEqual((m['stopId'],m['fromStopId'],m['status']),('b','a','IN_TRANSIT_TO'))
        self.assertAlmostEqual(m['progress'],.75,places=2)
        self.vehicle={'timestamp':self.now}
        self.assertEqual(locate(40.445),m)
        self.assertIsNone(locate(40.437))
        self.assertIsNone(locate(40.445,-3.4))
        self.assertIsNone(locate(float('nan')))
        self.assertIsNone(locate(None))
        self.assertEqual(locate(40.44)['status'],'STOPPED_AT')
        self.assertEqual(locate(40.443)['status'],'INCOMING_AT')

    def test_bend_and_reversed_shape(self):
        stations=[(40.44,-3.69),(40.42,-3.69)]
        curve=[stations[1],(40.43,-3.70),stations[0]]
        track=rb.dirs.track_geometry(stations,curve)
        position=dict(latitude=40.435,longitude=-3.695)
        m=rb.movement(dict(position=position),self.now,[('a','A'),('b','B')],
                      'b',self.now,self.now,track)
        self.assertAlmostEqual(m['progress'],.25,places=2)
        self.assertIsNone(rb.dirs.track_geometry(stations,[]))

    def test_priority_and_count(self):
        self.vehicle['position']['latitude']=40.45
        self.change['delay']=120
        train=dict(tripId='t',line='C1',platform='5',destination='Short',realtime=False,
                   scheduleAt=rb.iso(self.now-40),departureAt=rb.iso(self.now+30))
        def merged():
            return rb.combine(dict(arrivals=[train]),self.live())['arrivals'][0]
        row=merged()
        self.assertEqual(row['movement']['remaining'],1)
        self.assertEqual(row['prediction'],'estimated')
        self.assertEqual(row['departureAt'],rb.iso(self.now+80))
        self.assertEqual(row['destination'],'Short')
        self.assertEqual(row['platform'],'5')
        train['realtime']=True
        self.assertEqual(merged()['departureAt'],train['departureAt'])
        self.vehicle['position']['latitude']=40.44
        self.change['delay']=900
        self.assertTrue(merged()['movement']['here'])
        self.assertEqual(merged()['departureAt'],train['departureAt'])

    @patch('rail_backup.warm')
    def test_optional_failure(self, _warm):
        primary=dict(arrivals=[],routes=[],station=self.station,generatedAt=rb.iso(time.time()))
        with patch.object(rp,'_renfe_board',return_value=(primary,False)), \
             patch.object(rb,'optional_feeds',side_effect=TimeoutError) as feeds:
            self.assertIs(rp.fetch_arrivals({'id':'18000'}),primary)
            feeds.assert_called_once()

    def test_origin_preassignment_is_not_progress(self):
        self.vehicle['position']['latitude']=40.46
        self.db.execute('UPDATE timetable SET arrival=arrival+1200,departure=departure+1200')
        self.assertNotIn('movement',self.live()['arrivals'][0])

    def test_late_approach_survives_clock_and_forecast_changes(self):
        # Sol 27043: timetable 14:58, still 30m from the station at 15:04:46.
        start = self.now
        self.db.execute('UPDATE timetable SET arrival=arrival-255,departure=departure-255')
        for elapsed,lat,delay,expected in [(0,40.443,0,'INCOMING_AT'),
                                           (20,40.443,0,'INCOMING_AT'),
                                           (40,40.443,540,'INCOMING_AT'),
                                           (111,40.44027,0,'STOPPED_AT')]:
            self.now=start+elapsed
            self.vehicle.update(timestamp=self.now,position=dict(latitude=lat,longitude=-3.69))
            self.change['delay']=delay
            rows=rb.combine({'arrivals':[]},self.live())['arrivals']
            self.assertEqual([(r['tripId'],r['movement']['status']) for r in rows],[('t',expected)])
        self.now+=61
        self.assertFalse(self.live()['arrivals'])
        self.vehicle.update(timestamp=self.now,position=dict(latitude=40.437,longitude=-3.69))
        self.assertFalse(self.live()['arrivals'])

    def test_removed_trip_only(self):
        def result(listed=()):
            feeds=((self.now,{'t':self.change}),(self.now,{'t':self.vehicle}))
            with patch.object(rb.dirs,'enrich',return_value=[]):
                extra=rb.build(self.db,self.station,self.now,feeds,live=True,listed=set(listed))
            return rb.combine(dict(arrivals=[]),extra)
        self.vehicle['position']['latitude']=40.45
        self.assertFalse(self.live()['arrivals'])  # no confirmed primary response
        self.assertFalse(result(['t'])['arrivals'])  # still on raw board
        row,=result()['arrivals']
        self.assertTrue(row['positionOnly'] and row['delayed'])
        self.assertFalse(row['movement']['here'])
        self.change['delay']=120
        self.assertFalse(result()['arrivals'])
        self.change.clear()
        self.vehicle['position']['latitude']=40.44
        row,=result()['arrivals']
        self.assertFalse(row.get('delayed'))
        self.assertTrue(row['movement']['here'])
        self.vehicle['position']['latitude']=40.437
        self.assertFalse(result()['arrivals'])
        self.assertIn('t',result()['passedTrips'])
        self.assertNotIn('t',result(['t']).get('passedTrips',{}))
        self.now+=60
        self.assertNotIn('t',result().get('passedTrips',{}))
        self.assertFalse(result()['arrivals'])

    def test_only_confirmed_past_departure(self):
        for state in ('STOPPED_AT','INCOMING_AT'):
            self.vehicle['position']['latitude']=40.44 if state=='STOPPED_AT' else 40.443
            rows=rb.combine({'arrivals':[],'routes':[]},self.live())['arrivals']
            self.assertEqual(len(rows),1)
            self.assertEqual(rows[0]['movement']['status'],state)
            self.assertTrue(rows[0]['positionOnly'])
            self.assertIsNone(rows[0]['platform'])
        for change in (dict(position={}),dict(timestamp=self.now-80),dict(position=dict(latitude=40.45,longitude=-3.69)),
                       dict(trip={'startDate':'20261219'}),dict(trip={'routeId':'bad'})):
            with patch.dict(self.vehicle,change):
                self.assertFalse(self.live()['arrivals'])
        self.change['trip']={'scheduleRelationship':'CANCELED'}
        self.assertFalse(self.live()['arrivals'])
        self.change.clear()
        self.station['id']='c'
        self.vehicle['position']['latitude']=40.42
        self.assertFalse(self.live()['arrivals'])
