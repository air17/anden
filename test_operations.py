import tempfile,unittest,json,os
from pathlib import Path
from unittest.mock import patch
from server import make_server
from operations import Control
from unittest.mock import Mock

class OpsTests(unittest.TestCase):
    def test_hot_reload_and_fixed_triggers(self):
        with tempfile.TemporaryDirectory() as tmp, make_server(port=0) as http:
            path=Path(tmp)/'bundle.json'
            with patch.dict(os.environ,ANDEN_CATALOGUES=str(path)):
                ctl=Control(http,Path(tmp),'http://localhost')
            http.incidents=Mock()
            http.incidents.get.return_value=dict(stale=False,alerts=[])
            bundle={n:ctl.stations(n)['stations'] for n in ('metro','renfe')}
            bundle.update(lines={str(i):['410'] for i in range(16)},updatedAt='2026-12-17T00:00:00Z',colors={'3':'#FDD700'})
            path.write_text(json.dumps(bundle));ctl.reload()
            self.assertEqual(ctl.stations('metro')['colors'],bundle['colors'])
            previous=http.arrival_service
            path.write_text('{}');ctl.reload();self.assertIs(previous,http.arrival_service)
            path.write_text('broken');ctl.reload();self.assertIs(previous,http.arrival_service)
            ctl.run('status');self.assertFalse(list(Path(tmp).glob('refresh-*')))
            ctl.run('catalogues');self.assertTrue((Path(tmp)/'refresh-catalogues').exists())
            self.assertFalse((Path(tmp)/'refresh-gtfs').exists())
            result=ctl.run('bus_catalogues');self.assertTrue((Path(tmp)/'refresh-bus_catalogues').exists())
            self.assertEqual(result['busCatalogue']['state'],'unknown')
            self.assertGreater(result['busCatalogue']['counts']['6'],4000)
