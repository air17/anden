"""Private usage-session storage contract (stdlib unittest)."""
import concurrent.futures
import os
from pathlib import Path
import sqlite3
import tempfile
import threading
import unittest
from unittest.mock import patch

from usage_log import UsageLog


class UsageLogTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / 'private' / 'usage.sqlite3'
        self.log = UsageLog(self.path)

    def rows(self):
        with sqlite3.connect(self.path) as connection:
            connection.row_factory = sqlite3.Row
            return [dict(row) for row in connection.execute('SELECT * FROM sessions ORDER BY id')]

    def test_first_last_and_request_count(self):
        session = self.log.record('192.0.2.1', 'browser', now=1000)
        self.assertEqual(self.log.record('192.0.2.1', 'browser', now=1100), session)
        row, = self.rows()
        self.assertEqual((row['first_seen'], row['last_seen'], row['request_count']), (1000, 1100, 2))
        self.assertEqual((row['ip'], row['user_agent']), ('192.0.2.1', 'browser'))

    def test_window_slides_from_last_request(self):
        ids = [self.log.record('ip', 'ua', now=now) for now in (1000, 1250, 1500)]
        self.assertEqual(len(set(ids)), 1)
        row, = self.rows()
        self.assertEqual((row['first_seen'], row['last_seen'], row['request_count']), (1000, 1500, 3))

    def test_exact_window_boundary_creates_new_session(self):
        first = self.log.record('ip', 'ua', now=1000)
        second = self.log.record('ip', 'ua', now=1300)
        self.assertNotEqual(first, second)
        self.assertEqual(len(self.rows()), 2)

    def test_custom_window(self):
        log = UsageLog(self.path, window_seconds=10)
        first = log.record('ip', 'ua', now=1000)
        self.assertEqual(first, log.record('ip', 'ua', now=1009))
        self.assertNotEqual(first, log.record('ip', 'ua', now=1019))

    def test_ip_and_user_agent_identify_device(self):
        ids = [self.log.record(ip, ua, now=1000) for ip, ua in
               [('ip1', 'ua1'), ('ip2', 'ua1'), ('ip1', 'ua2')]]
        self.assertEqual(len(set(ids)), 3)

    def test_metadata_updates_only_nonempty_allowed_fields(self):
        metadata = dict(language='es', language_mode='auto', station_id='410',
                        station_name='Almendrales', network='metro', ignored='never stored')
        session = self.log.record('ip', 'ua', metadata, now=1000)
        self.log.record('ip', 'ua', now=1001)
        self.log.record('ip', 'ua', {'language': '', 'station_name': None}, now=1002)
        row, = self.rows()
        for key in ('language', 'language_mode', 'station_id', 'station_name', 'network'):
            self.assertEqual(row[key], metadata[key])
        self.assertNotIn('ignored', row)
        self.assertEqual(session, self.log.record('ip', 'ua',
                         {'language': 'uk', 'language_mode': 'manual', 'station_name': 'Соль'}, now=1003))
        row, = self.rows()
        self.assertEqual((row['language'], row['language_mode'], row['station_name']), ('uk', 'manual', 'Соль'))
        self.assertEqual(row['station_id'], '410')

    def test_metadata_does_not_leak_into_new_session(self):
        self.log.record('ip', 'ua', {'language': 'es'}, now=1000)
        self.log.record('ip', 'ua', now=1300)
        self.assertIsNone(self.rows()[1]['language'])

    def test_parameterized_values(self):
        value = "x'); DROP TABLE sessions; --"
        self.log.record(value, value, {'station_name': value}, now=1000)
        row, = self.rows()
        self.assertEqual((row['ip'], row['user_agent'], row['station_name']), (value, value, value))

    def test_concurrent_threads_across_instances_have_no_duplicates(self):
        logs = [self.log, UsageLog(self.path)]
        barrier = threading.Barrier(16)
        def record(index):
            barrier.wait(timeout=10)
            return logs[index % 2].record('ip', 'ua', now=1000)
        with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
            ids = list(pool.map(record, range(16)))
        self.assertEqual(len(set(ids)), 1)
        row, = self.rows()
        self.assertEqual(row['request_count'], 16)

    def test_default_time_and_persistence(self):
        with patch('usage_log.time.time', return_value=1234.5):
            session = self.log.record('ip', 'ua')
        self.assertEqual(UsageLog(self.path).record('ip', 'ua', now=1235), session)
        self.assertEqual(self.rows()[0]['first_seen'], 1234.5)

    def test_permissions_schema_and_wal(self):
        self.assertEqual(os.stat(self.path.parent).st_mode & 0o777, 0o700)
        self.assertEqual(os.stat(self.path).st_mode & 0o777, 0o600)
        with sqlite3.connect(self.path) as connection:
            columns = connection.execute('PRAGMA table_info(sessions)').fetchall()
            self.assertEqual([column[1] for column in columns],
                ['id', 'ip', 'user_agent', 'first_seen', 'last_seen', 'request_count',
                 'language', 'language_mode', 'station_id', 'station_name', 'network'])
            self.assertEqual(connection.execute('PRAGMA journal_mode').fetchone()[0], 'wal')
            self.assertTrue(connection.execute('PRAGMA index_list(sessions)').fetchall())


if __name__ == '__main__':
    unittest.main()
