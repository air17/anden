"""Public schedule routing remains distinct from the ordinary arrival API."""
import tempfile
from pathlib import Path
from unittest import IsolatedAsyncioTestCase, TestCase
from unittest.mock import patch
from datetime import datetime
import xml.etree.ElementTree as ET

from aiohttp.test_utils import TestClient,TestServer
from async_api import create_app
from server import services
from renfe_timetable import ScheduledBoards, path
from bus_interval_pages import IntervalStore, SITEMAP, address
from test_renfe_timetable import NOW,make_index
import maintenance as m

class ScheduleRoutes(IsolatedAsyncioTestCase):
    async def test_real_html_routes_no_upstream_and_sitemap(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);index=root/'legs.db';make_index(index)
            schedules=ScheduledBoards(index,lambda:NOW)
            real=IntervalStore(root)
            # Fixed date within the actual committed operator seed, independent
            # of when a future CI run exercises this unchanged snapshot.
            base=real.snapshot()[0]
            class Bus:
                def response(self,p):return real.response(p,today=base)
            with patch('renfe_timetable.ScheduledBoards',return_value=schedules),patch('bus_interval_pages.IntervalStore',return_value=Bus()):
                app=create_app(services())
            async with TestClient(TestServer(app)) as client:
                for p in (path('es'),path('ru','station','18000'),path('fr','line','C8'),address('es'),address('ru','regional','421')):
                    r=await client.get(p);self.assertEqual(r.status,200,p)
                    self.assertIn('text/html',r.headers['Content-Type']);body=await r.text()
                    self.assertIn('rel="canonical" href="https://anden.air17.eu.org'+p+'"',body)
                    self.assertNotIn('fetch(',body)
                    h=await client.head(p);self.assertEqual(h.status,200);self.assertEqual(await h.read(),b'')
                xml=await client.get(SITEMAP);self.assertEqual(xml.status,200)
                self.assertIn('application/xml',xml.headers['Content-Type'])
                urls=ET.fromstring(await xml.read()).findall('.//{*}loc')
                self.assertGreater(len(urls),3000)
                c=await client.get(path('en','station','18000')+'?date=2026-12-27');self.assertEqual(c.status,200)
                self.assertIn('noindex,follow',await c.text())
                c=await client.get(path('en','station','18000')+'?date=2026-12-27&date=2026-12-28')
                self.assertEqual(c.status,400)
                self.assertEqual((await client.get(address('es','regional','thisdoesnotexist'))).status,404)
                self.assertEqual((await client.get('/api/stations')).status,200)

class IntervalMaintenance(TestCase):
    def test_weekly_slot_distinct_from_catalogue(self):
        after=datetime.fromisoformat('2026-12-28T04:15:00+00:00')
        self.assertEqual(m.slot('bus_intervals',after).isoformat()[:16],'2026-12-28T05:15')
        before=datetime.fromisoformat('2026-12-28T04:14:00+00:00')
        self.assertEqual(m.slot('bus_intervals',before).isoformat()[:16],'2026-12-21T05:15')
        self.assertNotEqual(m.OUTPUT['bus_intervals'],m.OUTPUT['bus_catalogues'])
