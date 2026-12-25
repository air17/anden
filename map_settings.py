"""One global, signed-admin controlled Leaflet version. No provider credentials."""
import os
import tempfile
from pathlib import Path
from threading import Lock

MODERN = '2.0.0-beta.6'
LEGACY = '1.9.4'
SUPPORTED = (MODERN, LEGACY)


class MapSettings:
    def __init__(self, directory):
        self.path = Path(directory)/'leaflet-version'
        self.lock = Lock()
        try:
            value = self.path.read_text(encoding='ascii').strip()
            self.version = value if value in SUPPORTED else LEGACY
        except FileNotFoundError:
            self.version = MODERN
        except (OSError, UnicodeError):
            self.version = LEGACY

    def current(self):
        with self.lock:
            return self.version

    def configure(self, version):
        if version not in SUPPORTED:
            raise ValueError('unsupported Leaflet version')
        with self.lock:
            fd, name = tempfile.mkstemp(prefix='.leaflet-version-',dir=self.path.parent)
            try:
                with os.fdopen(fd,'w',encoding='ascii') as f:
                    f.write(version+'\n')
                    f.flush()
                    os.fsync(f.fileno())
                os.replace(name,self.path)
                self.version = version
            finally:
                if os.path.exists(name):os.unlink(name)
