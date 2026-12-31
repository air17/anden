import json, tempfile, time, unittest
from pathlib import Path
from unittest.mock import patch, Mock
from incident_analysis import Analysis, analyze, merge, Failure, materialize, fingerprint
from incidents import timestamp, Incidents

KEY='sk-'+'x'*32
CAT={'metro':[dict(id='1',name='Uno',lines=['2']),dict(id='2',name='Dos',lines=['2'])], 'renfe':[]}
ROW=dict(id='a',lines=['2'],text='Cambios en Uno',url='https://www.metromadrid.es/',stations=[],segment=[],kind='change',bus=False,start=None,end=None,planned=False)
RESULT=dict(index=0,kind='change',affected=['1'],stations=[],segment=[],bus=False,start=None,end=None,summary={x:'Cambios en Uno' for x in ('es','en','fr','uk','ru','zh')})

class AnalysisTest(unittest.TestCase):
    def setUp(self):
        d=tempfile.TemporaryDirectory();self.addCleanup(d.cleanup)
        self.path=Path(d.name); self.ai=Analysis(self.path)
        self.now=timestamp(time.time()).isoformat()
        self.row=dict(ROW,network='metro')
    def test_report(self):
        from incident_analysis import changes
        def row(key, **kw):
            return dict(network='metro',alert=dict(ROW,**dict(kw,id=key)))
        old=[row('a'),row('b'),row('c',stations=['1'])]
        new=[row('a',analyzedAt='later'),row('b',bus=True),row('d',stations=['2'])]
        report=changes({'rows':old},new,CAT)
        self.assertEqual([len(report[k]) for k in ('added','changed','removed')],[1,1,1])
        self.assertEqual(report['changed'][0]['diff'],{'bus':[False,True]})
        self.assertEqual(report['removed'][0]['stations'],['Uno'])
        self.assertEqual(changes({'rows':new},new,CAT)['changed'],[])
        self.assertEqual(len(changes({'rows':old},[],CAT)['removed']),3)

    def test_scheduled(self):
        feed=Mock();feed.catalogue.side_effect=CAT.get
        feed.get.side_effect=lambda n:dict(updatedAt=self.now,alerts=[ROW] if n=='metro' else [],stale=False)
        with patch('incident_analysis.extra',return_value=([],[])),patch('incident_analysis.analyze') as manual:
            self.ai.scheduled(feed,lambda messages:[RESULT])
            self.assertEqual(self.ai.status()['state'],'success')
            self.assertEqual(self.ai.saved['model'],'gpt-6.2-sol')
            self.ai.scheduled(feed,lambda messages:[])
            self.assertEqual(self.ai.status()['state'],'error')
            self.assertEqual(len(Analysis(self.path).saved['rows']),1)
            manual.assert_not_called()

    def test_preview_boundary(self):
        from incident_analysis import active_only
        start=timestamp(time.time()+7200)
        feed=dict(alerts=[dict(ROW,start=start.isoformat(),planned=True)])
        for offset,expected in [(-1801,None),(-1800,True),(-1,True),(0,False)]:
            with patch('time.time',return_value=start.timestamp()+offset):
                result=active_only(feed)
                self.assertEqual([x['planned'] for x in result['alerts']],[] if expected is None else [expected])
                if offset in (-1801,-1):self.assertLessEqual(result['refreshInMs'],1002)
        self.assertTrue(feed['alerts'][0]['planned'])

    def test_timetable_both_modes(self):
        start=timestamp(time.time()+7200);end=timestamp(start.timestamp()+3600)
        data=[dict(ROW,start=start.isoformat(),end=end.isoformat(),planned=True)]
        feed=Mock();feed.catalogue.side_effect=CAT.get
        feed.get.side_effect=lambda n:dict(alerts=data if n=='metro' else [],stale=False)
        self.ai.configure('saveKey',KEY)
        with patch('incident_analysis.extra',return_value=([],[])),patch('incident_analysis.analyze',return_value=[RESULT]):
            self.ai.start(feed);self.ai.worker.join(3)
            restored=Analysis(self.path)
            self.assertTrue(restored.apply('metro',feed.get('metro'))['alerts'][0]['planned'])
            for offset,count in [(-1801,0),(-1800,1),(-1,1),(0,1),(3599,1),(3600,0)]:
                with patch('time.time',return_value=start.timestamp()+offset):
                    self.assertEqual(len(restored.public('metro')['alerts']),count)
            self.ai.scheduled(feed,lambda _: [RESULT])
            data.clear()
            self.ai.scheduled(feed,lambda _: [])
            self.assertFalse(Analysis(self.path).saved['rows'])
            log=[json.loads(line) for line in (self.path/'analysis-history.jsonl').read_text().splitlines()]
            self.assertEqual([x['model'] for x in log],['deepseek-flash','gpt-6.2-sol','gpt-6.2-sol'])
            self.assertEqual(len(log[0]['report']['added']),1)
            self.assertEqual(len(log[-1]['report']['removed']),1)
            self.assertNotIn(KEY,str(log))

    def test_future_extra_is_private_until_start_and_removed_on_withdrawal(self):
        start=timestamp(time.time()+3*86400)
        raw=dict(self.row,id='extra:x',serviceDate=start.isoformat(),url='https://www.crtm.es/x')
        record=materialize(raw,RESULT,CAT,self.now)
        self.ai.saved={'rows':[record]}
        feed={'alerts':[]}
        self.assertTrue(self.ai.apply('metro',feed)['alerts'][0]['planned'])
        self.assertEqual(self.ai.public('metro')['alerts'],[])
        with patch('time.time',return_value=start.timestamp()):
            self.assertEqual(len(self.ai.public('metro')['alerts']),1)
        self.ai.saved={}
        self.assertEqual(self.ai.public('metro')['alerts'],[])

    def test_live_station_restriction_without_model_or_prior_analysis(self):
        live=dict(updatedAt=self.now,stale=False,alerts=[dict(ROW,kind='transferOnly',stations=[],affected=['1'],segment=[]),dict(ROW,id='delay',kind='delay')])
        with patch('incident_analysis.analyze') as ask:
            result=self.ai.public('metro',live)
            ask.assert_not_called()
        self.assertFalse(result['stale']);self.assertEqual(result['updatedAt'],self.now)
        self.assertEqual(result['alerts'][0]['kind'],'transferOnly');self.assertEqual(len(result['alerts']),1)
        self.assertEqual(result['alerts'][0]['affected'],['1']);self.assertFalse(self.ai.snapshot('metro')['alerts'])
        self.assertLessEqual(result['refreshInMs'],60000)
        valid=dict(live,alerts=[dict(ROW,kind='closure',stations=['1'],validThrough=timestamp(time.time()-1).isoformat())])
        self.assertEqual(self.ai.public('metro',valid)['alerts'],[])
    def test_station_wide_crtm_notice_without_explicit_line_numbers(self):
        row=dict(self.row,id='extra:crtm',lines=[],stations=[],text='Cierre de la estación Uno. La estación de Uno permanecerá cerrada.')
        result=materialize(row,dict(RESULT,kind='closure',lines=[],stations=['1']),CAT,self.now)['alert']
        self.assertEqual(set(result['lines']),set(CAT['metro'][0]['lines']))
        self.assertEqual(result['stations'],['1'])

    def test_secret(self):
        self.ai.configure('saveKey',KEY)
        self.assertTrue(Analysis(self.path).status()['configured'])
        self.assertNotIn(KEY,str(self.ai.status()))
        self.assertEqual(self.ai.secret.stat().st_mode & 0o777,0o600)
        self.ai.configure('saveKey','not valid')
        self.assertEqual(self.ai.secret.read_text(),KEY)
        self.ai.configure('deleteKey','');self.assertFalse(self.ai.status()['configured'])
    def test_no_default_billing(self):
        with patch('incident_analysis.requests.post') as post:
            self.ai.start(None);self.assertEqual(self.ai.status()['state'],'error');post.assert_not_called()
    def test_api(self):
        with patch('incident_analysis.requests.post') as post:
            resp=post.return_value.__enter__.return_value
            resp.status_code=200
            body={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'items':[RESULT]})}}]}
            resp.iter_content.return_value=[json.dumps(body).encode()]
            self.assertEqual(analyze(KEY,[self.row],CAT),[RESULT]);opts=post.call_args.kwargs
            self.assertNotIn(KEY,str(opts['json']));self.assertFalse(opts['allow_redirects'])
            self.assertEqual(opts['json']['model'],'deepseek-flash')
            for code in (401,402,429,500):
                resp.status_code=code
                with self.assertRaises(Failure) as err:analyze(KEY,[self.row],CAT)
                self.assertNotIn(KEY,str(err.exception))
            resp.status_code=200;resp.iter_content.return_value=[b'{}']
            with self.assertRaises(Failure):analyze(KEY,[self.row],CAT)
    def test_grounding(self):
        for fields in (dict(affected=['2']),dict(affected=['bad']),dict(stations=['1'],kind='closure'),dict(summary={'en':'not enough'}),dict(start='yesterday'),dict(kind='fake')):
            with self.subTest(fields=fields),self.assertRaises(Failure):materialize(self.row,dict(RESULT,**fields),CAT,self.now)
    def test_overlay(self):
        enriched=materialize(self.row,RESULT,CAT,self.now)
        saved={'rows':[enriched],'updatedAt':self.now}
        feed=dict(updatedAt=self.now,alerts=[ROW],stale=False)
        self.assertEqual(merge('metro',feed,saved)['alerts'][0]['affected'],['1'])
        self.assertNotIn('summary',ROW)
        for change in (dict(text='Restablecido'),dict(lines=['3']),dict(end=self.now),dict(publishedAt=self.now)):
            newer=dict(feed,alerts=[dict(ROW,**change)])
            self.assertEqual(merge('metro',newer,saved),newer)
        self.assertFalse(merge('metro',dict(feed,alerts=[]),saved)['alerts'])
    def test_manual_persistence_and_failure(self):
        self.ai.configure('saveKey',KEY)
        feed=Mock();feed.catalogue.side_effect=CAT.get
        feed.get.side_effect=lambda n:dict(updatedAt=self.now,alerts=[ROW] if n=='metro' else [],stale=False)
        with patch('incident_analysis.extra',return_value=([],[])),patch('incident_analysis.analyze',return_value=[RESULT]) as ask:
            self.ai.start(feed);self.ai.worker.join(3)
            self.assertEqual(self.ai.status()['state'],'success',self.ai.status())
            ask.side_effect=Failure('Нет ответа');self.ai.start(feed);self.ai.worker.join(3)
            self.assertEqual(self.ai.status()['state'],'error')
            reloaded=Analysis(self.path)
            self.assertIn('summary',reloaded.apply('metro',feed.get('metro'))['alerts'][0])
            self.assertNotIn(KEY,str(reloaded.status()))
            self.assertEqual(ask.call_count,2)
    def test_extra_expiry_and_dedup(self):
        a=materialize(dict(self.row,id='extra:crtm',url='https://www.crtm.es/'),RESULT,CAT,self.now)
        saved={'rows':[a]}
        feed={'alerts':[]}
        self.assertEqual(len(merge('metro',feed,saved)['alerts']),1)
        combined=merge('metro',{'alerts':[ROW]},saved)['alerts']
        self.assertEqual(len(combined),1)
        self.assertEqual(combined[0]['sources'][0]['url'],'https://www.crtm.es/')
        a['alert']['analyzedAt']=timestamp(time.time()-86401).isoformat()
        self.assertFalse(merge('metro',feed,saved)['alerts'])
    def test_no_billing_on_stale_input_and_automatic_refresh(self):
        from operations import Control
        from server import make_server
        with make_server(port=0) as http, patch('incident_analysis.analyze') as ask:
            http.incidents=Mock()
            http.incidents.get.return_value=dict(stale=True,alerts=[])
            ctl=Control(http,self.path,'http://localhost')
            ctl.run('saveKey',KEY)
            ctl.run('status'); ctl.run('all'); ctl.run('analyze')
            ctl.analysis.worker.join(3)
            self.assertEqual(ctl.run('status')['ai']['state'],'error')
            ask.assert_not_called()
    def test_partial_sources_report_without_losing_primary(self):
        self.ai.configure('saveKey',KEY)
        feed=Mock();feed.catalogue.side_effect=CAT.get
        feed.get.side_effect=lambda n:dict(updatedAt=self.now,alerts=[ROW] if n=='metro' else [],stale=False)
        failure=[dict(name='extra',ok=False,count=0)]
        with patch('incident_analysis.extra',return_value=([],failure)),patch('incident_analysis.analyze',return_value=[RESULT]):
            self.ai.start(feed);self.ai.worker.join(3)
            self.assertIn('summary',self.ai.apply('metro',feed.get('metro'))['alerts'][0])
            self.assertIn('частично',self.ai.status()['message'])
            self.assertTrue(self.ai.snapshot('metro')['partial'])
            self.assertTrue(Analysis(self.path).snapshot('renfe')['partial'])
            self.assertNotIn('partial',self.ai.public('metro'))
    def test_verified_date_cannot_be_replaced(self):
        row=dict(self.row,start='2026-12-19T00:00:00+01:00',end='2026-12-21T00:00:00+01:00')
        item=dict(RESULT,start='2026-12-01T00:00:00+01:00')
        self.assertEqual(materialize(row,item,CAT,self.now)['alert']['start'],row['start'])
    def test_unrelated_date(self):
        row=dict(self.row,text='Cambios en Uno del 17 al 19 de diciembre')
        with self.assertRaises(Failure):materialize(row,dict(RESULT,start='2026-02-13T00:00:00+01:00'),CAT,self.now)
    def test_restored_is_not_a_delay(self):
        with self.assertRaises(Failure):
            materialize(dict(self.row,text='Queda restablecida la circulación de trenes en Uno.'),RESULT,CAT,self.now)
    def test_affected_station_not_closure(self):
        with self.assertRaises(Failure):
            materialize(dict(self.row,text='Estación Uno: escaleras cerradas por obras.'),dict(RESULT,kind='closure',stations=['1']),CAT,self.now)
    def test_real_stages(self):
        self.ai.configure('saveKey',KEY)
        seen=[]
        def mark():seen.append(self.ai.status()['stage'])
        feed=Mock();feed.refresh.side_effect=mark;feed.catalogue.side_effect=CAT.get
        feed.get.side_effect=lambda n:dict(updatedAt=self.now,alerts=[ROW] if n=='metro' else [],stale=False)
        with patch('incident_analysis.extra',return_value=([],[])),patch('incident_analysis.analyze',side_effect=lambda *a:mark() or [RESULT]),patch('incident_analysis.materialize',side_effect=lambda *a:mark() or materialize(*a)),patch('incident_analysis.atomic',side_effect=lambda *a:mark()):
            self.ai.start(feed);self.ai.worker.join(3)
            self.assertEqual(seen,['collect','model','verify','save'])
            self.assertEqual(self.ai.status()['stage'],'done')
    def test_no_duplicate_running_job(self):
        from threading import Event
        gate=Event();feed=Mock();feed.refresh.side_effect=lambda:gate.wait(2)
        feed.get.return_value=dict(stale=True,alerts=[])
        self.ai.configure('saveKey',KEY);self.ai.start(feed)
        first=self.ai.worker;self.ai.start(feed)
        gate.set();first.join(3)
        self.assertIs(first,self.ai.worker)

    def test_independent_supplement_survives_primary_withdrawal_until_its_own_expiry(self):
        from incident_analysis import anchor_extras
        base=dict(self.row,text='Suspendido entre Uno y Dos',segment=['1','2'],kind='suspension')
        other=dict(base,id='extra:crtm',segment=['2','1'],text='Corte entre Dos y Uno',url='https://www.crtm.es/')
        item=dict(RESULT,kind='suspension',affected=[])
        rows=[materialize(src,item,CAT,self.now) for src in (base,other)]
        anchor_extras(rows,[base])
        saved={'rows':rows}
        self.assertEqual(len(merge('metro',{'alerts':[base]},saved)['alerts'][0]['sources']),1)
        self.assertEqual([a['id'] for a in merge('metro',{'alerts':[]},saved)['alerts']],['extra:crtm'])
        revised=dict(base,text='Cambio de horario',segment=[],kind='notice')
        self.assertEqual([a['id'] for a in merge('metro',{'alerts':[revised]},saved)['alerts']],[revised['id'],'extra:crtm'])
        rows[1]['alert']['analyzedAt']=timestamp(time.time()-86401).isoformat()
        self.assertEqual(merge('metro',{'alerts':[]},saved)['alerts'],[])

    def test_supplement_not_anchored_to_rejected_primary(self):
        from incident_analysis import anchor_extras
        base=dict(self.row,text='Suspendido entre Uno y Dos',segment=['1','2'],kind='suspension')
        other=dict(base,id='extra:crtm',segment=['2','1'],text='Corte entre Dos y Uno',url='https://www.crtm.es/')
        row=materialize(other,dict(RESULT,kind='suspension',affected=[]),CAT,self.now)
        anchor_extras([row],[base,other])
        self.assertNotIn('anchor',row)
        self.assertEqual([a['id'] for a in merge('metro',{'alerts':[]},{'rows':[row]})['alerts']],['extra:crtm'])