from datetime import datetime,timedelta
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import sqlite3

import renfe_planned_cache as p
import renfe_timetable as t
import maintenance as m
from test_renfe_timetable import make_index,NOW

class PlannedCacheTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)
        self.index=self.root/'legs.db';make_index(self.index)
        self.day=NOW.date()
    def test_roundtrip_exact_service_days(self):
        blob=p.encode_index(self.index,self.day);base,facts=p.decode(blob)
        self.assertEqual(base,self.day)
        original=t._read(self.index,self.day)
        self.assertEqual(original[:3],facts[self.day][:3])
        self.assertIn(self.day+timedelta(days=1),facts)
        self.assertNotIn(self.day+timedelta(days=2),facts)
        self.assertIn(('C8a','17000'),facts[self.day][0]['70001'])
    def test_seed_fallback_available_during_real_edition(self):
        cache=p.PlannedCache(self.root/'none')
        base,rows=p.decode(p.SEED.read_bytes())
        self.assertEqual(len(rows),4)
        self.assertGreaterEqual(len(cache.facts(base)[0]),90)
        with patch.object(t,'INDEX',self.root/'missing.db'),patch.object(p,'PlannedCache',return_value=cache):
            renderer=t.ScheduledBoards(clock=lambda:datetime.combine(base,datetime.min.time(),p.MADRID))
            for lang in t.LANGS:
                status,body=renderer.get(t.path(lang,'station','18000'))
                self.assertEqual(status,200)
                self.assertIn(('?station=18000').encode(),body)
                self.assertIn(base.isoformat().encode(),body);self.assertNotIn(b'noindex',body)
        self.assertIsNone(cache.facts(base+timedelta(days=4)))
    def test_partial_and_corrupt_cache_does_not_replace_valid(self):
        target=self.root/p.FILE;target.write_bytes(p.encode_index(self.index,self.day))
        cache=p.PlannedCache(self.root,self.root/'no-seed')
        good=cache.facts(self.day)
        target.write_bytes(b'bad gzip')
        self.assertEqual(cache.facts(self.day),good)
        self.assertIsNone(cache.facts(self.day+timedelta(days=3)))
        with self.assertRaises((ValueError,OSError)):p.decode(b'broken')
    def test_live_database_preferred(self):
        class FailIfUsed:
            def signature(self):return None
            def facts(self,day):raise AssertionError('live data available')
        with patch.object(t,'INDEX',self.index),patch.object(p,'PlannedCache',return_value=FailIfUsed()):
            renderer=t.ScheduledBoards(clock=lambda:NOW)
            self.assertEqual(renderer.get(t.path('es','station','18000'))[0],200)
    def test_daily_slot_and_reuse(self):
        # Extend the synthetic timetable with two extra valid dates solely to
        # exercise the happy-path reuse; no external request in this unit test.
        with sqlite3.connect(self.index) as db:
            prior=db.execute("select trip,day,station,seq,arrival,departure,boarding,route,line from timetable where day='20261227'").fetchall()
            for delta in (1,2):
                new=(self.day+timedelta(days=1+delta)).strftime('%Y%m%d')
                for trip,day,sid,seq,arr,dep,b,route,line in prior:
                    db.execute('INSERT INTO timetable VALUES (?,?,?,?,?,?,?,?,?)',(trip,new,sid,seq,arr+delta*86400,dep+delta*86400,b,route,line))
        with patch.object(p.requests,'get',side_effect=AssertionError('must reuse')):
            p.refresh(self.root,self.index,self.day)
        self.assertTrue((self.root/p.FILE).exists())
        self.assertEqual(m.slot('rail_plans',NOW).isoformat()[:16],'2026-12-26T09:00')
