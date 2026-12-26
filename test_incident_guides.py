"""Public, no-JS incident pages are honest about time, language and coverage."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import Mock, patch
from html.parser import HTMLParser
import threading
import unittest
from urllib.request import Request, urlopen
from http.server import ThreadingHTTPServer

from aiohttp.test_utils import TestClient, TestServer
from async_api import create_app
from server import services, Handler
import incident_guides as g


class Tags(HTMLParser):
    def __init__(self,body):
        super().__init__();self.tags=[];self.feed(body.decode())
    def handle_starttag(self,k,attrs):self.tags.append((k,dict(attrs)))
    def values(self,k,a):return [v.get(a) for name,v in self.tags if name==k]
    def links(self,rel):return [v for k,v in self.tags if k=='link' and v.get('rel')==rel]


def clock(minutes=0):return (datetime.now(g.MADRID)+timedelta(minutes=minutes)).isoformat()

def row(id_,es,minutes=None,end=None,**kw):
    return dict(id=id_,lines=['6'],text=es,url='https://www.metromadrid.es/es/linea/linea-6',
                start=clock(minutes) if minutes is not None else None,end=clock(end) if end is not None else None,**kw)


class IncidentsPages(unittest.TestCase):
    def test_graph(self):
        store=g.IncidentGuides(services())
        self.assertEqual(len(g.PATHS),18)
        for key,(lang,net) in g.PATHS.items():
            body=store.get(key);html=Tags(body)
            self.assertEqual(html.values('html','lang'),[g.TAG.get(lang,lang)])
            self.assertEqual(html.links('canonical')[0]['href'],g.ORIGIN+key)
            self.assertEqual({(v['hreflang'],v['href']) for v in html.links('alternate')},
                {(g.TAG.get(l,l),g.ORIGIN+g.path(l,net,'incidents')) for l in g.LANGS}|{('x-default',g.ORIGIN+g.path('es',net,'incidents'))})
            self.assertIn(g.board(lang,net),html.values('a','href'))
            self.assertIn(f'/{lang}/{net}/hours/',html.values('a','href'))
            # No transport calls, no counters implying zero incidents on cold start.
            self.assertNotIn(b'fetch(',body)
            if net!='bus':
                self.assertIn(g.COPY[lang][13].encode(),body)
                self.assertNotIn(g.COPY[lang][12].encode(),body)
        self.assertIsNone(store.get('/api/guide/de/renfe/incidents/'))

    def test_rail_snapshot_dates_dedup_and_localized_source(self):
        http=services()
        alert=row('a','Mensaje <script>siempre</script>',-25,35,summary={'fr':'Un train sans arrêt.'})
        closed=row('gone','Terminada',-55,-5)
        upcoming=row('soon','Obras próximas',15,60)
        duplicate=dict(alert,summary=None)
        rawdelay=row('delay','Retrasos en C1',None,40,kind='delay')
        http.control=SimpleNamespace(analysis=Mock())
        http.control.analysis.snapshot.return_value=dict(alerts=[alert,closed,upcoming],stale=False,partial=True,updatedAt=clock(-10))
        http.incidents=Mock()
        http.incidents.get.return_value=dict(alerts=[duplicate,rawdelay],stale=False,updatedAt=clock(-1))
        store=g.IncidentGuides(http);key=g.path('fr','metro','incidents')
        body=store.get(key).decode()
        self.assertIn('Un train sans arrêt.',body)
        self.assertIn('Avis original en espagnol',body)
        self.assertIn('&lt;script&gt;siempre&lt;/script&gt;',body)
        self.assertNotIn('<script>siempre',body)
        self.assertEqual(body.count('Mensaje &lt;script'),1)
        self.assertNotIn('Terminada',body)
        self.assertIn('À venir',body);self.assertIn('Obras próximas',body)
        self.assertIn('Retrasos en C1',body);self.assertIn('sans horaires confirmés',body)
        self.assertIn('Couverture partielle',body)
        self.assertIn('data-nosnippet',body)
        self.assertIn('CET' if datetime.now(g.MADRID).dst()==timedelta(0) else 'CEST',body)
        self.assertEqual(store.get(key).decode(),body)
        http.control.analysis.snapshot.assert_called_once_with('metro')
        http.incidents.get.assert_called_once_with('metro')
        http.incidents.refresh.assert_not_called();http.control.analysis.start.assert_not_called()

    def test_bus_stale_and_valid_are_separate(self):
        first={'alerts':[dict(text='Desvío en 14',lines=['14'],url='https://www.emtmadrid.es/EMTBUS/Incidencias',start=clock(-3))],
               'stale':False,'updatedAt':clock(-1)}
        second={'alerts':[dict(text='Último aviso 471',url='javascript:alert(1)')], 'stale':True,'updatedAt':clock(-500)}
        bus=Mock(return_value={'emt':first,'regional':second})
        with patch.dict('sys.modules',bus_incident_feed=SimpleNamespace(public_bus_incidents=bus)):
            body=g.IncidentGuides(services()).get(g.path('es','bus','incidents')).decode()
        self.assertIn('Desvío en 14',body);self.assertIn('Último aviso 471',body)
        self.assertIn('Últimos avisos (sin confirmar)',body);self.assertNotIn('javascript:',body)
        self.assertNotIn(g.COPY['es'][12],body)
        self.assertIn('Líneas: 14',body);bus.assert_called_once_with()

    def test_stale_never_ok(self):
        c=g.COPY['en']
        for info in (g.unknown(),dict(alerts=[],stale=True,updatedAt=clock(-1600)),dict(alerts=[],partial=True,stale=False,updatedAt=clock(-10))):
            self.assertNotIn(c[12],g.panel('test',info,'en',c,{}))
        self.assertIn(c[12],g.panel('test',dict(alerts=[],stale=False,updatedAt=clock()),'en',c,{}))

    def test_legacy_http(self):
        with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
            server.usage_log=None
            threading.Thread(target=server.serve_forever,daemon=True).start()
            try:
                url='http://127.0.0.1:%s/api/guide/ru/metro/incidents/'%server.server_port
                with urlopen(url) as r:self.assertIn(g.COPY['ru'][13],r.read().decode())
                with urlopen(Request(url,method='HEAD')) as r:self.assertEqual(r.read(),b'')
            finally:server.shutdown()


class IncidentsHTTP(unittest.IsolatedAsyncioTestCase):
    async def test_real_route_and_public_status_without_upstream(self):
        http=services()
        async with TestClient(TestServer(create_app(http))) as client:
            with patch('requests.get',side_effect=AssertionError('unexpected upstream')):
                for net in ('metro','renfe','bus'):
                    p=g.path('es',net,'incidents')
                    req=await client.get(p)
                    self.assertEqual(req.status,200);self.assertIn('text/html',req.headers['Content-Type'])
                    self.assertEqual(req.headers['Cache-Control'],'public, max-age=15')
                    self.assertIn('Incidencias y avisos',await req.text())
                    req=await client.head(p);self.assertEqual(req.status,200);self.assertEqual(await req.read(),b'')
            self.assertEqual((await client.get('/api/guide/es/invalid/incidents/')).status,404)
            self.assertEqual((await client.get('/api/guide/es/metro/incidents/bad/')).status,404)
            self.assertEqual((await client.post(g.path('en','renfe','incidents'))).status,404)
            req=await client.get('/api/incidents?network=metro')
            self.assertEqual(req.status,200);self.assertIn('application/json',req.headers['Content-Type'])
