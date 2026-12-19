"""Local-only repeatable capacity smoke: real HTTP and SQLite, mocked operators."""
import asyncio
from collections import Counter
from ipaddress import IPv4Address
import random
import sqlite3
import tempfile
import threading
import time
from pathlib import Path

from aiohttp import ClientSession, TCPConnector, web

from async_api import create_app
from server import services


async def exercise(db):
    http = services(db)
    calls = Counter()
    lock = threading.Lock()

    def feeder(network):
        def fetch(station):
            with lock:
                calls[network] += 1
            time.sleep(.6)
            return {'station':station,'fetchedAt':'fixture','arrivals':[]}
        return fetch

    services_by_network = {'metro':http.arrival_service, 'renfe':http.renfe_service}
    for network, service in services_by_network.items():
        service.fetcher = feeder(network)
    runner = web.AppRunner(create_app(http),access_log=None)
    await runner.setup()
    site = web.TCPSite(runner,'127.0.0.1',0)
    await site.start()
    base = f'http://127.0.0.1:{runner.addresses[0][1]}'
    rng = random.Random(42)
    samples = []
    try:
        async with ClientSession(connector=TCPConnector(limit=200)) as client:
            async def visit(i):
                network = 'renfe' if i%2 else 'metro'
                station = rng.choice(list(services_by_network[network].stations)[:20])
                headers = {'X-Anden-Client-IP':str(IPv4Address('198.18.0.1')+i),
                           'X-Anden-Language':'en','X-Anden-Language-Mode':'auto'}
                path = ('' if network=='metro' else '/renfe')+'/arrivals'
                await asyncio.sleep(rng.random()*15)
                for pause in (14+rng.random()*2, None):
                    start = time.monotonic()
                    async with client.get(base+'/api'+path,params={'station':station},headers=headers) as res:
                        data = await res.json()
                        samples.append((res.status,time.monotonic()-start,data.get('stale',False)))
                    if pause:
                        await asyncio.sleep(pause)
            await asyncio.gather(*(visit(i) for i in range(1000)))
    finally:
        await runner.cleanup()
    counts = Counter(status for status,_,_ in samples)
    latencies = sorted(delay for _,delay,_ in samples)
    with sqlite3.connect(db) as con:
        total = con.execute('SELECT SUM(request_count) FROM sessions').fetchone()[0]
    print(dict(status=dict(counts), upstream=dict(calls), stale=sum(stale for _,_,stale in samples),
               p95_ms=round(1000*latencies[int(.95*len(latencies))]),
               p99_ms=round(1000*latencies[int(.99*len(latencies))]), persisted=total))
    assert counts=={200:2000} and total==2000, (counts, total)


if __name__=='__main__':
    with tempfile.TemporaryDirectory() as tmp:
        asyncio.run(exercise(Path(tmp)/'usage.sqlite3'))
