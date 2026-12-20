import io
import json
from datetime import datetime, timezone
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import compare_rail as rail

NOW = 1800000000


def stamp(offset):
    return datetime.fromtimestamp(NOW + offset, timezone.utc).isoformat()


def row(trip, seconds, real=True, prediction='estimated', active=True):
    return dict(tripId=trip, departureAt=stamp(seconds), realtime=real,
                prediction=prediction, active=active)


class Comparison(unittest.TestCase):
    def test_exact_join_and_shared_horizon(self):
        primary = [row('01', 60), row('01', 60), row('2', 300, False),
                   row('3', 900), row('4', 1800), row(None, 200), row('late', 2700)]
        backup = [row('1', 60), row('2', 239, prediction='schedule', active=False),
                  row('3', 960, prediction='realtime'), row('3', 960),
                  row('4', 1800, active=False), row('expired', -1)]
        buckets, notes = rail.compare(primary, backup, NOW)
        self.assertEqual(buckets['0-5']['missing'], 1)
        self.assertEqual(buckets['0-5']['extra'], 1)
        self.assertEqual(buckets['5-15']['abs_seconds'], 61)
        self.assertEqual(buckets['5-15']['within_60s'], 0)
        self.assertEqual(buckets['5-15']['timetable_inactive'], 1)
        self.assertEqual(buckets['15-30']['forecast_active'], 1)
        self.assertEqual(buckets['15-30']['forecast_realtime_within_60s'], 1)
        self.assertEqual(buckets['30-60']['forecast_inactive'], 1)
        self.assertEqual(buckets['30-60']['forecast_estimated_count'], 1)
        self.assertEqual(sum(b['matched'] for b in buckets.values()), 3)
        self.assertEqual(sum(b['missing'] for b in buckets.values()), 1)
        self.assertEqual(notes['renfe_unidentified'], 1)
        self.assertEqual(notes['backup_duplicate'], 1)


class CLI(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = Path(tmp.name) / 'shadow.db'
        self.clock = self.enterContext(patch.object(rail.time, 'time', return_value=NOW))
        self.primary = self.enterContext(patch.object(rail.renfe_provider, '_renfe_board'))
        self.primary.return_value = (dict(generatedAt=stamp(0), arrivals=[row('a', 450)]), True)
        from unittest.mock import Mock
        self.backup = Mock(return_value=dict(arrivals=[row('a', 420)]))
        self.enterContext(patch.dict('sys.modules', rail_backup=Mock(fetch=self.backup)))

    def cli(self, *args):
        with patch('sys.stdout', new_callable=io.StringIO) as out:
            rail.main(['--db', str(self.db), *args])
        return json.loads(out.getvalue())

    def test_persistent_window_and_read_only_report(self):
        self.assertEqual(self.cli('--report')['status'], 'not_started')
        self.assertFalse(self.db.exists())
        self.assertEqual(self.cli()['status'], 'sampled')
        self.assertEqual([c.args[0]['id'] for c in self.primary.call_args_list],
                         ['18000', '17000', '35609'])
        self.assertEqual(self.cli()['status'], 'duplicate')
        self.clock.return_value += 300
        self.assertEqual(self.cli()['status'], 'sampled')
        self.clock.return_value = NOW + 86400
        self.assertEqual(self.cli()['status'], 'stopped')
        report = self.cli('--report')
        self.assertEqual(report['samples'], 2)
        self.assertEqual(report['overall']['max_abs_seconds'], 30)
        self.assertEqual(report['stations']['17000']['max_abs_seconds'], 30)
        self.assertEqual(report['by_minutes']['5-15']['matched'], 3)
        self.assertEqual(report['by_minutes']['0-5']['mean_abs_seconds'], 30)
        self.assertEqual(report['stations']['17000']['matched'], 2)
        self.assertEqual(self.primary.call_count, 6)
        self.assertEqual(self.backup.call_count, 6)

    def test_station_change_keeps_shared_history(self):
        with patch.object(rail, 'STATIONS', ('18000', '17000', '35702')):
            self.cli()
        self.clock.return_value += 300
        self.cli()
        report = self.cli('--report')
        self.assertNotIn('35702', report['stations'])
        self.assertEqual(report['stations']['35609']['matched'], 1)
        self.assertEqual(report['stations']['18000']['matched'], 2)
        self.assertEqual(report['overall']['matched'], 5)

    def test_errors_are_not_missing_trips(self):
        self.primary.side_effect = [TimeoutError(),
                                    (dict(generatedAt=stamp(-301), arrivals=[row('a', 100)]), True),
                                    self.primary.return_value]
        self.backup.return_value = {'arrivals': []}
        self.cli()
        report = self.cli('--report')
        self.assertEqual(report['by_minutes'], {})
        self.assertEqual(report['notes']['18000']['renfe_error_TimeoutError'], 1)
        self.assertEqual(report['notes']['17000']['renfe_stale'], 1)
        self.assertEqual(report['notes']['35609']['backup_no_coverage'], 1)

    def test_deadline_during_fetch(self):
        def slow(station):
            self.clock.return_value += 86400
            return self.primary.return_value
        self.primary.side_effect = slow
        self.cli()
        self.backup.assert_not_called()
        self.assertEqual(self.primary.call_count, 1)

    def test_backup_error_and_empty_renfe(self):
        self.primary.side_effect = [(dict(arrivals=[]), False), self.primary.return_value,
                                    self.primary.return_value]
        self.backup.side_effect = [self.backup.return_value, ValueError('bad feed'),
                                   dict(arrivals=[row('b', 200)])]
        self.cli()
        report = self.cli('--report')
        self.assertEqual(report['notes']['18000']['renfe_no_coverage'], 1)
        self.assertEqual(report['notes']['17000']['backup_error_ValueError'], 1)
        self.assertEqual(report['notes']['35609']['no_exact_matches'], 1)
        self.assertEqual(report['stations']['18000']['extra'], 0)

    def test_coverage_error_and_overall_agreement(self):
        self.backup.side_effect = [RuntimeError('No coverage'), self.backup.return_value,
                                   dict(arrivals=[row('a', 530, active=False)])]
        self.cli()
        report = self.cli('--report')
        self.assertEqual(report['notes']['18000']['backup_no_coverage'], 1)
        self.assertEqual(report['overall']['forecast_active'], 1)
        self.assertEqual(report['overall']['forecast_inactive'], 1)
        self.assertEqual(report['overall']['within_60s_pct'], 50)
        self.assertEqual(report['overall']['forecast_estimated_mean_abs_seconds'], 55)
        self.assertEqual(report['overall']['missing'], 0)
        self.assertEqual(report['overall']['extra'], 0)

    def test_calendar_and_scheduled_only_backup(self):
        self.primary.return_value = (dict(generatedAt=stamp(0), arrivals=[row('a', 4500)]), True)
        self.backup.side_effect = [RuntimeError('No current service calendar'),
                                   dict(generatedAt=None, arrivals=[row('a', 4500, prediction='schedule', active=False)]),
                                   dict(arrivals=[])]
        self.cli()
        report = self.cli('--report')
        self.assertEqual(report['notes']['18000']['backup_no_coverage'], 1)
        self.assertEqual(report['notes']['17000']['backup_no_trip_updates'], 1)
        self.assertEqual(report['by_minutes']['60-120']['forecast_schedule_count'], 1)
