"""Public bus alerts: no network or private state on HTTP reads."""
from datetime import datetime,timedelta
from pathlib import Path
import tempfile
from unittest import TestCase
from unittest.mock import patch

import bus_incident_feed as b
import maintenance as m

NOW=datetime(2026,12,26,9,0,tzinfo=b.MADRID)
def proto():
    f=b.gtfs_realtime_pb2.FeedMessage()
    f.header.gtfs_realtime_version='2.0';f.header.timestamp=int(NOW.timestamp())
    for i,(start,end,title) in enumerate([
        (-60,60,'Desvío de la línea A'),(-60,60,'Desvío de la línea A'),
        (300,600,'Servicio previsto'),(-300,-1,'Aviso finalizado')]):
        e=f.entity.add();e.id=str(i)
        p=e.alert.active_period.add();p.start=int(NOW.timestamp())+start;p.end=int(NOW.timestamp())+end
        e.alert.header_text.translation.add(text=title,language='es')
        e.alert.description_text.translation.add(text='Información del operador',language='es')
        e.alert.informed_entity.add(route_id='999')
    return f.SerializeToString()

def crtm():
    return b'''<h2>Estado del sistema de transporte <span>26/12/26 09:00 h</span></h2>
<div class="contAvisosInfo">
<div><span><h3>Autobuses EMT: Estado en tiempo real</h3></span></div>
<div><p class="avisoInfo" id="26_12_2026 Aviso EMT"><a class="a" href="/aviso-emt">Aviso EMT</a></p></div>
<div><h3 id="26_12_2026 Desvio EMT e Interurbanas">Desvio EMT e Interurbanas</h3><p>De 16:30 a 21:00 horas, cambio de ruta.</p></div>
<div><h3 id="23_04_2025 Obras EMT e Interurbanas">Obras EMT e Interurbanas</h3><p><a href="/obras-m607">Mas informacion</a></p></div>
<div><h3>Metro: Estado en tiempo real</h3></div><div><p class="avisoInfo" id="metro">No es bus</p></div>
<div><h3>Autobuses Interurbanos: Estado en tiempo real</h3></div>
<div><p class="avisoInfo" id="regional"><a href="/aviso-regional">Aviso interurbano</a></p></div></div>'''

class BusNotices(TestCase):
    def test_emt_dedup_plan_end_and_no_fake_route_ids(self):
        data=b.parse_emt(proto(),NOW)
        self.assertEqual(len(data['alerts']),2)
        self.assertEqual(data['alerts'][0]['lines'],[])
        self.assertFalse(data['partial'])
        d=b.current(data,NOW)
        self.assertEqual([x['planned'] for x in d['alerts']],[False,True])
        self.assertEqual(len(b.current(data,NOW+timedelta(seconds=61))['alerts']),1)
        self.assertTrue(b.current(data,NOW+timedelta(minutes=46))['stale'])
        with self.assertRaises(ValueError):b.parse_emt(proto(),NOW+timedelta(hours=1))
    def test_crtm_mixed_and_old_open_works(self):
        info=b.parse_crtm(crtm(),NOW)
        self.assertEqual(len(info['emt']['alerts']),3)
        self.assertEqual(len(info['regional']['alerts']),3)
        self.assertTrue(info['regional']['partial'])
        shared=info['regional']['alerts'][0]
        self.assertEqual(shared['start'],'2026-12-26T16:30:00+01:00')
        self.assertEqual(shared['end'],'2026-12-26T21:00:00+01:00')
        self.assertTrue(b.current(info['regional'],NOW)['alerts'][0]['planned'])
        self.assertIsNone(info['regional']['alerts'][1]['start'])
        self.assertEqual(info['regional']['alerts'][1]['url'],'https://www.crtm.es/obras-m607')
        self.assertNotIn('No es bus',str(info))
        with self.assertRaises(ValueError):b.parse_crtm(crtm().replace(b'Autobuses Interurbanos:',b'Other:'),NOW)
    def test_public_read_preserves_source_and_never_fetches(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            with patch.object(b,'fetch',side_effect=lambda u,**kw:proto() if u==b.EMT else crtm()):
                self.assertEqual(b.publish(root,NOW),2)
            before=(root/b.FILE).read_bytes()
            with patch.object(b,'fetch',side_effect=AssertionError('no public fetch')):
                data=b.public_bus_incidents(root,NOW)
                self.assertEqual(len(data['emt']['alerts']),2)
                self.assertEqual(len(data['regional']['alerts']),3)
            with patch.object(b,'fetch',side_effect=ValueError('broken')):self.assertEqual(b.publish(root,NOW),0)
            self.assertEqual((root/b.FILE).read_bytes(),before)
            self.assertTrue(b.public_bus_incidents(root,NOW+timedelta(hours=1))['emt']['stale'])
    def test_partial_source_failure_and_empty(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            self.assertTrue(b.public_bus_incidents(root,NOW)['emt']['stale'])
            def fetch(url,**kwargs):
                if url==b.EMT:raise ValueError('failed')
                return crtm()
            with patch.object(b,'fetch',side_effect=fetch):self.assertEqual(b.publish(root,NOW),1)
            data=b.public_bus_incidents(root,NOW)
            self.assertTrue(data['emt']['partial'])
            self.assertEqual(len(data['emt']['alerts']),3)
            self.assertFalse(data['regional']['stale'])
    def test_interval_slot_and_independent_marker(self):
        self.assertEqual(m.slot('bus_incidents',NOW+timedelta(minutes=7)).isoformat(),NOW.isoformat())
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);target=root/b.FILE
            with patch.dict(m.OUTPUT,bus_incidents=target),patch.object(m,'REQUESTS',root),patch.object(m,'execute',return_value=False) as f:
                # A previous slot failure isn't retried in the same slot.
                now=datetime.now(b.MADRID)
                m.tick('bus_incidents',now);m.tick('bus_incidents',now)
                self.assertEqual(f.call_count,1)
                self.assertTrue((root/'.last-bus-incidents-attempt').is_file())
                self.assertFalse((root/'.last-attempt').exists())
