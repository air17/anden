"""Private SQLite usage sessions, identified approximately by IP + User-Agent.

Use a database path in a dedicated private directory outside the web root.
The containing directory is restricted to 0700 and the database to 0600.
No cookies, public read endpoint, raw request logs, or legacy imports are used.
"""
from contextlib import closing
import math
import os
from pathlib import Path
import sqlite3
import time


_METADATA_FIELDS = ('language', 'language_mode', 'station_id', 'station_name', 'network')
_BUSY_TIMEOUT_MS = 10000


class UsageLog:
    """Store sliding inactivity sessions; each call returns an integer session ID.

    ``record(ip, user_agent, metadata=None, now=None)`` accepts an optional
    mapping of the five allowed metadata fields and an optional Unix timestamp
    in seconds (defaults to time.time()). Missing/empty metadata preserves the
    previous value. Each call uses its own SQLite connection and an IMMEDIATE
    transaction, so the instance is safe to share between request threads and
    separate instances/processes serialize their read/update decisions.
    """

    def __init__(self, path, window_seconds=300):
        self.path = Path(path)
        self.window_seconds = float(window_seconds)
        if not math.isfinite(self.window_seconds) or self.window_seconds <= 0:
            raise ValueError('window_seconds must be finite and positive')
        self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.path.parent.chmod(0o700)
        # Create privately before SQLite opens it, independent of process umask.
        descriptor = os.open(self.path, os.O_CREAT | os.O_RDWR, 0o600)
        try:
            os.fchmod(descriptor, 0o600)
        finally:
            os.close(descriptor)
        with closing(self._connect()) as connection:
            connection.execute('PRAGMA journal_mode = WAL')
            with connection:
                connection.execute('''
                    CREATE TABLE IF NOT EXISTS sessions (
                        id INTEGER PRIMARY KEY,
                        ip TEXT NOT NULL,
                        user_agent TEXT NOT NULL,
                        first_seen REAL NOT NULL,
                        last_seen REAL NOT NULL,
                        request_count INTEGER NOT NULL,
                        language TEXT,
                        language_mode TEXT,
                        station_id TEXT,
                        station_name TEXT,
                        network TEXT
                    )
                ''')
                connection.execute('''
                    CREATE INDEX IF NOT EXISTS sessions_device_last_seen
                    ON sessions (ip, user_agent, last_seen DESC, id DESC)
                ''')

    def _connect(self):
        connection = sqlite3.connect(self.path, timeout=_BUSY_TIMEOUT_MS / 1000)
        connection.execute(f'PRAGMA busy_timeout = {_BUSY_TIMEOUT_MS}')
        return connection

    def record(self, ip, user_agent, metadata=None, now=None):
        """Insert a session or slide the latest matching session's last_seen.

        A gap strictly below window_seconds reuses the session; an exact gap
        starts a new one. first_seen never changes. A delayed request cannot
        move last_seen backwards. Metadata values are text, None, or empty;
        only nonempty values in the explicit allowlist are saved.
        """
        with closing(self._connect()) as connection, connection:
            connection.execute('BEGIN IMMEDIATE')
            return self._record(connection, ip, user_agent, metadata, now)

    def record_batch(self, events):
        with closing(self._connect()) as connection, connection:
            connection.execute('BEGIN IMMEDIATE')
            for event in events:
                self._record(connection,*event)

    def _record(self, connection, ip, user_agent, metadata, now):
        metadata = metadata or {}
        values = [metadata.get(field) for field in _METADATA_FIELDS]
        if any(value is not None and not isinstance(value, str) for value in values):
            raise TypeError('metadata values must be strings or None')
        values = [value if value else None for value in values]
        timestamp = float(time.time() if now is None else now)
        if not math.isfinite(timestamp):
            raise ValueError('now must be a finite Unix timestamp')
        previous = connection.execute('''
            SELECT id, last_seen FROM sessions
            WHERE ip = ? AND user_agent = ?
            ORDER BY last_seen DESC, id DESC LIMIT 1
        ''', (ip, user_agent)).fetchone()
        if previous is not None and timestamp - previous[1] < self.window_seconds:
            session_id = previous[0]
            connection.execute('''
                UPDATE sessions SET
                    last_seen = MAX(last_seen, ?),
                    request_count = request_count + 1,
                    language = COALESCE(?, language),
                    language_mode = COALESCE(?, language_mode),
                    station_id = COALESCE(?, station_id),
                    station_name = COALESCE(?, station_name),
                    network = COALESCE(?, network)
                WHERE id = ?
            ''', (timestamp, *values, session_id))
        else:
            cursor = connection.execute('''
                INSERT INTO sessions
                    (ip, user_agent, first_seen, last_seen, request_count,
                     language, language_mode, station_id, station_name, network)
                VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
            ''', (ip, user_agent, timestamp, timestamp, *values))
            session_id = cursor.lastrowid
        return session_id


class UsageWriter:
    """Best-effort bounded buffer; one writer, no SQLite in the request path."""

    def __init__(self, db, capacity=4096):
        from queue import Queue
        from threading import Thread
        self.db = db
        self.queue = Queue(capacity)
        self.dropped = 0
        self.worker = Thread(target=self._run, name='usage-writer', daemon=True)
        self.worker.start()

    def record(self, ip, user_agent, metadata=None):
        from queue import Full
        try:
            self.queue.put_nowait((ip,user_agent,metadata,time.time()))
        except Full:
            self.dropped += 1

    def _run(self):
        import logging
        from queue import Empty
        from time import monotonic
        while (item := self.queue.get()) is not None:
            batch = [item]
            deadline = monotonic() + .25
            stop = False
            while len(batch) < 256 and monotonic() < deadline:
                try:
                    item = self.queue.get(timeout=max(0,deadline-monotonic()))
                except Empty:
                    break
                if item is None:
                    stop = True
                    break
                batch.append(item)
            try:
                self.db.record_batch(batch)
            except Exception as exc:
                self.dropped += len(batch)
                logging.warning('Usage batch failed (%s): %s',len(batch),type(exc).__name__)
            if stop:
                break

    def close(self):
        self.queue.put(None)
        self.worker.join()
