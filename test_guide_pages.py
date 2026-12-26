"""Public HTTP entry points, offline refresh, language links and local Madrid day boundaries."""
from datetime import datetime
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch
from urllib.request import urlopen, Request
from http.server import ThreadingHTTPServer
import xml.etree.ElementTree as ET
from aiohttp.test_utils import TestClient,TestServer
from async_api import create_app, Limiter
import guide_pages as g
import maintenance as m
from server import services, Handler

class Guide(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pages=g.render(*g.read_catalogues())
    def test_graph(self):
        tree=ET.parse(g.ROOT/'public/sitemap.xml')
        listed={x.text for x in tree.findall('.//{*}loc')}
        self.assertEqual(self.pages.keys(),g.ALL_PATHS)
        self.assertEqual(len(self.pages),6*(1+sum(map(len,g.GUIDES.values()))))
        for path,html in self.pages.items():
            locale=path.split('/')[3]
            suffix=path[len(g.PREFIX+locale+'/'):]
            self.assertIn(g.ORIGIN+path,listed)
            self.assertIn(f'rel="canonical" href="{g.ORIGIN}{path}"',html)
            self.assertIn(f'<html lang="{g.TAG.get(locale,locale)}"',html)
            for l in g.LANGS:self.assertIn(f'hreflang="{g.TAG.get(l,l)}" href="{g.ORIGIN}{g.PREFIX}{l}/{suffix}"',html)
            self.assertIn(f'href="/{locale}/about/"',html)
            self.assertNotIn('/api/arrivals',html)
            self.assertNotIn('fetch(',html)
        legazpi=self.pages[g.path('es','metro','legazpi')]
        for v in ['Legazpi','Usera','Almendrales','/es/metro/?station=539','/api/guide/es/metro/linea-3/','/api/guide/es/metro/linea-6/']:self.assertIn(v,legazpi)
        self.assertIn('/es/bus/?stop=6_785',self.pages[g.path('es','bus','emt-5703')])
        self.assertIn('ESTACIÓN DE ATOCHA',self.pages[g.path('es','bus','emt-5703')])
        self.assertIn('/api/guide/es/renfe/sol/',self.pages[g.path('es','metro','sol')])
        self.assertIn('/es/metro/?station=557',self.pages[g.path('es','metro','linea-3')])
    def test_retired_stop_is_gone_not_stale(self):
        rail,orders,bus=g.read_catalogues();del bus['6_785']
        pages=g.render(rail,orders,bus)
        for l in g.LANGS:
            key=g.path(l,'bus','emt-5703')
            self.assertIsNone(pages[key]);self.assertNotIn(key,pages[g.path(l)])
            self.assertIn('Cercanías',pages[g.path(l,'renfe','sol')])
        self.assertTrue(g.encode(pages))
    def test_schedule(self):
        for date,want in [('2026-03-29T06:59:00+00:00','2026-03-28T09:00+0100'),
                          ('2026-03-29T07:00:00+00:00','2026-03-29T09:00+0200'),
                          ('2026-10-25T07:59:00+00:00','2026-10-24T09:00+0200'),
                          ('2026-10-25T08:00:00+00:00','2026-10-25T09:00+0100')]:
            self.assertEqual(m.slot('guides',datetime.fromisoformat(date)).strftime('%Y-%m-%dT%H:%M%z'),want)
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            with patch.object(m,'REQUESTS',root),patch.dict(m.OUTPUT,guides=root/g.FILE),patch.object(m,'execute',return_value=False) as execute:
                now=datetime.now(m.MADRID);m.tick('guides',now);m.tick('guides',now)
                execute.assert_called_once_with('guides')
                self.assertTrue((root/'.last-guide-attempt').is_file())
                self.assertFalse((root/'.last-attempt').exists())
    def test_publish_reload_and_failed_refresh_preserves_previous(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);key=g.path('en','metro','sol')
            store=g.GuideStore(root)
            base=store.get(key)
            g.publish(root)
            first=(root/g.FILE).stat().st_ino
            self.assertEqual(store.get(key),base)
            g.publish(root);self.assertEqual((root/g.FILE).stat().st_ino,first)
            rail,orders,bus=g.read_catalogues()
            rail['metro']['627']['name']='Sol <test> & test'
            with patch.object(g,'read_catalogues',return_value=(rail,orders,bus)):
                g.publish(root)
            changed=store.get(key)
            self.assertIn(b'Sol &lt;test&gt; &amp; test',changed)
            (root/'catalogues.json').write_text('{}')
            with self.assertRaises((ValueError, KeyError)):g.publish(root)
            self.assertEqual(store.get(key),changed)
            (root/g.FILE).write_text('{"corrupt":true}')
            self.assertEqual(store.get(key),changed)
            self.assertEqual(g.GuideStore(root).get(key),base)
            self.assertIsNone(store.get('../../anything'))
    def test_legacy_http(self):
        with ThreadingHTTPServer(('127.0.0.1',0),Handler) as http:
            http.usage_log=None
            threading.Thread(target=http.serve_forever,daemon=True).start()
            try:
                url='http://127.0.0.1:%s/api/guide/fr/renfe/sol/'%http.server_port
                with urlopen(url) as r:self.assertIn('Cercanías Madrid',r.read().decode())
                with urlopen(Request(url,method='HEAD')) as r:
                    self.assertGreater(int(r.headers['Content-Length']),2000);self.assertEqual(r.read(),b'')
            finally:http.shutdown()

class GuideHTTP(unittest.IsolatedAsyncioTestCase):
    async def test_real_route_without_boards_or_operator_calls_and_isolated_limit(self):
        http=services()
        async with TestClient(TestServer(create_app(http))) as client:
            path=g.path('ru','metro','legazpi')
            allow=Limiter.allow
            with patch.object(Limiter,'allow',lambda limiter,key,now:allow(limiter,key,12345)), \
                 patch('async_api.Boards.get',side_effect=AssertionError('live request')):
                req=await client.get(path);self.assertEqual(req.status,200)
                self.assertIn('text/html',req.headers['Content-Type']);self.assertIn('public',req.headers['Cache-Control'])
                self.assertIn('Соседние станции',await req.text())
                head=await client.head(path);self.assertEqual(head.status,200);self.assertEqual(await head.read(),b'')
                self.assertEqual((await client.get('/api/guide/en/metro/not-a-guide/')).status,404)
                self.assertEqual((await client.get('/api/guide/es/metro/sol/index.html')).status,404)
                self.assertIn((await client.post(path)).status,(404,405))
                for _ in range(63):await client.head(path)
                self.assertEqual((await client.head(path)).status,429)
                self.assertEqual((await client.get('/api/stations')).status,200)
