"""The interval directory describes published *planned* service, never stop ETAs."""
import csv
from datetime import date, timedelta
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import xml.etree.ElementTree as ET
from zipfile import ZipFile
import bus_intervals as b
import bus_interval_pages as w

BASE=date(2026,12,25)  # Friday, with a special holiday service in our fixture.
def sample(path,mode):
    tables={
     'routes':[['route_id','route_short_name','route_long_name','route_type'],['r','001','Central <A> & East','3'],['unused','U','Not operating','3']],
     'trips':[['route_id','service_id','trip_id','trip_headsign','direction_id','shape_id'],['r','week','a','East','0','main'],['r','week','b','East','0','main'],['r','week','c','East','0','main'],['r','week','v','North','1','branch'],['r','holiday','h','East','0','main']],
     'stops':[['stop_id','stop_name'],['o','Origin'],['x','Middle'],['z','East']],
     'calendar':[['service_id',*b.WK,'start_date','end_date'],['week',1,1,1,1,1,0,0,'20261201','20270131']],
     'calendar_dates':[['service_id','date','exception_type'],['week','20261225',2],['holiday','20261225',1]],
     'stop_times':[['trip_id','stop_sequence','departure_time','stop_id','pickup_type'],['a',2,'08:50:00','x',0],['a',0,'07:59:00','x',1],['a',1,'08:00:00','o',0],['b',1,'08:15:00','o',0],['c',1,'08:45:00','o',0],['v',1,'08:07:00','o',0],['h',1,'25:10:00','o',0]],
     'frequencies':[['trip_id','start_time','end_time','headway_secs']]}
    if mode=='emt':
        tables['frequencies'] += [['a','08:00:00','08:59:59',900],['b','08:00:00','08:59:59',900],['c','09:00:00','09:59:59',900]]
    with ZipFile(path,'w') as archive:
        for name,rows in tables.items():
            f=io.StringIO();csv.writer(f).writerows(rows);archive.writestr(name+'.txt',f.getvalue())


class BusIntervals(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)
        self.local={n:self.root/(n+'.zip') for n in b.SOURCES}
        for n,p in self.local.items():sample(p,n)
        self.snapshot=b.refresh(self.root,self.local,BASE,minimum={})
        self.store=w.IntervalStore(self.root,self.root/'no-seed')
    def profiles(self,n,at):
        row=self.snapshot['networks'][n]['routes']['001']
        i=(at-BASE).days
        return [v for m,vs in row[2] if int(m,16)&(1<<i) for v in vs]

    def test_explicit_frequency_windows_are_not_summed_for_duplicate_emt_templates(self):
        mon=BASE+timedelta(days=3); data=self.profiles('emt',mon)
        east=next(row for row in data if row[1]=='East')
        self.assertEqual(east[0],'Origin')
        self.assertEqual(east[3],[[8*3600,10*3600-1,900]])
        self.assertEqual(east[4],[])
        self.assertIn('North',[r[1] for r in data])
    def test_computed_departure_gaps_exclude_other_branches_and_honor_calendar_exceptions(self):
        fri=self.profiles('regional',BASE)
        self.assertEqual(len(fri),1);self.assertEqual(fri[0][4][0],[90600,90600,1,0,0])
        self.assertEqual(self.profiles('regional',BASE+timedelta(days=1)),[])
        mon=self.profiles('regional',BASE+timedelta(days=3))
        east=next(r for r in mon if r[1]=='East')
        self.assertEqual(east[4][0],[8*3600,8*3600+45*60,3,900,1800])
        self.assertEqual(east[0],'Origin')
    def test_localized_html_and_index_current_routes_only(self):
        for l in w.LANGS:
            index=w.address(l); status,ct,html=self.store.response(index,BASE)
            self.assertEqual((status,ct),(200,'text/html'))
            for n in b.SOURCES:
                u=w.address(l,n,'001');self.assertIn(u.encode(),html)
                status,ct,data=self.store.response(u,BASE);s=data.decode()
                self.assertEqual((status,ct),(200,'text/html'))
                self.assertIn('rel="canonical" href="'+w.ORIGIN+u+'"',s)
                self.assertIn('Central &lt;A&gt; &amp; East',s)
                self.assertIn(f'href="/{l}/bus/"',s);self.assertIn(w.COPY[l][6],s)
                self.assertIn(w.COPY[l][14],s);self.assertIn('2026-12-28',s)
                self.assertIn('Powered by',s);self.assertIn('href="https://',s)
                self.assertIn('hreflang="x-default"',s);self.assertIn('hreflang="zh-Hans"',s)
                self.assertNotIn('?stop=',s);self.assertNotIn('/api/bus/arrivals',s)
                self.assertNotIn('fetch(',s);self.assertEqual(self.store.response(w.address(l,n,'u'),BASE)[0],404)
        status,ct,xml=self.store.response(w.SITEMAP,BASE)
        paths=[p.text for p in ET.fromstring(xml).findall('.//{*}loc')]
        self.assertEqual((ct,status,len(set(paths))),('application/xml',200,18))
        self.assertTrue(all('unused' not in p and not p.endswith('/u/') for p in paths))
        self.assertFalse(w.is_interval_path('/api/bus/arrivals?stop=6_78'))
    def test_expiry_validation_and_last_good(self):
        p=w.address('en','regional','001')
        ok=self.store.response(p,BASE);self.assertEqual(ok[0],200)
        with patch.object(b,'compile_network',side_effect=ValueError('broken source')):
            with self.assertRaises(ValueError):b.refresh(self.root,self.local,BASE)
        self.assertEqual(self.store.response(p,BASE),ok)
        (self.root/b.FILE).write_bytes(b'broken')
        self.assertEqual(self.store.response(p,BASE),ok)
        expired=self.store.response(p,BASE+timedelta(days=b.DAYS))
        self.assertEqual(expired[0],503);self.assertIn(b'noindex',expired[2]);self.assertNotIn('15–30 min'.encode(),expired[2])
    def test_real_bundled_seed_catalogue(self):
        s=w.IntervalStore(self.root/'none')
        base,nets=s.snapshot()
        self.assertGreaterEqual(sum(bool(x[2]) for x in nets['emt']['routes'].values()),160)
        self.assertGreaterEqual(sum(bool(x[2]) for x in nets['regional']['routes'].values()),230)
        for l in w.LANGS:
            status,typ,value=s.response(w.address(l,'regional','421'),base)
            self.assertEqual((status,typ),(200,'text/html'));self.assertIn(b'MADRID',value.upper());self.assertNotIn(b'?stop=',value)
        _,_,xml=s.response(w.SITEMAP,base)
        self.assertEqual(len(ET.fromstring(xml)),6*(1+sum(sum(bool(x[2]) for x in v['routes'].values()) for v in nets.values())))
