"""Persistent global lifetime of successful arrival boards (not source cooldowns)."""
import os
import re
import tempfile
from pathlib import Path
from threading import Lock

DEFAULT = 10
MIN_SECONDS = 5
MAX_SECONDS = 120


def parse_seconds(value):
    if not isinstance(value, str) or not re.fullmatch(r'[0-9]{1,3}', value):
        raise ValueError('invalid arrival cache duration')
    seconds = int(value)
    if not MIN_SECONDS <= seconds <= MAX_SECONDS:
        raise ValueError('arrival cache duration out of range')
    return seconds


class ArrivalCacheSettings:
    def __init__(self, directory):
        self.path = Path(directory) / 'arrival-cache-seconds'
        self.lock = Lock()
        try:
            self.seconds = parse_seconds(self.path.read_text(encoding='ascii').strip())
        except (OSError, UnicodeError, ValueError):
            self.seconds = DEFAULT

    def current(self):
        with self.lock:
            return self.seconds

    def configure(self, value):
        seconds = parse_seconds(value)
        with self.lock:
            fd, name = tempfile.mkstemp(prefix='.arrival-cache-', dir=self.path.parent)
            try:
                with os.fdopen(fd, 'w', encoding='ascii') as f:
                    f.write(str(seconds) + '\n')
                    f.flush()
                    os.fsync(f.fileno())
                os.replace(name, self.path)
                self.seconds = seconds
            finally:
                if os.path.exists(name):
                    os.unlink(name)
