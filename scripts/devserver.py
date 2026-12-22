"""Container-only dev reloader. No dependencies or network for fixture serving."""
import os
from pathlib import Path
import signal
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]

def snapshot():
    return {p: p.stat().st_mtime_ns for pattern in ('*.py', 'scripts/*.py', 'tests/*.py')
            for p in ROOT.glob(pattern) if p.is_file()}

def main():
    mode = os.environ.get('ANDEN_DEV_DATA', 'fixtures')
    commands = {
        'fixtures': ['tests/operator_fixture_server.py', '--host', '0.0.0.0', '--port', '8788'],
        'live': ['server.py', '--host', '0.0.0.0', '--port', '8788'],
    }
    if mode not in commands:
        raise SystemExit('ANDEN_DEV_DATA must be fixtures or live')
    stopping = False
    def stop(*_):
        nonlocal stopping
        stopping = True
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    print('Dev board: ' + mode + ' (fixture times are simulated)' , flush=True)
    while not stopping:
        before = snapshot()
        child = subprocess.Popen([sys.executable, *commands[mode]], cwd=ROOT)
        try:
            while not stopping and before == snapshot():
                if child.poll() is not None:
                    raise SystemExit(child.returncode or 1)
                time.sleep(.5)
        finally:
            child.terminate()
            try:
                child.wait(10)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()

if __name__ == '__main__':
    main()
