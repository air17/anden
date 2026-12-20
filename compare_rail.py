"""One five-minute slot per invocation; use a new SQLite path for a new 24h run."""
import argparse
from collections import Counter, defaultdict
from contextlib import closing
from datetime import datetime
import json
from pathlib import Path
import sqlite3
import time

import renfe_provider

STATIONS = ('18000', '17000', '35609')
CATALOGUE = Path(__file__).with_name('data') / 'renfe-stations.json'
BANDS = (5, 15, 30, 60, 120)


def epoch(value):
    dt = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if dt.tzinfo is None:
        raise ValueError('Missing timezone')
    return dt.timestamp()


def index(rows, source, now, notes):
    trips = {}
    for row in rows:
        trip = row.get('tripId')
        if not isinstance(trip, str) or not trip.strip():
            notes[source + '_unidentified'] += 1
            continue
        at = epoch(row['departureAt'])
        if at < now:
            continue
        if trip in trips:
            notes[source + '_duplicate'] += 1
            if at >= trips[trip][0]:
                continue
        trips[trip] = at, row
    if not trips:
        notes[source + '_no_coverage'] += 1
    return trips


def compare(primary, backup, now):
    notes = Counter()
    buckets = defaultdict(Counter)
    left = index(primary, 'renfe', now, notes)
    right = index(backup, 'backup', now, notes)
    if not left or not right:
        return buckets, notes
    # A sparse board has no explicit end timestamp. Bound unpaired counts
    # conservatively, but never turn a timing disagreement into a missing trip.
    end = min(max(at for at, _ in board.values()) for board in (left, right))
    for trip in left.keys() | right.keys():
        at, row = (left if trip in left else right)[trip]
        if at - now >= BANDS[-1] * 60:
            continue
        paired = trip in left and trip in right
        if not paired and at > end:
            continue
        low = 0
        for high in BANDS:
            if at - now < high * 60:
                break
            low = high
        counts = buckets[f'{low}-{high}']
        if not paired:
            counts['missing' if trip in left else 'extra'] += 1
            continue
        other_at, other = right[trip]
        delta = abs(at - other_at)
        kind = 'forecast' if row['realtime'] else 'timetable'
        activity = 'active' if other['active'] else 'inactive'
        counts[kind + '_' + activity] += 1
        counts['matched'] += 1
        prefix = kind + '_' + other['prediction'] + '_'
        counts[prefix + 'count'] += 1
        for key in ('', prefix):
            counts[key + 'abs_seconds'] += delta
            counts[key + 'max_abs_seconds'] = max(counts[key + 'max_abs_seconds'], delta)
            counts[key + 'within_60s'] += int(delta <= 60)
    if not buckets:
        notes['no_coverage_in_window'] += 1
    elif not any(b['matched'] for b in buckets.values()):
        notes['no_exact_matches'] += 1
    return buckets, notes


def observe(station, deadline):
    if time.time() >= deadline:
        return {}, {'deadline': 1}
    source = 'renfe'
    try:
        primary, had_predictions = renfe_provider._renfe_board(station)
        if time.time() >= deadline:
            return {}, {'deadline': 1}
        if had_predictions and time.time() - epoch(primary['generatedAt']) > 300:
            return {}, {'renfe_stale': 1}
        source = 'backup'
        import rail_backup
        backup = rail_backup.fetch(station)
        now = time.time()
        if now >= deadline:
            return {}, {'deadline': 1}
        source = 'comparison'
        buckets, notes = compare(primary['arrivals'], backup['arrivals'], now)
        if 'generatedAt' in backup and not backup['generatedAt']:
            notes['backup_no_trip_updates'] += 1
        return buckets, notes
    except Exception as exc:
        # Isolate station failures; do not persist response bodies or URLs.
        if (str(exc) == 'No current service calendar' or 'no coverage' in str(exc).casefold()
                or type(exc).__name__ == 'NoCoverage'):
            return {}, {source + '_no_coverage': 1}
        return {}, {source + '_error_' + type(exc).__name__: 1}


def sample(path):
    stations = {s['id']: s for s in json.loads(CATALOGUE.read_text())['stations']}
    with closing(sqlite3.connect(path)) as db:
        # Reserve before network IO. A killed worker leaves an identifiable gap,
        # not a second opportunity to send duplicate requests.
        with db:
            db.execute('BEGIN IMMEDIATE')
            db.execute('CREATE TABLE IF NOT EXISTS samples '
                       '(slot INTEGER PRIMARY KEY, started REAL NOT NULL, results TEXT)')
            now = time.time()
            start = db.execute('SELECT min(started) FROM samples').fetchone()[0]
            if start is None:
                start = now
            deadline = start + 86400
            if now >= deadline:
                return {'status': 'stopped', 'stop_at': deadline}
            slot = int(now // 300)
            if now < start or not db.execute(
                    'INSERT OR IGNORE INTO samples(slot,started) VALUES (?,?)', (slot, now)).rowcount:
                return {'status': 'duplicate'}
        results = {sid: observe(stations[sid], deadline) for sid in STATIONS}
        with db:
            db.execute('UPDATE samples SET results=? WHERE slot=?',
                       (json.dumps(results, separators=(',', ':')), slot))
        return {'status': 'sampled', 'stop_at': deadline,
                'notes': {sid: notes for sid, (_, notes) in results.items()}}


def summarize(counts):
    result = dict.fromkeys(('matched', 'missing', 'extra', 'forecast_active',
                            'forecast_inactive', 'timetable_active', 'timetable_inactive'), 0)
    result.update(counts)
    for key, n in counts.items():
        if n and (key == 'matched' or key.endswith('_count')):
            prefix = '' if key == 'matched' else key[:-5]
            result[prefix + 'mean_abs_seconds'] = round(counts[prefix + 'abs_seconds'] / n, 2)
            result[prefix + 'within_60s_pct'] = round(100 * counts[prefix + 'within_60s'] / n, 2)
    return result


def report(path):
    if not path.exists():
        return {'status': 'not_started'}
    overall = Counter()
    bands = defaultdict(Counter)
    stations = {sid: Counter() for sid in STATIONS}
    notes = {sid: Counter() for sid in STATIONS}
    samples = incomplete = 0
    start = None
    with closing(sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True)) as db:
        for at, raw in db.execute('SELECT started, results FROM samples ORDER BY slot'):
            if start is None:
                start = at
            if raw is None:
                incomplete += 1
                continue
            samples += 1
            for sid, (buckets, issues) in json.loads(raw).items():
                if sid not in stations:
                    continue  # Keep retired stations in SQLite, outside the active comparison.
                notes[sid].update(issues)
                for band, counts in buckets.items():
                    for target in (overall, bands[band], stations[sid]):
                        for key, value in counts.items():
                            if key.endswith('max_abs_seconds'):
                                target[key] = max(target[key], value)
                            else:
                                target[key] += value
    if start is None:
        return {'status': 'not_started'}
    return {'status': 'stopped' if time.time() >= start + 86400 else 'running',
            'start_at': start, 'stop_at': start + 86400, 'samples': samples,
            'incomplete': incomplete, 'notes': notes,
            'basis': 'Station-trip observations per slot, not unique trains. Renfe forecasts '
                     'are not actual departures. Activity is fresh GPS or trip updates. '
                     'Minutes [low,high) from Renfe (backup for extras); unpaired trips '
                     'only through the earlier last departure.',
            'overall': summarize(overall),
            'by_minutes': {k: summarize(v) for k, v in bands.items()},
            'stations': {k: summarize(v) for k, v in stations.items()}}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--db', type=Path, default=Path('compare_rail.sqlite3'))
    parser.add_argument('--report', action='store_true', help='read aggregates without sampling')
    args = parser.parse_args(argv)
    print(json.dumps(report(args.db) if args.report else sample(args.db), indent=2))


if __name__ == '__main__':
    main()
