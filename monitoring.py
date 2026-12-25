"""One hour of process-local, anonymous API counters. Never store request data."""
from collections import Counter
from math import ceil
from threading import Lock
import time


class Monitor:
    def __init__(self):
        self.lock = Lock()
        self.started = int(time.time())
        self.minutes = {}
        self.active = 0
        self.last_source = {}

    def _bucket(self):
        minute = int(time.time() // 60)
        if minute not in self.minutes:
            self.minutes = {t: c for t, c in self.minutes.items() if minute-60 < t <= minute}
            self.minutes[minute] = Counter()
        return self.minutes[minute]

    def begin(self):
        with self.lock:
            self.active += 1

    def count(self, network, key):
        with self.lock:
            self._bucket()[network, key] += 1

    def source(self, name, seconds, error):
        # One observation per actual provider attempt; never count a cache hit.
        with self.lock:
            c = self._bucket()
            c[name,'attempts'] += 1
            c[name,'ms'] += round(seconds*1000)
            if error:
                c[name,'error',error] += 1
            else:
                c[name,'success'] += 1
            self.last_source[name] = (int(time.time()),error)

    def request(self, status, seconds, network, stale):
        with self.lock:
            self.active = max(0, self.active-1)
            c = self._bucket()
            c['total'] += 1
            c['errors'] += status >= 500
            c['limited'] += status == 429
            c['bad'] += 400 <= status < 500 and status != 429
            c['busy'] += status == 503
            # Bound histogram cardinality even under sustained traffic.
            ms = max(1, ceil(seconds*1000))
            step = 1 if ms <= 100 else 10 if ms <= 1000 else 250
            c[min(120000, ceil(ms/step)*step)] += 1
            if network:
                c[network, 'total'] += 1
                c[network, 'stale'] += bool(stale)
                c[network, 'errors'] += status >= 500

    def snapshot(self, writer=None):
        with self.lock:
            now = int(time.time())
            last = now // 60
            minutes = [self.minutes.get(i, Counter()).copy() for i in range(last-59, last+1)]
            active = self.active
            latest = self.last_source.copy()
        windows = {}
        for size in (15, 60):
            c = Counter()
            for row in minutes[-size:]:
                c.update(row)
            w = {k:c[k] for k in ('total','errors','limited','busy','bad')}
            w['seconds'] = max(1,now-max(self.started,(last-size+1)*60)+1)
            w['p95'] = None
            remaining = ceil(c['total']*.95)
            for ms in sorted(k for k in c if isinstance(k,int)):
                remaining -= c[ms]
                if remaining <= 0:
                    w['p95'] = ms
                    break
            for net in ('metro','renfe','bus_emt','bus_regional'):
                w[net] = {k:c[net,k] for k in ('total','hits','joined','calls','failed','stale','errors')}
            for network, names in (('metro', ('en','es','xml','crtm','ok')),
                                   ('renfe', ('renfe_board','renfe_gtfs'))):
                sources = w[network]['sources'] = {}
                for name in names:
                    attempts = c[name,'attempts']
                    errors = {k[2]:v for k,v in c.items() if isinstance(k,tuple) and k[:2]==(name,'error')}
                    sources[name] = dict(attempts=attempts, success=c[name,'success'],errors=errors,
                                         avgMs=round(c[name,'ms']/attempts) if attempts else None,
                                         last=latest.get(name) if attempts else None)
            windows[str(size)] = w
        queue = getattr(writer,'queue',None)
        return dict(now=now, started=self.started, active=active, windows=windows,
                    queue=queue.qsize() if queue is not None else None,
                    dropped=getattr(writer,'dropped',0),
                    series=[[row['total'],row['errors'],row['limited']] for row in minutes])
