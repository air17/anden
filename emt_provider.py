"""On-demand EMT MobilityLabs protected-app integration. Never log upstream bodies."""
import asyncio
import json
import os
import re
import tempfile
import threading
import time
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from zoneinfo import ZoneInfo
from aiohttp import ClientError

BASE = 'https://openapi.emtmadrid.es/v2'
MADRID = ZoneInfo('Europe/Madrid')
LIMIT = 384 * 1024


def credentials(raw):
    obj = json.loads(raw)
    if not isinstance(obj, dict) or set(obj) != {'clientId', 'passKey'}:
        raise ValueError('invalid credentials')
    values = tuple(obj[k] for k in ('clientId', 'passKey'))
    # Opaque HTTP header values. No guessed provider-specific key format.
    if not all(isinstance(v, str) and re.fullmatch(r'[!-~]{1,256}', v) for v in values):
        raise ValueError('invalid credentials')
    return values


class Settings:
    """Only loaded from the enrolled control's private directory, never public."""
    def __init__(self, directory):
        self.path = directory/'emt-application.key'
        self.lock = threading.Lock()
        self.version = 0
        self.keys = None
        self.health = 'missing'
        try:
            self.keys = credentials(self.path.read_text())
            self.health = 'untested'
        except FileNotFoundError:
            pass
        except (ValueError, OSError):
            self.health = 'storage_error'

    def configure(self, action, raw):
        with self.lock:
            if action == 'deleteEmt':
                self.path.unlink(missing_ok=True)
                self.keys = None
            else:
                keys = credentials(raw)
                fd, name = tempfile.mkstemp(prefix='.emt-', dir=self.path.parent)
                try:
                    with os.fdopen(fd, 'w') as f:
                        f.write(raw)
                        f.flush()
                        os.fsync(f.fileno())
                    os.replace(name, self.path)
                finally:
                    if os.path.exists(name): os.unlink(name)
                self.keys = keys
            self.version += 1
            self.health = 'untested' if self.keys else 'missing'

    def snapshot(self):
        with self.lock:
            return self.version, self.keys

    def mark(self, version, status):
        with self.lock:
            if self.version == version:
                self.health = status

    def public_status(self):
        with self.lock:
            return {'configured': self.keys is not None, 'state': self.health}


class Unavailable(Exception):
    def __init__(self, reason='unavailable', delay=30):
        super().__init__(reason)
        self.reason, self.delay = reason, delay


def retry_delay(value, now):
    try:
        try: seconds = int(value)
        except ValueError: seconds = (parsedate_to_datetime(value)-now).total_seconds()
        return max(30, min(seconds,86400))
    except (ValueError, TypeError, OverflowError):
        return 300


def normalize(data, stop, now):
    try:
        raw = data['data'][0]['Arrive']
        if not isinstance(raw, list): raise ValueError()
        # Prefer an explicit offset. Historical API responses use Madrid civil time.
        stamp = data.get('datetime')
        if stamp:
            dt = datetime.fromisoformat(stamp.replace('Z','+00:00'))
            if dt.tzinfo is None:
                # The historical schema omits a timezone. Accept a recent instant
                # in either UTC or Madrid (both autumn folds); never publish it as UTC.
                candidates=[dt.replace(tzinfo=timezone.utc)]+[
                    dt.replace(tzinfo=MADRID,fold=f).astimezone(timezone.utc) for f in (0,1)]
                dt=min(candidates,key=lambda t:abs((now-t).total_seconds()))
            if not -30 <= (now-dt).total_seconds() <= 120: raise ValueError()
        rows = []
        seen = set(); outside = False
        for row in raw:
            if str(row['stop']) != stop[2:]: raise ValueError()
            sec = row['estimateArrive']
            if isinstance(sec,str) and sec.isascii() and sec.isdigit(): sec = int(sec)
            if type(sec) is not int or sec < 0: raise ValueError()
            if sec == 999999:
                outside = True
                continue
            if sec > 86400: raise ValueError()
            line = str(row['line']).strip()[:20]
            dest = row['destination'].strip()[:160]
            if not line or not dest: raise ValueError()
            if (line,dest,sec) not in seen:
                seen.add((line,dest,sec))
                rows.append(dict(line=line,destination=dest,at=(now+timedelta(seconds=sec)).isoformat()))
        rows.sort(key=lambda x:x['at'])
        return dict(stop=stop, source='emt', asOf=now.isoformat(), arrivals=rows[:80], outsideHorizon=outside)
    except (KeyError,IndexError,ValueError,TypeError,AttributeError,OverflowError):
        raise Unavailable() from None


class Provider:
    def __init__(self, settings):
        self.settings = settings
        self.lock = asyncio.Lock()
        self.version = -1
        self.token = None; self.expires = self.blocked = 0
        self.day = None; self.used = 0; self.allowance = 25000
        self.credit = 6.; self.last = time.monotonic()

    def charge(self):
        now = time.monotonic()
        today = datetime.now(MADRID).date()
        if self.day != today:
            self.day = today; self.used = 0; self.allowance = 25000
        self.credit = min(6., self.credit + (now-self.last)*2)
        self.last = now
        if self.used >= self.allowance: raise Unavailable('quota', 60)
        if self.credit < 1: raise Unavailable('busy', 1)
        self.credit -= 1; self.used += 1

    async def request(self, session, method, path, headers, body=None):
        self.charge()
        async with session.request(method, BASE+path, headers=headers, json=body,
                                   allow_redirects=False) as res:
            if res.status == 429:
                raise Unavailable('quota', retry_delay(res.headers.get('Retry-After',''),datetime.now(timezone.utc)))
            if res.status in (401,403):
                raise Unavailable('expired' if method=='POST' and res.status==401 else 'auth', 3600)
            if res.status != 200: raise Unavailable()
            buf = bytearray()
            async for chunk in res.content.iter_chunked(16384):
                buf.extend(chunk)
                if len(buf)>LIMIT: raise Unavailable()
            data = json.loads(buf)
            code = data.get('code')
            # EMT can reuse and extend a cached login token (code 01). This is
            # login-only; ensure_token still validates the token and its TTL.
            extended = method=='GET' and path=='/mobilitylabs/user/login/' and code=='01'
            if code != '00' and not extended:
                if method=='POST' and str(code)=='80': raise Unavailable('expired')
                raise Unavailable('auth',3600) if method=='GET' else Unavailable()
            return data

    async def ensure_token(self, session, version, keys):
        async with self.lock:
            if self.settings.snapshot()[0] != version: raise Unavailable('changed',0)
            if self.version != version:
                self.version = version
                self.token = None; self.blocked = 0
                self.used = 0; self.allowance = 25000
            if self.blocked > time.monotonic(): raise Unavailable('cooldown',0)
            if self.token and self.expires > time.monotonic(): return self.token
            # Set cooldown before releasing the login lock on failure; prevent login storms.
            try:
                reply = await self.request(session,'GET','/mobilitylabs/user/login/',
                                           {'X-ClientId':keys[0],'passKey':keys[1]})
                entry = reply['data'][0]
                tok = entry['accessToken']
                ttl = entry['tokenSecExpiration']
                if isinstance(ttl,str) and re.fullmatch(r'[0-9]{1,10}',ttl):ttl=int(ttl)
                if (not isinstance(tok,str) or not re.fullmatch(r'[!-~]{1,4096}',tok)
                        or type(ttl) is not int or ttl<=0):raise Unavailable()
                counter = entry.get('apiCounter') or {}
                if isinstance(counter,dict):
                    # Only use a complete, positive numeric limit. Missing or
                    # undocumented counters must not invalidate an otherwise valid login.
                    limit=str(counter.get('dailyUse','')); used=str(counter.get('current',''))
                    if re.fullmatch(r'[0-9]{1,10}',limit) and int(limit)>0 and re.fullmatch(r'[0-9]{1,10}',used):
                        remaining=max(0,int(limit)-int(used))
                        self.allowance=min(25000,self.used+remaining)
                self.token=tok; self.expires=time.monotonic()+max(1,min(ttl,86400)-min(30,ttl//5))
                return tok
            except Unavailable as e:
                self.blocked=time.monotonic()+e.delay
                raise
            except (ClientError,TimeoutError,KeyError,IndexError,TypeError,ValueError,AttributeError,OverflowError):
                self.blocked=time.monotonic()+30
                raise Unavailable() from None

    async def board(self, session, stop):
        if not self.settings: return None
        version, keys = self.settings.snapshot()
        if not keys: return None
        try:
            async with asyncio.timeout(4):
                for attempt in range(2):
                    tok=await self.ensure_token(session,version,keys)
                    body={'cultureInfo':'ES','Text_StopRequired_YN':'N','Text_EstimationsRequired_YN':'Y',
                          'Text_IncidencesRequired_YN':'N','DateTime_Referenced_Incidencies_YYYYMMDD':datetime.now(MADRID).strftime('%Y%m%d')}
                    try:
                        packet=await self.request(session,'POST','/transport/busemtmad/stops/'+stop[2:]+'/arrives/all/',
                                                  {'accessToken':tok},body)
                    except Unavailable as e:
                        if e.reason!='expired': raise
                        if self.token==tok: self.token=None
                        if attempt: raise Unavailable('auth',3600)
                        continue
                    result=normalize(packet,stop,datetime.now(timezone.utc))
                    if self.settings.snapshot()[0]!=version: return None
                    self.settings.mark(version,'ok')
                    return result
        except (ClientError,TimeoutError,TypeError,ValueError,KeyError,AttributeError,IndexError,Unavailable) as err:
            e=err if isinstance(err,Unavailable) else Unavailable()
            if self.version==version and e.reason not in ('cooldown','changed'):
                self.blocked=max(self.blocked,time.monotonic()+e.delay)
                self.settings.mark(version,e.reason)
            return None
