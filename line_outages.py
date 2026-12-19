"""Derive line-specific stops inside a verified suspension, not station closures."""
import json
import sqlite3
from contextlib import closing
from functools import lru_cache

from renfe_directions import INDEX


def interior(order, ends):
    if len(set(order)) != len(order) or not set(ends).issubset(order):
        return set()
    lo, hi = sorted(order.index(stop) for stop in ends)
    return set(order[lo + 1:hi])


@lru_cache(maxsize=128)
def rail_stops(index, revision, line, ends):
    # Both endpoints must belong to this line on the same trip. Ignore
    # through-running continuations; retain only stops common to every path.
    with closing(sqlite3.connect(index.as_uri()+'?mode=ro', uri=True, timeout=.2)) as db:
        rows = db.execute("""SELECT DISTINCT stops FROM runs JOIN (
          SELECT trip FROM legs WHERE line=? AND station IN (?,?)
          GROUP BY trip HAVING COUNT(DISTINCT station)=2) USING(trip)""", (line,*ends))
        common = None
        for (raw,) in rows:
            stops = interior([str(s[0]) for s in json.loads(raw)], ends)
            common = stops if common is None else common & stops
            if not common:
                break
        return common or set()


def annotate(result, network, lines):
    alerts = []
    for a in result['alerts']:
        affected = {}
        ends = tuple(a.get('segment') or ())
        if a.get('kind') == 'suspension' and len(ends) == 2 and not a.get('directionId'):
            for line in a['lines']:
                if network == 'metro':
                    if line in ('6','12'):
                        continue
                    stops = interior(list(map(str, lines.get(line, []))), ends)
                else:
                    try:
                        stops = rail_stops(INDEX, INDEX.stat().st_mtime_ns, line, ends)
                    except (OSError, sqlite3.Error, ValueError, TypeError, IndexError):
                        continue  # The live board works without a GTFS index.
                if stops:
                    affected[line] = sorted(stops)
        alerts.append(dict(a, lineStops=affected) if affected else a)
    return dict(result, alerts=alerts)
