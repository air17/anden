import threading
import unittest
from unittest.mock import Mock
import requests
import server

class UsageHTTPTests(unittest.TestCase):
    def setUp(self):
        self.http=server.make_server('127.0.0.1',0)
        self.http.usage_log=Mock()
        self.thread=threading.Thread(target=self.http.serve_forever,daemon=True);self.thread.start()
        self.base=f'http://127.0.0.1:{self.http.server_port}'
    def tearDown(self):
        self.http.shutdown();self.http.server_close();self.thread.join()
    def test_api_logs_canonical_station_and_ui_language(self):
        r=requests.get(self.base+'/api/stations',headers={'User-Agent':'TestDevice','X-Anden-Client-IP':'203.0.113.8','X-Anden-Language':'ru','X-Anden-Language-Mode':'auto','X-Anden-Station-Id':'410','X-Anden-Station-Name':'fake'},timeout=3)
        self.assertEqual(r.status_code,200)
        args=self.http.usage_log.record.call_args
        self.assertEqual(args.args,('203.0.113.8','TestDevice'))
        self.assertEqual(args.kwargs['metadata'],{'language':'ru','language_mode':'auto','station_id':'410','station_name':'Almendrales','network':'metro'})
    def test_pages_and_assets_do_not_create_usage_records(self):
        for path in ['/', '/renfe/', '/app.mjs', '/sw.js', '/style.css']:
            requests.get(self.base+path,headers={'User-Agent':'TestDevice','X-Anden-Language':'ru','X-Anden-Language-Mode':'auto'},timeout=3)
        self.http.usage_log.record.assert_not_called()
    def test_api_without_app_language_metadata_is_not_logged(self):
        requests.get(self.base+'/api/stations',timeout=3)
        self.http.usage_log.record.assert_not_called()
    def test_unknown_api_and_head_are_not_logged(self):
        headers={'X-Anden-Language':'ru','X-Anden-Language-Mode':'auto'}
        requests.get(self.base+'/api/not-real',headers=headers,timeout=3)
        requests.head(self.base+'/api/stations',headers=headers,timeout=3)
        self.http.usage_log.record.assert_not_called()
    def test_logging_failure_does_not_break_application(self):
        self.http.usage_log.record.side_effect=OSError('simulated full disk')
        r=requests.get(self.base+'/api/stations',headers={'X-Anden-Language':'en','X-Anden-Language-Mode':'manual'},timeout=3)
        self.assertEqual(r.status_code,200)
    def test_bad_language_values_are_not_logged(self):
        requests.get(self.base+'/api/renfe/stations',headers={'X-Anden-Language':'xx','X-Anden-Language-Mode':'arbitrary','X-Anden-Station-Id':'35702'},timeout=3)
        self.http.usage_log.record.assert_not_called()
    def test_cercanias_app_request_is_logged(self):
        requests.get(self.base+'/api/renfe/stations',headers={'X-Anden-Language':'en','X-Anden-Language-Mode':'manual','X-Anden-Station-Id':'35702'},timeout=3)
        data=self.http.usage_log.record.call_args.kwargs['metadata']
        self.assertEqual(data['station_name'],'Doce de Octubre');self.assertEqual(data['network'],'renfe')
    def test_french_and_chinese_are_accepted_by_usage_filter(self):
        for language in ('fr', 'zh'):
            requests.get(self.base+'/api/stations',headers={'X-Anden-Language':language,'X-Anden-Language-Mode':'auto','X-Anden-Station-Id':'410'},timeout=3)
            self.assertEqual(self.http.usage_log.record.call_args.kwargs['metadata']['language'],language)
