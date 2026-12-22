import json
import sqlite3
import time
import unittest
from contextlib import closing
from datetime import datetime, timezone
from unittest.mock import patch

import renfe_directions as dirs
import renfe_provider as rp


class Fallback(unittest.TestCase):
    station = dict(id='18000', name='Atocha')

    def test_schema(self):
        with closing(sqlite3.connect(':memory:')) as db:
            dirs.create_index(db)
            self.assertIn('arrival', [r[1] for r in db.execute('pragma table_info(timetable)')])

    def test_forecast(self):
        import rail_backup as rb
        stops = [('a', 100, 120), ('b', 200, 220), ('c', 300, 330)]
        def predict(*rows):
            return rb.predict(stops, 1, {'stopTimeUpdate': list(rows)})
        self.assertEqual(predict(), (220, 'schedule'))
        self.assertEqual(predict(dict(stopId='b', departure={'time':'242'})), (242,'realtime'))
        self.assertEqual(predict(dict(stopId='b', arrival={'time':'242'})), (262,'estimated'))
        self.assertEqual(predict(dict(stopId='a', arrival={'time':'185'})), (305,'estimated'))
        self.assertEqual(predict(dict(stopId='a', departure={'delay':0})), (220,'estimated'))
        self.assertEqual(predict(dict(stopId='c', arrival={'time':'325'})), (220,'schedule'))
        self.assertEqual(predict(dict(stopId='z', arrival={'time':'325'})), (220,'schedule'))
        self.assertIsNone(predict(dict(stopId='b', scheduleRelationship='SKIPPED')))
        self.assertEqual(predict(dict(stopId='a',arrival={'delay':120}),
                                 dict(stopId='b',scheduleRelationship='NO_DATA')), (220,'schedule'))

    def test_board_modes_and_identity(self):
        import rail_backup as rb
        now = int(time.time())
        day = datetime.fromtimestamp(now,rb.MADRID).strftime('%Y%m%d')
        db = sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        dirs.create_index(db)
        for trip in ['cancel','skip','gps','estimate','direct','other_day','expired']:
            path = [('a','Before'), ('18000','Atocha'), ('b','End')]
            db.execute('INSERT INTO runs VALUES (?,?)', (trip,json.dumps(path)))
            for i, (stop, _) in enumerate(path):
                db.execute('INSERT INTO timetable VALUES (?,?,?,?,?,?,?,?,?)',
                           (trip, day, stop, i, now+i*180, now+i*180+30, i<2, 'route','C1'))
        def change(**values):
            return dict(stopTimeUpdate=[dict(stopId='18000', **values)])
        updates = dict(cancel=dict(trip=dict(scheduleRelationship='CANCELED')),
                       skip=change(scheduleRelationship='SKIPPED'),
                       estimate=change(arrival={'delay':32}), direct=change(departure={'time':now+277}),
                       other_day=dict(trip={'startDate':'19991231'},delay=5),
                       expired=change(departure={'time':now-1}))
        vehicles = {'gps':{'vehicle':{'id':'123','label':'C1-123-PLATF.(9)'}}}
        with patch.object(dirs,'enrich',return_value=[]):
            board = rb.build(db,self.station,now,((now,updates),(now,vehicles)))
            timetable = rb.build(db,self.station,now,((None,{}),(None,{})))
        rows = {r['tripId']:r for r in board['arrivals']}
        self.assertEqual(set(rows), {'gps','estimate','direct','other_day'})
        self.assertEqual(rows['direct']['prediction'],'realtime')
        self.assertTrue(rows['direct']['realtime'])
        self.assertEqual(rows['estimate']['departureAt'],rb.iso(now+242))
        self.assertFalse(rows['estimate']['realtime'])
        self.assertEqual(rows['gps']['prediction'],'schedule')
        self.assertTrue(rows['gps']['active'])
        self.assertIsNone(rows['gps']['platform'])
        self.assertFalse(rows['other_day']['active'])
        self.assertIsNone(timetable['generatedAt'])
        self.assertTrue(all(r['prediction']=='schedule' for r in timetable['arrivals']))

    def test_stale_feed_shared_refresh(self):
        import rail_backup as rb
        from concurrent.futures import ThreadPoolExecutor
        now = int(time.time())
        data = dict(header=dict(timestamp=now),entity=[dict(vehicle=dict(trip={'tripId':'a'},timestamp=now-300))])
        self.assertEqual(rb.index_feed(data,'vehicle',now),(now,{}))
        self.assertEqual(rb.index_feed(data,'vehicle',now+121),(None,{}))
        with patch.object(rb,'_snapshot',None), patch.object(rb,'download',return_value=(now,{})) as fetch:
            with ThreadPoolExecutor(5) as pool:
                list(pool.map(lambda _:rb.feeds(),range(10)))
            self.assertEqual(fetch.call_count,2)

    @patch('rail_backup.warm')
    def test_failover(self, _warm):
        with patch.object(rp,'_renfe_board',side_effect=rp.RenfeUpstreamError()), \
                patch('rail_backup.fetch',return_value={'backup':True}):
            self.assertEqual(rp.fetch_arrivals(self.station)['backupReason'],'unavailable')
        old = {'generatedAt':'2020-01-01T00:00:00+01:00'}
        with patch.object(rp,'_renfe_board',return_value=(old,True)), \
                patch('rail_backup.fetch',return_value={'backup':True}):
            self.assertEqual(rp.fetch_arrivals(self.station)['backupReason'],'outdated')
        empty = dict(old, arrivals=[])
        at = datetime.fromisoformat(old['generatedAt']).timestamp()
        with patch.object(rp,'_renfe_board',return_value=(empty,False)), \
                patch('rail_backup.fetch',return_value={'backup':True}) as reserve, \
                patch.object(rp.time,'time',return_value=at+300) as clock:
            self.assertIs(rp.fetch_arrivals(self.station),empty)
            reserve.assert_not_called()
            clock.return_value=at+301
            self.assertEqual(rp.fetch_arrivals(self.station)['backupReason'],'outdated')
            reserve.assert_called_once_with(self.station)
