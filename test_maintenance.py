import os
import tempfile
import unittest
from pathlib import Path
from datetime import datetime
from unittest.mock import patch
import maintenance as m


class Maintenance(unittest.TestCase):
    def test_schedule(self):
        for date, expected in [('2026-03-30T02:14:00+00:00','2026-03-23T04:15'),
                               ('2026-03-30T02:15:00+00:00','2026-03-30T04:15'),
                               ('2026-12-22T06:14:00+00:00','2026-12-21T15:15'),
                               ('2026-12-22T06:15:00+00:00','2026-12-22T07:15')]:
            job = 'catalogues' if '03-30' in date else 'gtfs'
            self.assertEqual(m.slot(job, datetime.fromisoformat(date)).isoformat()[:16], expected)

    def test_manual_restart_and_failure_backoff(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            target = root/'legs.db'
            target.touch()
            now = datetime.now(m.MADRID)
            with patch.object(m,'REQUESTS',root), patch.dict(m.OUTPUT,gtfs=target), patch.object(m,'execute',return_value=False) as execute:
                m.tick('gtfs',now)
                execute.assert_not_called()
                (root/'refresh-gtfs').write_text('refresh')
                m.tick('gtfs',now)
                m.tick('gtfs',now)
                self.assertEqual(execute.call_count,1)
                req = root/'refresh-gtfs'
                os.utime(req, (now.timestamp()+1, now.timestamp()+1))
                execute.return_value=True
                m.tick('gtfs',now)
                m.tick('gtfs',now)
                self.assertEqual(execute.call_count,2)

    def test_bus_schedule_and_separate_manual_marker(self):
        self.assertEqual(m.slot('bus_catalogues',datetime.fromisoformat('2026-12-28T03:44:00+00:00')).isoformat()[:16],'2026-12-21T04:45')
        self.assertEqual(m.slot('bus_catalogues',datetime.fromisoformat('2026-12-28T03:45:00+00:00')).isoformat()[:16],'2026-12-28T04:45')
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);target=root/'bus-catalogue-status.json';target.touch();rail=root/'.last-attempt';rail.write_text('rail')
            now=datetime.now(m.MADRID)
            with patch.object(m,'REQUESTS',root),patch.dict(m.OUTPUT,bus_catalogues=target),patch.object(m,'execute',return_value=False) as execute:
                m.tick('bus_catalogues',now);execute.assert_not_called()
                (root/'refresh-bus_catalogues').write_text('refresh')
                m.tick('bus_catalogues',now);m.tick('bus_catalogues',now)
                execute.assert_called_once_with('bus_catalogues')
                self.assertEqual(rail.read_text(),'rail')
                self.assertTrue((root/'.last-bus-attempt').exists())
