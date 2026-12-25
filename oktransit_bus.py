"""Unofficial on-demand EMT predictions from OKTransit. No guessed ETA or credentials."""
from collections import OrderedDict
from datetime import datetime, timezone
import json
import re
import time
from aiohttp import ClientError
from emt_provider import retry_delay

BASE = 'https://api-u.oktransit.app/v1/stops/madrid/'
LIMIT = 384 * 1024
STOP = re.compile(r'6_([0-9]{1,7})\Z')


def instant(value):
    if not isinstance(value,str):return None
    try:
        dt=datetime.fromisoformat(value.replace('Z','+00:00'))
        return dt.astimezone(timezone.utc) if dt.utcoffset() is not None else None
    except (ValueError,TypeError,OverflowError):return None


def normalize(payload, stop, now, known_lines=()):
    if not STOP.fullmatch(stop) or not isinstance(payload,dict):raise ValueError('invalid OKTransit board')
    current=instant(payload.get('currentTime'))
    trips=payload.get('arrivals')
    if not current or not -30<=(now-current).total_seconds()<=90 or not isinstance(trips,list):
        raise ValueError('stale or invalid board')
    local={str(x).strip().upper() for x in known_lines}
    rows=[];seen=set();outside=False;matched=False
    for row in trips:
        if not isinstance(row,dict) or str(row.get('transportTypeCode'))!='6' or row.get('cancelled') or row.get('isCancelled'):
            continue
        line=row.get('lineNumber')
        if not isinstance(line,(str,int)) or isinstance(line,bool):continue
        line=str(line).strip().upper()
        dest=row.get('lineBound')
        if not line or len(line)>20 or not isinstance(dest,str) or not dest.strip():continue
        dest=dest.strip()[:160]
        vehicle=bool(str(row.get('vehicleId') or '').strip())
        # An earliest bound such as ">45 min" is not an ETA.
        if row.get('isDepartureExpectedTimeEarliest') is True:
            if vehicle or row.get('isRealTime') is True:
                outside=True
            continue
        if row.get('isRealTime') is not True:continue
        eta=instant(row.get('departureRealTime')) or instant(row.get('departureExpectedTime'))
        if not eta or not -30<=(eta-now).total_seconds()<=5400:continue
        k=(line,dest,eta)
        if k in seen:continue
        seen.add(k);matched|=line in local
        rows.append(dict(line=line,destination=dest,at=eta.isoformat(),vehicle=vehicle))
    if not rows or (local and not matched):
        # No usable exact live data (including earliest-bound-only responses),
        # or response appears to belong to another stop;
        # use the existing explicitly unconfirmed CRTM board instead.
        raise ValueError('no matching live forecasts')
    rows.sort(key=lambda t:t['at'])
    return dict(stop=stop,source='ok',asOf=current.isoformat(),arrivals=rows[:80],outsideHorizon=outside)


class Provider:
    def __init__(self):
        # A public, undocumented upstream is not unlimited. Bound outbound
        # requests and remember HTTP 429/403 cooldown without storing user data.
        self.credit=4.;self.last=time.monotonic();self.blocked=0
        self.missing=OrderedDict()

    def charge(self,stop):
        now=time.monotonic()
        if now<self.blocked or now<self.missing.get(stop,0):return False
        self.credit=min(4.,self.credit+(now-self.last)*.5)
        self.last=now
        if self.credit<1:return False
        self.credit-=1
        return True

    async def board(self,session,stop,known_lines=()):
        match=STOP.fullmatch(stop)
        if not match or not self.charge(stop):return None
        try:
            async with session.get(BASE+'6-'+match[1]+'/arrivals',headers={'Accept':'application/json'},
                                   allow_redirects=False) as res:
                if res.status==429:
                    self.blocked=time.monotonic()+retry_delay(res.headers.get('Retry-After',''),datetime.now(timezone.utc))
                    return None
                if res.status in (401,403):
                    self.blocked=time.monotonic()+3600
                    return None
                if res.status==404:
                    self.missing[stop]=time.monotonic()+600;self.missing.move_to_end(stop)
                    if len(self.missing)>256:self.missing.popitem(last=False)
                    return None
                if res.status!=200:
                    self.blocked=time.monotonic()+15
                    return None
                buf=bytearray()
                async for part in res.content.iter_chunked(16384):
                    buf.extend(part)
                    if len(buf)>LIMIT:raise ValueError('response too large')
            return normalize(json.loads(buf),stop,datetime.now(timezone.utc),known_lines)
        except (ClientError,TimeoutError):
            self.blocked=time.monotonic()+15
        except (ValueError,TypeError,KeyError,AttributeError,OverflowError):
            pass
        return None
