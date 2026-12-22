"""Read local health and catalogues only; do not contact upstreams or issue credentials."""
import json
import os
from pathlib import Path
from urllib.request import urlopen
base = 'http://127.0.0.1:8788'
for path in ('/api/stations','/api/renfe/stations'):
    with urlopen(base+path, timeout=4) as res:
        count = len(json.load(res)['stations'])
    if not count:
        raise SystemExit('Empty catalogue: '+path)
    print(path, count, 'stations')
for name in ('/var/cache/anden-catalogues/catalogues.json','/var/cache/anden-gtfs/legs.db'):
    print(name, 'ready' if Path(name).is_file() else 'not downloaded yet (check maintenance logs)')
if not os.access(os.environ['ANDEN_STATE'], os.W_OK):
    raise SystemExit('Private state is not writable by the API')
print('Private storage writable.')
