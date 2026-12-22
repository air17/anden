"""Madrid wall-clock maintenance. Only fixed commands, no private API state."""
from datetime import datetime, timedelta
from pathlib import Path
import subprocess
import sys
import time
from zoneinfo import ZoneInfo

MADRID = ZoneInfo('Europe/Madrid')
REQUESTS = Path('/requests')
OUTPUT = {'gtfs': Path('/var/cache/anden-gtfs/legs.db'),
          'catalogues': Path('/var/cache/anden-catalogues/catalogues.json')}
COMMAND = {'gtfs': ['renfe_directions.py'], 'catalogues': ['catalogue_update.py', '--publish']}


def slot(job, now):
    day = now.astimezone(MADRID).replace(minute=15, second=0, microsecond=0)
    if job == 'catalogues':
        monday = day.replace(hour=4) - timedelta(days=day.weekday())
        return monday if monday <= now else monday - timedelta(days=7)
    if day.replace(hour=15) <= now:
        return day.replace(hour=15)
    if day.replace(hour=7) <= now:
        return day.replace(hour=7)
    return day.replace(hour=15) - timedelta(days=1)


def execute(job):
    try:
        subprocess.run([sys.executable, *COMMAND[job]], timeout=300, check=True)
        return True
    except (subprocess.SubprocessError, OSError) as exc:
        print('Refresh failed:', job, type(exc).__name__, file=sys.stderr)
        return False


def tick(job, now):
    target = OUTPUT[job]
    marker = target.parent / '.last-attempt'
    request = REQUESTS / ('refresh-' + job)
    manual = str(request.lstat().st_mtime_ns) if request.is_file() and not request.is_symlink() else ''
    due = slot(job, now).timestamp()
    stamp = marker.read_text().splitlines() if marker.exists() else []
    requested = manual and (not stamp or stamp[0] != manual)
    if not requested:
        if target.exists() and target.stat().st_mtime >= due:
            return
        if stamp and marker.stat().st_mtime >= due:
            return
    # Persist the attempted slot even on operator errors; allow a new manual request.
    execute(job)
    partial = marker.with_suffix('.tmp')
    partial.write_text(manual + '\n')
    partial.replace(marker)
    print('Refresh attempted', job)


if __name__ == '__main__':
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=2) as pool:
        running = {}
        while True:
            for name in OUTPUT:
                if name in running:
                    if not running[name].done():
                        continue
                    try:
                        running.pop(name).result()
                    except OSError as exc:
                        print('Maintenance I/O error', name, exc.errno, file=sys.stderr)
                        continue
                running[name] = pool.submit(tick, name, datetime.now(MADRID))
            Path('/tmp/alive').touch()
            time.sleep(3)
