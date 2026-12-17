"""Exercise the full signed admin path without a real invitation, key or paid request."""
import time, unittest, threading
from unittest.mock import patch, Mock
import requests
import test_control
from operations import Control
from server import make_server
from test_analysis import CAT, KEY, ROW, RESULT
from incidents import timestamp


class SignedAnalysis(unittest.TestCase):
    def test_api(self):
        user=test_control.ControlTest()
        user.setUp();self.addCleanup(user.doCleanups)
        with make_server(port=0) as http:
            base='http://127.0.0.1:'+str(http.server_port)
            http.control=Control(http,user.path,base)
            http.incidents=Mock()
            http.incidents.catalogue.side_effect=CAT.get
            http.incidents.get.side_effect=lambda n:dict(updatedAt=timestamp(time.time()).isoformat(),alerts=[ROW] if n=='metro' else [],stale=False)
            http.incidents.request.side_effect=http.incidents.get.side_effect
            thread=threading.Thread(target=http.serve_forever,daemon=True);thread.start()
            try:
                def submit(action,token='',status=200):
                    resp=requests.post(base+'/api/admin',headers={'Origin':base},json=user.signed(action,token),timeout=4)
                    self.assertEqual(resp.status_code,status)
                    self.assertEqual(resp.headers['Cache-Control'],'no-store')
                    self.assertNotIn(KEY,resp.text)
                    return resp.json().get('ai',{})
                submit('saveKey',KEY,403);submit('analyze','',403)
                submit('enroll',user.token)
                self.assertFalse(submit('status')['configured'])
                self.assertEqual(submit('analyze')['state'],'error')
                self.assertTrue(submit('saveKey',KEY)['configured'])
                with patch('incident_analysis.extra',return_value=([],[])),patch('incident_analysis.analyze',return_value=[RESULT]) as ask:
                    submit('analyze')
                    worker=http.control.analysis.worker
                    assert worker is not None
                    worker.join(3)
                    self.assertEqual(submit('status')['state'],'success')
                    for i in range(2):
                        res=requests.get(base+'/api/incidents?network=metro',timeout=4)
                        self.assertNotIn(KEY,res.text)
                        self.assertEqual(res.json()['alerts'][0]['summary'],RESULT['summary'])
                    self.assertEqual(ask.call_count,1)
                    submit('all')
                    http.incidents.request.assert_not_called()
                    http.incidents.refresh.assert_called_once()
                    http.incidents.get.side_effect=lambda n:dict(alerts=[],stale=False)
                    res=requests.get(base+'/api/incidents?network=metro',timeout=4)
                    self.assertEqual(res.json()['alerts'][0]['summary'],RESULT['summary'])
                    self.assertEqual(len(submit('status')['current']),1)
                self.assertFalse(submit('deleteKey')['configured'])
            finally:
                http.shutdown();thread.join(2)
