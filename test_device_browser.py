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
        return dict(updatedAt='2026-10-12T10:35:00Z',alerts=[ROW,dict(ROW,id='b',text='Cambios en Dos')] if network=='metro' else [],stale=False)
    request=get
    def refresh(self): pass
    def catalogue(self, network): return CAT[network]


def fixture_analysis(key, batch, cats):
    if key!='sk-'+'fixture-only-00000002':
        raise Failure('Не тот тестовый ключ')
    if analyze.call_count>1:
        raise Failure('Не удалось выполнить анализ')
    time.sleep(2)  # Keep the worker active across the browser reload.
    return [dict(RESULT,summary=dict(RESULT['summary'],ru='Изменения на станции Uno')),
            dict(RESULT,affected=['2'],summary=dict(RESULT['summary'],ru='Изменения на станции Dos'))]


if __name__=='__main__':
    with tempfile.TemporaryDirectory() as tmp, make_server(port=0) as http:
        origin='http://127.0.0.1:'+str(http.server_port)
        state=Path(tmp)
        with patch.dict(os.environ,ANDEN_CATALOGUES=tmp+'/catalogues.json',ANDEN_GTFS_INDEX=tmp+'/legs.db'):
            http.control=Control(http,state,origin)
        http.incidents=FixtureFeed()
        from incident_analysis import materialize
        from incidents import timestamp
        earlier=timestamp(time.time()-3600).isoformat()
        old=materialize(dict(ROW,network='metro'),dict(RESULT,affected=[],summary=dict(
            RESULT['summary'],ru='Изменения на линии 2')),CAT,earlier)
        removed=materialize(dict(ROW,network='metro',id='c',text='Cambios en Uno y Dos'),
            dict(RESULT,affected=['1','2'],summary=dict(RESULT['summary'],ru='Изменения между Uno и Dos')),CAT,earlier)
        http.control.analysis.saved=dict(rows=[old,removed],updatedAt=earlier)
        from catalogue_update import bundled, catalogue_report, publish, DEFAULTS
        from copy import deepcopy
        from bus_catalogue_update import write_report
        write_report(http.control.bus_status.catalogues,dict(state='unchanged',checkedAt=earlier,changes={'6':{'added':0,'removed':0,'modified':0},'8':{'added':0,'removed':0,'modified':0}}))
        original=http.control.request
        def refresh(name):
            original(name)
            if name=='bus_catalogues':
                write_report(http.control.bus_status.catalogues,dict(state='unchanged',checkedAt=timestamp(time.time()).isoformat()))
            if name=='catalogues':
                old=bundled()
                new=deepcopy(old)
                new['metro'][0]['name']='Abrantes Norte'
                lines={}
                for row in new['metro']:
                    for line in row['lines']:
                        lines.setdefault(line,[]).append(row['id'])
                new.update(lines=lines,colors=DEFAULTS,updatedAt=timestamp(time.time()).isoformat())
                new['catalogueReport']=catalogue_report(old,new)
                publish(http.control.catalogues,new)
        http.control.request=refresh
        threading.Thread(target=http.serve_forever,daemon=True).start()
        with patch('incident_analysis.extra',return_value=([],[])), \
             patch('incident_analysis.analyze',side_effect=fixture_analysis) as analyze:
            subprocess.run(['npx','playwright','test','tests/device.spec.cjs','--reporter=dot'],check=True,
                           env={**os.environ,'APP_URL':origin,'ANDEN_TEST_TOKEN':issue(state)})
            assert analyze.call_count==2
        assert not http.control.analysis.status()['configured']
        assert all((state/('refresh-'+k)).exists() for k in ('catalogues','bus_catalogues','gtfs'))
        http.shutdown()