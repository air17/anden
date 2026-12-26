from contextlib import closing
from datetime import datetime
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

import renfe_timetable as t

NOW=datetime(2026,12,26,10,tzinfo=t.MADRID)
def stamp(day,hh,mm):
    return int(datetime(2026,12,day,hh,mm,tzinfo=t.MADRID).timestamp())
def make_index(index,first=15):
    with closing(sqlite3.connect(index)) as db:
        db.execute('CREATE TABLE timetable(trip,day,station,seq,arrival,departure,boarding,route,line,PRIMARY KEY(trip,day,seq)) WITHOUT ROWID')
        records=[('yesterday','20261225','C5',[('35702',stamp(25,23,59),1),('18000',stamp(26,0,first),1),('35609',stamp(26,0,25),0)]),
                 ('branch','20261226','C8a',[('70005',stamp(26,8,2),1),('18000',stamp(26,8,20),1),('17000',stamp(26,8,28),0)]),
                 ('otherbranch','20261226','C8b',[('18000',stamp(26,8,30),1),('17000',stamp(26,8,38),0)]),
                 ('future','20261227','C8a',[('70005',stamp(27,8,12),1),('17000',stamp(27,8,28),0)])]
        for trip,day,line,seq in records:
            for i,(sid,ts,boarding) in enumerate(seq):
                db.execute('insert into timetable values (?,?,?,?,?,?,?,?,?)',(trip,day,sid,i,ts,ts,boarding,'10T',line))
        db.commit()

class Timetable(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.index=Path(self.tmp.name)/'legs.db'
        make_index(self.index);self.service=t.ScheduledBoards(self.index,lambda:NOW)
    def html(self,lang='es',kind='station',obj='18000',arg=None):
        status,body=self.service.get(t.path(lang,kind,obj),arg)
        return status,body.decode()
    def test_calendar_and_destinations(self):
        status,html=self.html();self.assertEqual(status,200)
        for word in ('00:15','08:20','08:30','sábado','2026-12-26','/es/renfe/?station=18000','Renfe · GTFS','CC BY 4.0','no datos en tiempo real'):
            self.assertIn(word,html)
        for word in ('23:59','08:12','08:38','fetch('):
            self.assertNotIn(word,html)
        self.assertNotIn('noindex',html)
        status,h=self.html(obj='17000');self.assertEqual(status,200);self.assertIn(t.TEXT['es'][12],h);self.assertNotIn('08:28',h)
        self.assertEqual(self.html(obj='70001')[0],200)
        self.assertIn('08:02',self.html(obj='70001')[1]);self.assertIn('station=70001',self.html(obj='70001')[1])
    def test_line_index_and_family(self):
        _,h=self.html(kind='line',obj='C8')
        for s in ('C8a','C8b','08:02','08:30','/station/70001/','/station/17000/'):self.assertIn(s,h)
        self.assertNotIn('08:20',h) # not a departure from the origin
        _,h=self.html(kind='line',obj='C8a');self.assertNotIn('08:30',h)
        _,h=self.html(kind='index',obj='')
        self.assertGreaterEqual(h.count('/station/'),len(t.STATIONS))
        self.assertIn('Horario',h)
    def test_fixed_paths_and_locales(self):
        self.assertEqual(len(t.ALL_PATHS),len(t.LANGS)*(len(t.STATIONS)+len(t.LINES)+1))
        self.assertEqual(self.service.get('/api/guide/es/renfe/timetable/station/../../')[0],404)
        for lang in t.LANGS:
            p=t.path(lang,'station','18000')
            status,h=self.html(lang);self.assertEqual(status,200)
            self.assertIn(f'rel="canonical" href="{t.ORIGIN}{p}"',h)
            self.assertIn(t.TEXT[lang][4],h);self.assertIn(t.TEXT[lang][8],h)
            for ll in t.LANGS:self.assertIn(t.ORIGIN+t.path(ll,'station','18000'),h)
    def test_request_date_and_cache(self):
        with patch.object(t,'_read',wraps=t._read) as read:
            self.html();self.html('ru');self.html(kind='line',obj='C8')
            self.assertEqual(read.call_count,1)
            _,h=self.html(obj='70001',arg='2026-12-27')
            self.assertIn('08:12',h);self.assertNotIn('08:02',h)
            self.assertIn('noindex,follow',h);self.assertEqual(read.call_count,2)
            for bad in ('1999-01-01','2026-12-31','20261226','', '../', '2026-99-99'):
                self.assertEqual(self.html(arg=bad)[0],400)
            self.assertEqual(read.call_count,2)
    def test_missing_failed_and_atomically_replaced_index(self):
        self.assertIn('00:15',self.html()[1])
        new=self.index.with_name('other.db');make_index(new,22);os.replace(new,self.index)
        self.assertIn('00:22',self.html()[1]);self.assertNotIn('00:15',self.html()[1])
        self.index.unlink()
        for lang in t.LANGS:
            status,h=self.html(lang);self.assertEqual(status,503);self.assertIn(t.TEXT[lang][13],h)
            self.assertNotIn('00:15',h);self.assertIn('noindex',h)
        status,h=self.html(kind='index',obj='');self.assertEqual(status,200);self.assertIn('/station/18000/',h)
        self.index.write_bytes(b'bad sqlite');self.assertEqual(self.html()[0],503)
    def test_uncovered_date_never_exposes_prior_schedules(self):
        status,h=self.html(arg='2026-12-29');self.assertEqual(status,503);self.assertIn(t.TEXT['es'][13],h)
        self.assertNotIn('00:15',h)
