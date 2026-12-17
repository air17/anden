"""Run signed admin tests against a temporary private directory, never production."""
import os, subprocess, tempfile, threading, time
from pathlib import Path
from unittest.mock import patch
from server import make_server
from operations import Control
from admin_control import issue
from incident_analysis import Failure
from test_analysis import CAT, ROW, RESULT


class FixtureFeed:
    def get(self, network):
        return dict(updatedAt='2026-10-12T10:35:00Z',alerts=[ROW] if network=='metro' else [],stale=False)
    request=get
    def refresh(self): pass
    def catalogue(self, network): return CAT[network]


def fixture_analysis(key, batch, cats):
    if key!='sk-'+'fixture-only-00000002':
        raise Failure('Не тот тестовый ключ')
    if analyze.call_count>1:
        raise Failure('Не удалось выполнить анализ')
    time.sleep(2)  # Keep the worker active across the browser reload.
    return [RESULT]


if __name__=='__main__':
    with tempfile.TemporaryDirectory() as tmp, make_server(port=0) as http:
        origin='http://127.0.0.1:'+str(http.server_port)
        state=Path(tmp)
        with patch.dict(os.environ,ANDEN_CATALOGUES=tmp+'/catalogues.json',ANDEN_GTFS_INDEX=tmp+'/legs.db'):
            http.control=Control(http,state,origin)
        http.incidents=FixtureFeed()
        threading.Thread(target=http.serve_forever,daemon=True).start()
        with patch('incident_analysis.extra',return_value=([],[])), \
             patch('incident_analysis.analyze',side_effect=fixture_analysis) as analyze:
            subprocess.run(['npx','playwright','test','tests/device.spec.cjs','--reporter=dot'],check=True,
                           env={**os.environ,'APP_URL':origin,'ANDEN_TEST_TOKEN':issue(state)})
            assert analyze.call_count==2
        assert not http.control.analysis.status()['configured']
        assert all((state/('refresh-'+k)).exists() for k in ('catalogues','gtfs'))
        http.shutdown()
