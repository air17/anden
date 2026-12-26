"""Opt-in browser push from already validated incident snapshots; no operator polling."""
import asyncio
import base64
import hashlib
import hmac
import json
import logging
import re
import sqlite3
import threading
import time
from contextlib import contextmanager
from datetime import datetime, time as wall_time, timedelta
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

from aiohttp import web
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
import requests

MADRID = ZoneInfo('Europe/Madrid')
LANGS = ('es', 'en', 'fr', 'uk', 'ru', 'zh')
MAX_SUBSCRIPTIONS = 5000
MAX_REQUEST = 16384
# Longer than the overnight gap between scheduled analyses (16:30 -> 05:00).
MISSING_EVENT_GRACE = 24 * 60 * 60
TITLE = {
    'es': 'Andén · Aviso de servicio', 'en': 'Andén · Service alert',
    'fr': 'Andén · Alerte trafic', 'uk': 'Andén · Зміни руху',
    'ru': 'Andén · Изменения в движении', 'zh': 'Andén · 运营通知',
}


class Invalid(ValueError):
    pass


class Forbidden(Invalid):
    pass


class Full(Invalid):
    pass


def encode(value):
    return base64.urlsafe_b64encode(value).decode().rstrip('=')


def decode(value, n):
    if not isinstance(value, str) or not re.fullmatch(r'[A-Za-z0-9_-]+', value):
        raise Invalid('Invalid subscription keys')
    if len(value) != (n * 8 + 5) // 6:
        raise Invalid('Invalid subscription keys')
    binary = base64.urlsafe_b64decode(value + '=' * (-len(value) % 4))
    if len(binary) != n or encode(binary) != value:
        raise Invalid('Invalid subscription keys')
    return binary


def endpoint(value):
    """Only browser vendor HTTPS push services; never follow redirects in the sender."""
    if not isinstance(value, str) or len(value) > 2048 or not value.isascii() or re.search(r'[\x00-\x20\x7f\\]', value):
        raise Invalid('Unsupported push endpoint')
    try:
        p = urlsplit(value)
        host = p.hostname
        if p.scheme != 'https' or host != p.netloc or p.fragment or not p.path or p.path == '/':
            raise Invalid('Unsupported push endpoint')
        allowed = (
            host == 'fcm.googleapis.com' and p.path.startswith('/fcm/send/')
            or host == 'updates.push.services.mozilla.com' and p.path.startswith(('/wpush/', '/push/'))
            or (host is not None and re.fullmatch(r'[a-z0-9-]+(?:\.[a-z0-9-]+)*\.push\.apple\.com', host))
            or (host is not None and re.fullmatch(r'[a-z0-9-]+(?:\.[a-z0-9-]+)*\.notify\.windows\.com', host) and p.path == '/w/')
        )
        if not allowed:
            raise Invalid('Unsupported push endpoint')
    except ValueError:
        raise Invalid('Unsupported push endpoint') from None
    return value


def token_hash(token):
    return hashlib.sha256(decode(token, 32)).hexdigest()


def validate_subscription(subscription):
    if not isinstance(subscription, dict):
        raise Invalid('Invalid subscription')
    url = endpoint(subscription.get('endpoint'))
    keys = subscription.get('keys')
    if not isinstance(keys, dict):
        raise Invalid('Invalid subscription keys')
    point = decode(keys.get('p256dh'), 65)
    decode(keys.get('auth'), 16)
    try:
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), point)
    except ValueError:
        raise Invalid('Invalid subscription keys') from None
    return {'endpoint': url, 'keys': {'p256dh': keys['p256dh'], 'auth': keys['auth']}}


def normalize_line(network, line):
    return f'{network}:{line}'


def line_parent(line):
    return re.sub(r'^(renfe:C[48])[ab]$', r'\1', line)


def line_match(watched, impacted):
    # A whole-family bulletin covers all branches; a sibling branch never matches.
    return watched == impacted or watched == line_parent(impacted) or impacted == line_parent(watched)


def catalogue_targets(control):
    control.reload()
    stations, lines = set(), set()
    for network in ('metro', 'renfe'):
        for station in control.stations(network)['stations']:
            stations.add(f"{network}:{station['id']}")
            lines.update(normalize_line(network, str(line)) for line in station['lines'])
    return stations, lines


# IDs legitimately expire when an operator publishes a new catalog. Check the
# shape and length first, then intersect with current targets so one removed
# station cannot prevent the subscriber's remaining watches from being updated.
STATION_TARGET = re.compile(r'(?:metro:[0-9]{1,8}|renfe:[0-9]{5})')
LINE_TARGET = re.compile(r'(?:metro:(?:[0-9]{1,3}|R|ML[123])|renfe:C[0-9]{1,3}(?:[ab])?)')


def targets(values, valid, maximum, pattern):
    if not isinstance(values, list) or len(values) > maximum or any(
            not isinstance(v, str) or not pattern.fullmatch(v) for v in values):
        raise Invalid('Invalid or excessive notification targets')
    return sorted(set(values) & valid)


class Store:
    def __init__(self, path):
        self.path = Path(path)
        # Production ANDEN_STATE is private (0700); this DB includes bearer endpoints.
        import os
        fd = os.open(self.path, os.O_CREAT | os.O_WRONLY, 0o600)
        os.close(fd)
        self.path.chmod(0o600)
        with self.db() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS subscribers (
                    endpoint TEXT PRIMARY KEY, owner TEXT NOT NULL, subscription TEXT NOT NULL,
                    stations TEXT NOT NULL, lines TEXT NOT NULL, language TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS delivered (
                    endpoint TEXT NOT NULL REFERENCES subscribers(endpoint) ON DELETE CASCADE,
                    event TEXT NOT NULL, sent INTEGER NOT NULL,
                    retry_after REAL NOT NULL, attempts INTEGER NOT NULL,
                    PRIMARY KEY(endpoint,event)
                );
                CREATE INDEX IF NOT EXISTS delivered_by_event ON delivered(event);
                -- Additive upgrade: keep previously delivered rows and their schema intact.
                CREATE TABLE IF NOT EXISTS push_missing_events (
                    event TEXT PRIMARY KEY, first_missing REAL NOT NULL
                );
                CREATE TRIGGER IF NOT EXISTS clear_missing_after_delivery_delete
                AFTER DELETE ON delivered
                WHEN NOT EXISTS (SELECT 1 FROM delivered WHERE event=OLD.event)
                BEGIN
                    DELETE FROM push_missing_events WHERE event=OLD.event;
                END;
            """)

    @contextmanager
    def db(self):
        con = sqlite3.connect(self.path, timeout=5)
        con.execute('PRAGMA foreign_keys=ON')
        con.row_factory = sqlite3.Row
        try:
            with con:
                yield con
        finally:
            con.close()

    def save(self, body, valid_stations, valid_lines):
        subscription = validate_subscription(body.get('subscription'))
        owner = token_hash(body.get('token'))
        stations = targets(body.get('stations'), valid_stations, 400, STATION_TARGET)
        lines = targets(body.get('lines'), valid_lines, 40, LINE_TARGET)
        language = body.get('language')
        if language not in LANGS:
            raise Invalid('Invalid language')
        url = subscription['endpoint']
        with self.db() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT owner FROM subscribers WHERE endpoint=?', (url,)).fetchone()
            if row:
                if not hmac.compare_digest(row['owner'], owner):
                    raise Forbidden('Unknown subscription owner')
            elif db.execute('SELECT COUNT(*) FROM subscribers').fetchone()[0] >= MAX_SUBSCRIPTIONS:
                raise Full('Push subscriptions temporarily unavailable')
            db.execute('''INSERT INTO subscribers VALUES (?,?,?,?,?,?)
                ON CONFLICT(endpoint) DO UPDATE SET subscription=excluded.subscription,
                stations=excluded.stations,lines=excluded.lines,language=excluded.language''',
                (url, owner, json.dumps(subscription), json.dumps(stations), json.dumps(lines), language))

    def remove(self, url, token):
        url, owner = endpoint(url), token_hash(token)
        with self.db() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT owner FROM subscribers WHERE endpoint=?', (url,)).fetchone()
            if row and not hmac.compare_digest(row['owner'], owner):
                raise Forbidden('Unknown subscription owner')
            db.execute('DELETE FROM subscribers WHERE endpoint=?', (url,))

    def subscriptions(self):
        with self.db() as db:
            return [r['endpoint'] for r in db.execute('SELECT endpoint FROM subscribers')]

    def candidates(self):
        with self.db() as db:
            return [dict(row) for row in db.execute('SELECT * FROM subscribers')]

    def ready(self, url, event, now):
        with self.db() as db:
            row = db.execute('SELECT * FROM subscribers WHERE endpoint=?', (url,)).fetchone()
            delivery = db.execute('SELECT * FROM delivered WHERE endpoint=? AND event=?', (url, event)).fetchone()
            if not row or delivery and (delivery['sent'] or delivery['retry_after'] > now):
                return None
            return dict(row), delivery['attempts'] if delivery else 0

    def forget(self, row):
        with self.db() as db:
            db.execute('DELETE FROM subscribers WHERE endpoint=? AND owner=? AND subscription=?',
                       (row['endpoint'], row['owner'], row['subscription']))

    def outcome(self, row, event, ok, attempts, now):
        with self.db() as db:
            db.execute('BEGIN IMMEDIATE')
            # Do not recreate state after unsubscribe or on another registration.
            current = db.execute('SELECT owner,subscription FROM subscribers WHERE endpoint=?', (row['endpoint'],)).fetchone()
            if not current or current['owner'] != row['owner'] or current['subscription'] != row['subscription']:
                return
            db.execute('''INSERT INTO delivered VALUES (?,?,?,?,?)
                ON CONFLICT(endpoint,event) DO UPDATE SET sent=excluded.sent,
                retry_after=excluded.retry_after,attempts=excluded.attempts''',
                (row['endpoint'], event, int(ok), now + (min(3600, 60 * 2 ** min(attempts, 6)) if not ok else 0), attempts + 1))

    def prune(self, active, now, *, complete=True):
        """Reconcile the delivery ledger, not the visible incident list.

        The clock starts on the first *observed* complete absence, not on delivery
        or last poll. A fresh positive observation below the timeout cancels it.
        Rows are created only for event keys that actually had a successful send.
        """
        with self.db() as db:
            db.execute('BEGIN IMMEDIATE')
            missing = dict(db.execute('SELECT event,first_missing FROM push_missing_events'))
            for event, first_missing in missing.items():
                # Expire before considering reappearance: the worker need not run
                # at the exact deadline. Partial coverage is not negative evidence.
                if complete and now - first_missing >= MISSING_EVENT_GRACE:
                    db.execute('DELETE FROM delivered WHERE event=?', (event,))
                elif event not in active:
                    continue
                db.execute('DELETE FROM push_missing_events WHERE event=?', (event,))
            if not complete:
                return
            known = {row[0] for row in db.execute('SELECT DISTINCT event FROM delivered')}
            for event in known - active - missing.keys():
                # Don't keep a retry queue for withdrawn events. An unsuccessful
                # delivery must not suppress a new attempt on reappearance.
                db.execute('DELETE FROM delivered WHERE event=? AND sent=0', (event,))
                if db.execute('SELECT 1 FROM delivered WHERE event=? LIMIT 1', (event,)).fetchone():
                    db.execute('INSERT INTO push_missing_events VALUES (?,?)', (event, now))


def parse_dt(value):
    if not value:
        return None
    date = datetime.fromisoformat(value)
    if date.tzinfo is None:
        raise ValueError('Naive incident timestamp')
    return date.astimezone(MADRID)


# Only explicitly validated service-hour rows are eligible for a broadcast.
# A local station notice must never be treated as a line/network announcement.
def hours_event(network, alert):
    closing, opening = alert.get('closing'), alert.get('opening')
    if alert.get('kind') != 'change' or bool(closing) == bool(opening):
        return None
    clock = closing or opening
    if not isinstance(clock, str) or not re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d', clock):
        return None
    start, end = parse_dt(alert.get('start')), parse_dt(alert.get('end'))
    if not start or not end or start.time() != wall_time(0):
        return None
    day = datetime.combine(start.date(), wall_time(0), MADRID)
    h, m = map(int, clock.split(':'))
    # A late-night closing before 05:00 belongs to the preceding service day.
    boundary = day.replace(hour=h, minute=m) + timedelta(days=int(bool(closing) and h < 5))
    if boundary <= day or boundary > end:
        return None
    stations = {f'{network}:{s}' for s in alert.get('affected', [])}
    lines = {normalize_line(network, line) for line in alert.get('lines', [])}
    wide = alert.get('networkWide') is True
    if wide and (stations or not lines):
        return None
    mode = 'network' if wide else 'station' if stations else 'line'
    if not wide and not stations and not lines:
        return None
    # Notify before the changed time, not throughout the UI's display grace.
    # Morning changes are useful before the usual first journeys; evening
    # closures use the existing 08:00 service-day notification policy.
    trigger = day.replace(hour=8 if closing else 5)
    if boundary <= trigger:
        trigger = day
    scope = [network, 'hours', 'closing' if closing else 'opening', mode,
             sorted(stations), [] if wide else sorted(lines), day.date().isoformat(),
             boundary.isoformat()]
    key = hashlib.sha256(json.dumps(scope).encode()).hexdigest()
    return dict(key=key, network=network, stations=stations, lines=lines,
                start=day, end=boundary, trigger=trigger, mode=mode,
                hours='closing' if closing else 'opening', alert=alert)


def incident_event(network, alert):
    if alert.get('closing') or alert.get('opening'):
        return hours_event(network, alert)
    kind = alert.get('kind')
    if kind not in ('closure', 'suspension', 'skipStop', 'transferOnly'):
        return None
    # For fully closed stations and interruptions retain the original OR match
    # and exact original fingerprint to preserve the successful-send ledger.
    station_only = kind in ('skipStop', 'transferOnly')
    field = 'affected' if station_only else 'stations'
    stations = {f'{network}:{s}' for s in alert.get(field, [])}
    lines = {normalize_line(network, line) for line in alert.get('lines', [])}
    if (station_only and not stations) or (not stations and not lines):
        return None
    start, end = parse_dt(alert.get('start')), parse_dt(alert.get('end'))
    if alert.get('planned') and not start:
        return None
    # Ignore provider IDs, URL, language and wording; a changed scope or time can
    # legitimately need a new notification. If dates are unknown, the same scope
    # remains one event until it disappears from a fresh validated snapshot.
    segment = sorted(alert.get('segment', []))
    scope = [network, kind, sorted(stations), sorted(lines), segment,
             start.isoformat() if start else None, end.isoformat() if end else None]
    if station_only:
        scope.append(alert.get('directionId') if kind == 'skipStop' else None)
    key = hashlib.sha256(json.dumps(scope).encode()).hexdigest()
    return dict(key=key, network=network, stations=stations, lines=lines,
                start=start, end=end, mode='station' if station_only else 'both', alert=alert)


def due(event, now):
    if event['end'] and event['end'] <= now:
        return False
    if event.get('trigger') is not None:
        return now >= event['trigger']
    if not event['start']:
        return True
    start = event['start']
    # A dated closure is notified on its start day, not every day while in force.
    # Unknown-start disruptions still notify when first detected.
    if start.date() < now.astimezone(MADRID).date():
        # If an unexpected disruption is first published today, allow discovery
        # after midnight even if the operator reports yesterday's start.
        try:
            published = parse_dt(event['alert'].get('publishedAt'))
        except (ValueError, TypeError, OverflowError):
            published = None
        if not published or published <= start or published.date() != now.astimezone(MADRID).date():
            return False
    # 08:00 Madrid on the day of a planned start, or actual start if earlier.
    trigger = min(start, datetime.combine(start.date(), wall_time(8), MADRID))
    return now >= trigger


def matching_stations(row, event):
    return sorted(set(json.loads(row['stations'])) & event['stations'])


def matches(row, event):
    mode = event.get('mode', 'both')
    if mode == 'network':
        # The store contains activated push endpoints, including those with no
        # station/line watches. Whole-network hours reach all of them.
        return True
    if mode != 'line' and matching_stations(row, event):
        return True
    if mode == 'station':
        return False
    return any(line_match(w, i) for w in json.loads(row['lines']) for i in event['lines'])


def payload(row, event):
    matched_stations = matching_stations(row, event)
    if not matches(row, event):
        return None
    language = row['language']
    # Text is the existing validated passenger-facing summary, never extrapolate a
    # line suspension into the false statement that the user's station has closed.
    alert = event['alert']
    text = alert.get('summary', {}).get(language) or alert.get('summary', {}).get('es')
    if not text:
        return None
    if event.get('hours'):
        # The analysis may split a bulletin into multiple service days/scope
        # rows. Put the exact validated boundary ahead of the generated text.
        labels = {
            'es': ('Cierre', 'Apertura'), 'en': ('Closes', 'Opens'),
            'fr': ('Fermeture', 'Ouverture'), 'uk': ('Закриття', 'Відкриття'),
            'ru': ('Закрытие', 'Открытие'), 'zh': ('关闭', '开放'),
        }
        label = labels[language][0 if event['hours'] == 'closing' else 1]
        network = 'Metro' if event['network'] == 'metro' else 'Cercanías'
        lines = ', '.join(sorted(line.split(':', 1)[1] for line in event['lines']))
        scope = network + (' ' + lines if event['mode'] == 'line' else '')
        text = f"{scope} · {label} {event['end']:%d/%m %H:%M}. {text}"
    notice = dict(title=TITLE[language], body=text[:300], tag=event['key'][:32], network=event['network'])
    if matched_stations:
        notice['station'] = matched_stations[0].split(':', 1)[1]
    return notice


class NoRedirectSession(requests.Session):
    def __init__(self):
        super().__init__()
        self.trust_env = False

    def request(self, method, url, **kwargs):
        endpoint(url)
        kwargs['allow_redirects'] = False
        return super().request(method, url, **kwargs)


class Sender:
    def __init__(self, private_pem, subject):
        self.key = private_pem
        self.subject = subject

    def __call__(self, subscription, message, ttl):
        from pywebpush import WebPushException, webpush
        try:
            with NoRedirectSession() as session:
                response = webpush(subscription_info=subscription, data=json.dumps(message, ensure_ascii=False),
                    vapid_private_key=str(self.key), vapid_claims={'sub': self.subject}, ttl=ttl,
                    requests_session=session, timeout=8)
            return response.status_code
        except WebPushException as exc:
            return exc.response.status_code if exc.response is not None else 0
        except Exception:
            # Errors may contain bearer endpoints; never log raw exceptions.
            return 0


class Dispatcher:
    def __init__(self, store, analysis, sender):
        self.store, self.analysis, self.sender = store, analysis, sender

    def dispatch(self, now=None, stop=None):
        now = now or datetime.now(MADRID)
        # Obtain a consistent pair of already validated snapshots.
        with self.analysis.lock:
            feeds = {n: self.analysis.snapshot(n) for n in ('metro', 'renfe')}
        if any(not isinstance(feed, dict) or feed.get('stale') is not False
               or not isinstance(feed.get('alerts'), list) for feed in feeds.values()):
            return
        events = {}
        complete = not any(feed.get('partial') for feed in feeds.values())
        for network, feed in feeds.items():
            for alert in feed['alerts']:
                try:
                    event = incident_event(network, alert)
                    if event and (not event['end'] or event['end'] > now):
                        events.setdefault(event['key'], event)
                except (KeyError, ValueError, TypeError, OverflowError, AttributeError):
                    complete = False  # an unreadable record is not a withdrawal
                    continue
        tick = now.timestamp()
        self.store.prune(set(events), tick, complete=complete)
        subscribers = self.store.candidates()
        sent = 0
        started = time.monotonic()
        for event in events.values():
            if not due(event, now):
                continue
            for candidate in subscribers:
                # Bound each pass even if many endpoints fail slowly. A later
                # pass resumes via persisted delivery/retry state and fresh data.
                if (stop and stop.is_set()) or sent >= 32 or time.monotonic() - started > 20:
                    return
                if not matches(candidate, event):
                    continue
                item = self.store.ready(candidate['endpoint'], event['key'], tick)
                if not item:
                    continue
                row, attempts = item
                message = payload(row, event)
                if not message:
                    continue
                # Short-lived delivery: do not leave outdated closures queued
                # indefinitely for offline devices.
                ttl = min(3600, int((event['end'] - now).total_seconds())) if event['end'] else 3600
                if ttl <= 0:
                    continue
                sent += 1
                status = self.sender(json.loads(row['subscription']), message, ttl)
                if status in (404, 410):
                    self.store.forget(row)
                else:
                    self.store.outcome(row, event['key'], 200 <= status < 300, attempts, tick)


class Service:
    def __init__(self, control):
        self.control = control
        pem = control.directory / 'push-vapid.pem'
        subject = (control.directory / 'push-subject.txt').read_text().strip()
        if not re.fullmatch(r'mailto:[^\s@]+@[^\s@]+|https://[^\s]+', subject):
            raise ValueError('Invalid VAPID subject')
        key = serialization.load_pem_private_key(pem.read_bytes(), password=None)
        if not isinstance(key, ec.EllipticCurvePrivateKey) or not isinstance(key.curve, ec.SECP256R1):
            raise ValueError('Invalid VAPID key')
        self.public_key = encode(key.public_key().public_bytes(
            serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint))
        self.store = Store(control.directory / 'push.sqlite3')
        self.dispatcher = Dispatcher(self.store, control.analysis, Sender(pem, subject))
        self.stop = threading.Event()
        self.thread = threading.Thread(target=self.run, name='push-dispatch', daemon=True)

    def run(self):
        while not self.stop.is_set():
            try:
                self.dispatcher.dispatch(stop=self.stop)
            except Exception:
                logging.warning('Push dispatch failed; will retry')
            self.stop.wait(30)


def install_push(app, http):
    """Register routes before the generic API fallback; inactive until privately configured."""
    control = getattr(http, 'control', None)
    service = None
    if control:
        try:
            if (control.directory / 'push-vapid.pem').exists() or (control.directory / 'push-subject.txt').exists():
                service = Service(control)
        except (OSError, ValueError, TypeError, sqlite3.Error):
            logging.warning('Push configuration invalid; notifications disabled')

    def reply(status, data):
        return web.json_response(data, status=status, headers={'Cache-Control': 'no-store'})

    async def config(_):
        return reply(200, {'enabled': bool(service), 'publicKey': service.public_key if service else None})

    async def subscriptions(request):
        if not service:
            return reply(503, {'error': 'Push notifications not configured'})
        if (request.headers.get('Origin') != control.origin or request.content_type != 'application/json'
                or request.headers.get('Transfer-Encoding') or not 0 < (request.content_length or 0) <= MAX_REQUEST):
            return reply(403, {'error': 'Forbidden'})
        try:
            # The existing default request limit is 2 KB; this one route has its
            # own strict, independently checked size and deadline.
            raw = await asyncio.wait_for(request.content.readexactly(request.content_length), 5)
            body = json.loads(raw)
            if not isinstance(body, dict):
                raise Invalid('Invalid subscription')
            if request.method == 'POST':
                valid = await asyncio.to_thread(catalogue_targets, control)
                await asyncio.to_thread(service.store.save, body, *valid)
            else:
                await asyncio.to_thread(service.store.remove, body.get('endpoint'), body.get('token'))
            return reply(200, {'ok': True})
        except Forbidden as exc:
            return reply(403, {'error': str(exc)})
        except Full as exc:
            return reply(503, {'error': str(exc)})
        except (Invalid, ValueError, TypeError, OverflowError, TimeoutError, asyncio.IncompleteReadError, RecursionError):
            return reply(400, {'error': 'Invalid subscription request'})
        except sqlite3.Error:
            return reply(503, {'error': 'Push storage temporarily unavailable'})

    async def lifecycle(_):
        if service:
            service.thread.start()
        yield
        if service:
            service.stop.set()
            await asyncio.to_thread(service.thread.join, 12)

    app.router.add_get('/api/push/config', config)
    app.router.add_post('/api/push/subscriptions', subscriptions)
    app.router.add_delete('/api/push/subscriptions', subscriptions)
    app.cleanup_ctx.append(lifecycle)
