import asyncio
import json
import sqlite3
from datetime import datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
import threading
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec

import push_service as p


def registration(url='https://fcm.googleapis.com/fcm/send/fixture', token=None, stations=None, lines=None):
    private = ec.generate_private_key(ec.SECP256R1())
    public = private.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return dict(subscription=dict(endpoint=url,keys=dict(p256dh=p.encode(public),auth=p.encode(b'a'*16))),
                token=token or p.encode(b'b'*32), stations=stations if stations is not None else ['metro:410'],
                lines=lines if lines is not None else ['metro:3'], language='es')


def event(**kwargs):
    alert=dict(kind='suspension',stations=[],lines=['3'],segment=['1','2'],
               start='2026-12-23T12:00:00+01:00',end='2026-12-24T00:00:00+01:00',
               summary={'es':'Sin servicio en un tramo de línea 3.'})
    return dict(alert, **kwargs)



def hours_alert(**kwargs):
    alert=dict(kind='change',stations=[],affected=[],lines=['3'],segment=[],networkWide=False,
               start='2026-12-24T00:00:00+01:00',end='2026-12-25T01:30:00+01:00',
               closing='22:00',summary={'es':'Horario especial.'})
    return dict(alert, **kwargs)

def date(value):
    return datetime.fromisoformat(value).astimezone(p.MADRID)


def fake_control(directory):
    lock = threading.RLock()
    empty = {'alerts':[], 'stale':False}
    analysis = SimpleNamespace(lock=lock, snapshot=lambda _:empty)
    return SimpleNamespace(directory=Path(directory), origin='https://anden.example', analysis=analysis,
        reload=lambda:None, stations=lambda n: {'stations':[{'id':'410','lines':['3']}] if n=='metro' else []})


def configure(directory):
    key = ec.generate_private_key(ec.SECP256R1())
    (Path(directory)/'push-vapid.pem').write_bytes(key.private_bytes(serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,serialization.NoEncryption()))
    (Path(directory)/'push-subject.txt').write_text('mailto:test@example.com')


class StoreTest(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.store = p.Store(Path(self.temp.name)/'push.sqlite3')
        self.reg = registration()
        self.url = self.reg['subscription']['endpoint']
        self.valid = {'metro:410'}, {'metro:3','renfe:C4','renfe:C4a','renfe:C4b'}
        self.store.save(self.reg,*self.valid)

    def test_owner_and_targets(self):
        forged=dict(self.reg,token=p.encode(b'x'*32))
        with self.assertRaises(p.Forbidden):
            self.store.save(forged,*self.valid)
        with self.assertRaises(p.Forbidden):
            self.store.remove(self.url,forged['token'])
        with self.assertRaises(p.Invalid):
            self.store.save(dict(self.reg,stations=['metro:unknown']),*self.valid)
        self.store.save(dict(self.reg,stations=[],lines=['renfe:C4b']),*self.valid)
        row,_ = self.store.ready(self.url,'event',0)
        self.assertEqual(json.loads(row['stations']),[])
        self.assertEqual(json.loads(row['lines']),['renfe:C4b'])
        self.store.remove(self.url,self.reg['token'])
        self.assertEqual(self.store.subscriptions(),[])
        self.store.remove(self.url,self.reg['token']) # idempotent

    def test_removed_targets_do_not_block_remaining_watches(self):
        self.store.save(dict(self.reg, stations=['metro:410','metro:999'],
                             lines=['metro:3','metro:99','renfe:C4b','renfe:C99']), *self.valid)
        row,_ = self.store.ready(self.url,'event',0)
        self.assertEqual(json.loads(row['stations']), ['metro:410'])
        self.assertEqual(json.loads(row['lines']), ['metro:3','renfe:C4b'])
        for field, values in [('stations', ['metro:unknown']), ('stations', ['metro:999']*401),
                              ('lines', ['bogus:C5']), ('lines', ['renfe:C99']*41),
                              ('stations', [None]), ('lines', 'metro:3')]:
            with self.subTest(field=field, values=values[:3]), self.assertRaises(p.Invalid):
                self.store.save(dict(self.reg, **{field:values}), *self.valid)
        self.store.save(dict(self.reg, stations=['metro:999'], lines=['metro:99']), *self.valid)
        row,_ = self.store.ready(self.url,'event',0)
        self.assertEqual(json.loads(row['stations']), [])
        self.assertEqual(json.loads(row['lines']), [])

    def test_reject_arbitrary_urls_and_bad_keys(self):
        for url in ('http://fcm.googleapis.com/fcm/send/a','https://127.0.0.1/x',
                    'https://fcm.googleapis.com.evil.example/fcm/send/fixture',
                    'https://fcm.googleapis.com@127.0.0.1/fcm/send/a',
                    'https://fcm.googleapis.com:443/fcm/send/a','https://fcm.googleapis.com/fcm/send/a#b',
                    'https://fcm.googleapis.com/other','https://a.notify.windows.com.evil.example/w/?token=1',
                    'https://web.push.apple.com.evil.example/token','https://web.push.apple.com:444/token',
                    'https://web.push.apple.com@127.0.0.1/token','https://evilpush.apple.com/token','https://push.apple.com/token'):
            with self.subTest(url=url), self.assertRaises(p.Invalid):
                self.store.save(registration(url=url),*self.valid)
        invalid=registration()
        invalid['subscription']['keys']['p256dh']=p.encode(b'x'*65)
        with self.assertRaises(p.Invalid):
            self.store.save(invalid,*self.valid)
        for url in ('https://updates.push.services.mozilla.com/wpush/v2/a',
                    'https://web.push.apple.com/token','https://region.web.push.apple.com/token','https://wns2-par01p.notify.windows.com/w/?token=a'):
            self.assertEqual(p.endpoint(url),url)

    def test_notification_retry_dedup_removal(self):
        row,n = self.store.ready(self.url,'event',0)
        self.store.outcome(row,'event',False,n,0)
        self.assertIsNone(self.store.ready(self.url,'event',59))
        row,n = self.store.ready(self.url,'event',60)
        self.assertEqual(n,1)
        self.store.outcome(row,'event',True,n,60)
        reopened=p.Store(self.store.path)
        self.assertIsNone(reopened.ready(self.url,'event',10**7))
        reopened.prune({'event'}, 10**7)
        self.assertIsNone(reopened.ready(self.url,'event',10**7))
        reopened.prune(set(), 10**7)
        self.assertIsNone(reopened.ready(self.url,'event',10**7 + 1))
        reopened.prune(set(), 10**7 + p.MISSING_EVENT_GRACE)
        self.assertIsNotNone(reopened.ready(self.url,'event',10**7))
        reopened.remove(self.url,self.reg['token'])
        reopened.outcome(row,'event',True,n,100)
        self.assertIsNone(reopened.ready(self.url,'event',100))

    def test_grace_reappearance_restarts_clock_but_absent_ticks_do_not(self):
        row, n = self.store.ready(self.url, 'e', 0)
        self.store.outcome(row, 'e', True, n, 0)
        start, window = 3_000_000, p.MISSING_EVENT_GRACE
        self.store.prune({'e'}, start)  # long-lived event is never aged from send time
        self.assertIsNone(self.store.ready(self.url, 'e', start))
        self.store.prune(set(), start)
        self.store.prune(set(), start + 30)
        reopened = p.Store(self.store.path)
        reopened.prune({'e'}, start + window - 1)
        self.assertIsNone(reopened.ready(self.url, 'e', start + window))
        second = start + window
        reopened.prune(set(), second)
        reopened.prune(set(), second + window - 1)
        self.assertIsNone(reopened.ready(self.url, 'e', second + window - 1))
        # No worker at the deadline: reappearance itself must start a new episode.
        reopened.prune({'e'}, second + window)
        self.assertIsNotNone(reopened.ready(self.url, 'e', second + window))
        with reopened.db() as db:
            self.assertEqual(list(db.execute('SELECT * FROM push_missing_events')), [])

    def test_legacy_ledger_upgrade_is_additive_and_idempotent(self):
        path = Path(self.temp.name) / 'legacy.sqlite3'
        # Exact pre-upgrade tables, created without running the new initializer.
        with sqlite3.connect(path) as old:
            old.executescript("""
                CREATE TABLE subscribers(endpoint TEXT PRIMARY KEY, owner TEXT NOT NULL,
                    subscription TEXT NOT NULL, stations TEXT NOT NULL, lines TEXT NOT NULL,
                    language TEXT NOT NULL);
                CREATE TABLE delivered(endpoint TEXT NOT NULL REFERENCES subscribers(endpoint)
                    ON DELETE CASCADE, event TEXT NOT NULL, sent INTEGER NOT NULL,
                    retry_after REAL NOT NULL, attempts INTEGER NOT NULL, PRIMARY KEY(endpoint,event));
            """)
            old.execute('INSERT INTO subscribers VALUES (?,?,?,?,?,?)',
                        (self.url,'fixture','{}','[]','[]','es'))
            old.execute('INSERT INTO delivered VALUES (?,?,?,?,?)', (self.url,'legacy',1,0,1))
        upgraded = p.Store(path)
        upgraded.prune(set(), 1)
        upgraded = p.Store(path)
        upgraded.prune({'legacy'}, p.MISSING_EVENT_GRACE)
        self.assertIsNone(upgraded.ready(self.url, 'legacy', p.MISSING_EVENT_GRACE))

    def test_repeat_dropouts_per_endpoint_and_material_changes(self):
        now = date('2026-12-24T10:00:00+01:00')
        original = event(kind='closure', stations=['410'], start=None, end=None)
        alerts = [original]
        feeds = {'metro':{'alerts':alerts, 'stale':False}, 'renfe':{'alerts':[], 'stale':False}}
        analysis = SimpleNamespace(lock=threading.RLock(), snapshot=feeds.get)
        send = Mock(return_value=201)
        run = p.Dispatcher(self.store, analysis, send).dispatch
        run(now)
        self.assertEqual(send.call_count, 1)  # same subscriber, matching station AND line
        alerts.clear()
        run(now + timedelta(minutes=1))
        reg2 = registration(url='https://fcm.googleapis.com/fcm/send/another')
        self.store.save(reg2, *self.valid)
        revised = dict(original, id='reworded', summary={'es':'Una redacción distinta.'})
        alerts[:] = [revised]
        run(now + timedelta(hours=12))
        self.assertEqual([c.args[0]['endpoint'] for c in send.call_args_list],
                         [self.url, reg2['subscription']['endpoint']])
        alerts[:] = [dict(revised, end='2026-12-30T00:00:00+01:00')]
        run(now + timedelta(hours=13))
        self.assertEqual(send.call_count, 4)  # changed time is still actionable for both
        alerts.clear()
        absent = now + timedelta(hours=14)
        run(absent)
        run(absent + timedelta(seconds=p.MISSING_EVENT_GRACE))  # expired while absent
        alerts[:] = [original]
        run(absent + timedelta(seconds=p.MISSING_EVENT_GRACE+1))
        self.assertEqual(send.call_count, 6)

    def test_second_network_stays_independent_of_missing_fingerprint(self):
        now = date('2026-12-24T10:00:00+01:00')
        self.store.save(dict(self.reg, lines=['metro:3','renfe:C4a']), *self.valid)
        metro = event(start=None, end=None)
        renfe = event(start=None,end=None,lines=['C4'],segment=[])
        feeds = {'metro':{'alerts':[metro], 'stale':False}, 'renfe':{'alerts':[renfe], 'stale':False}}
        send = Mock(return_value=201)
        run = p.Dispatcher(self.store, SimpleNamespace(lock=threading.RLock(),snapshot=feeds.get),send).dispatch
        run(now)
        self.assertEqual(send.call_count, 2)
        feeds['metro']['alerts'].clear()
        run(now + timedelta(minutes=5))
        run(now + timedelta(days=2))
        feeds['metro']['alerts'].append(metro)
        run(now + timedelta(days=2,minutes=1))
        self.assertEqual([x.args[1]['network'] for x in send.call_args_list], ['metro','renfe','metro'])

    def test_unknown_coverage_is_not_withdrawal(self):
        now = date('2026-12-24T10:00:00+01:00')
        alerts = [event(start=None,end=None)]
        feeds = {'metro':{'alerts':alerts,'stale':False},'renfe':{'alerts':[],'stale':False}}
        send = Mock(return_value=201)
        run = p.Dispatcher(self.store, SimpleNamespace(lock=threading.RLock(),snapshot=feeds.get),send).dispatch
        run(now)
        alerts.clear()
        for n, other in enumerate([None, {}, {'stale':False}, {'stale':True,'alerts':[]},
                                   {'stale':False,'alerts':[], 'partial':True}]):
            feeds['renfe'] = other
            run(now + timedelta(days=n+1))
            with self.store.db() as db:
                self.assertEqual(list(db.execute('SELECT * FROM push_missing_events')), [])
        feeds['renfe'] = {'alerts':[], 'stale':False}
        alerts[:] = [event(start=None,end=None)]
        run(now + timedelta(days=7))
        self.assertEqual(send.call_count, 1)

    def test_stale_cannot_expire_known_absence_and_failed_sends_are_not_deliveries(self):
        now = date('2026-12-24T10:00:00+01:00')
        alerts = [event(start=None,end=None)]
        feeds = {'metro':{'alerts':alerts,'stale':False},'renfe':{'alerts':[], 'stale':False}}
        send = Mock(return_value=201)
        run = p.Dispatcher(self.store, SimpleNamespace(lock=threading.RLock(),snapshot=feeds.get),send).dispatch
        run(now)
        alerts.clear()
        run(now + timedelta(seconds=1))
        feeds['renfe']['stale'] = True
        run(now + timedelta(days=2))
        with self.store.db() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM delivered').fetchone()[0], 1)
        # Repeated stale polls do not extend the clock either.
        feeds['renfe']['stale'] = False
        alerts[:] = [event(start=None,end=None)]
        run(now + timedelta(days=3))
        self.assertEqual(send.call_count, 2)
        row, n = self.store.ready(self.url,'failed',0)
        self.store.outcome(row,'failed',False,n,0)
        self.store.prune(set(), 10)
        self.assertIsNotNone(self.store.ready(self.url,'failed',11))
        with self.store.db() as db:
            self.assertIsNone(db.execute("SELECT event FROM push_missing_events WHERE event='failed'").fetchone())
        self.store.remove(self.url,self.reg['token'])
        with self.store.db() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM push_missing_events').fetchone()[0], 0)

    def test_dispatch_schedule_and_line_away_from_subscribed_station(self):
        alerts=[event()]
        analysis=SimpleNamespace(lock=threading.RLock(),
            snapshot=lambda n: {'alerts':alerts if n=='metro' else [],'stale':False})
        sender=Mock(return_value=201)
        dispatcher=p.Dispatcher(self.store,analysis,sender)
        dispatcher.dispatch(date('2026-12-22T23:59:00+01:00'))
        dispatcher.dispatch(date('2026-12-23T07:59:59+01:00'))
        sender.assert_not_called()
        dispatcher.dispatch(date('2026-12-23T08:00:00+01:00'))
        dispatcher.dispatch(date('2026-12-23T09:00:00+01:00'))
        self.assertEqual(sender.call_count,1)
        message=sender.call_args.args[1]
        self.assertNotIn('station',message) # a different section is not this station's closure
        self.assertEqual(message['network'],'metro')
        self.assertEqual(message['body'],alerts[0]['summary']['es'])
        # A newly-worded supplemental report of same event is not a new closure.
        alerts.append(dict(alerts[0],id='extra:updated',url='https://irrelevant.example'))
        dispatcher.dispatch(date('2026-12-23T10:00:00+01:00'))
        self.assertEqual(sender.call_count,1)
        # A material time change is an update; an explicitly closed station can open its board.
        alerts[:]=[event(kind='closure',stations=['410'],lines=['3'],start='2026-12-23T14:00:00+01:00')]
        dispatcher.dispatch(date('2026-12-23T10:01:00+01:00'))
        self.assertEqual(sender.call_count,2)
        self.assertEqual(sender.call_args.args[1]['station'],'410')

    def test_stale_expired_muted_unexpected_and_revoked(self):
        alerts=[event(start=None,end=None)]
        stale=True
        analysis=SimpleNamespace(lock=threading.RLock(),snapshot=lambda n: {'alerts':alerts if n=='metro' else [],'stale':stale})
        sender=Mock(return_value=410)
        dispatcher=p.Dispatcher(self.store,analysis,sender)
        now=date('2026-12-23T10:00:00+01:00')
        dispatcher.dispatch(now)
        stale=False
        self.store.save(dict(self.reg,lines=[]),*self.valid)
        dispatcher.dispatch(now)
        sender.assert_not_called()
        self.store.save(self.reg,*self.valid)
        dispatcher.dispatch(now)
        self.assertEqual(sender.call_count,1)
        self.assertEqual(self.store.subscriptions(),[])

    def test_immediate_early_dst_and_station_only(self):
        early=p.incident_event('metro',event(start='2026-03-29T05:30:00+02:00',end='2026-03-29T09:00:00+02:00'))
        self.assertFalse(p.due(early,date('2026-03-29T03:29:59+00:00')))
        self.assertTrue(p.due(early,date('2026-03-29T03:30:00+00:00')))
        self.assertFalse(p.due(early,date('2026-03-29T07:00:00+00:00')))
        sudden=p.incident_event('metro',event(kind='closure',stations=['410'],start=None,end=None))
        self.store.save(dict(self.reg,lines=[]),*self.valid)
        row,_=self.store.ready(self.url,'e',0)
        self.assertEqual(p.payload(row,sudden)['station'],'410')
        self.assertTrue(p.due(sudden,date('2026-12-22T01:00:00+01:00')))
        combined=p.incident_event('metro',event(kind='suspension',stations=['410']))
        self.assertEqual(p.payload(row,combined)['station'],'410')
        multiday=p.incident_event('metro',event(end='2026-12-26T00:00:00+01:00'))
        self.assertFalse(p.due(multiday,date('2026-12-24T08:00:00+01:00')))
        observed=p.incident_event('metro',event(end='2026-12-26T00:00:00+01:00',publishedAt='2026-12-24T09:00:00+01:00'))
        self.assertTrue(p.due(observed,date('2026-12-24T10:00:00+01:00')))
        self.assertIsNone(p.incident_event('metro',event(kind='escalator')))

    def test_branch_match(self):
        self.assertTrue(p.line_match('renfe:C4a','renfe:C4'))
        self.assertTrue(p.line_match('renfe:C4','renfe:C4b'))
        self.assertFalse(p.line_match('renfe:C4a','renfe:C4b'))
        self.assertFalse(p.line_match('metro:4','renfe:C4'))
        self.store.save(dict(self.reg,stations=[],lines=['renfe:C4a']),*self.valid)
        row,_=self.store.ready(self.url,'e',0)
        self.assertIsNone(p.payload(row,p.incident_event('renfe',event(lines=['C4b']))))
        self.assertIsNotNone(p.payload(row,p.incident_event('renfe',event(lines=['C4']))))


    def test_hours_match_scope_and_expire_at_actual_boundary(self):
        def row(stations=(),lines=()):
            return dict(stations=json.dumps(stations),lines=json.dumps(lines),language='es')
        line=p.incident_event('metro',hours_alert())
        station=p.incident_event('metro',hours_alert(affected=['410']))
        wide=p.incident_event('metro',hours_alert(networkWide=True,lines=['3','5']))
        for endpoint,expected in [
            (row(),(False,False,True)),
            (row(['metro:410']),(False,True,True)),
            (row(['metro:999'],['metro:3']),(True,False,True)),
            (row(['metro:410'],['metro:3']),(True,True,True)),
            (row(['renfe:410'],['renfe:C3']),(False,False,True)),
        ]:
            with self.subTest(endpoint=endpoint):
                self.assertEqual(tuple(p.matches(endpoint,e) for e in (line,station,wide)),expected)
        self.assertEqual(p.payload(row(['metro:410']),station)['station'],'410')
        self.assertNotIn('station',p.payload(row(),wide))
        self.assertIn('22:00',p.payload(row(),wide)['body'])
        self.assertFalse(p.due(wide,date('2026-12-24T07:59:59+01:00')))
        self.assertTrue(p.due(wide,date('2026-12-24T08:00:00+01:00')))
        self.assertFalse(p.due(wide,date('2026-12-24T22:00:00+01:00')))
        midnight=p.incident_event('metro',hours_alert(closing='00:30'))
        self.assertTrue(p.due(midnight,date('2026-12-25T00:29:59+01:00')))
        self.assertFalse(p.due(midnight,date('2026-12-25T00:30:00+01:00')))
        opening=p.incident_event('metro',hours_alert(closing=None,opening='08:00',end='2026-12-24T08:00:00+01:00'))
        self.assertFalse(p.due(opening,date('2026-12-24T04:59:59+01:00')))
        self.assertTrue(p.due(opening,date('2026-12-24T05:00:00+01:00')))
        self.assertFalse(p.due(opening,date('2026-12-24T08:00:00+01:00')))
        early=p.incident_event('metro',hours_alert(closing=None,opening='04:30',end='2026-12-24T04:30:00+01:00'))
        self.assertTrue(p.due(early,date('2026-12-24T00:00:00+01:00')))
        for invalid in [hours_alert(affected=[],lines=[]),hours_alert(networkWide=True,affected=['410']),
                        hours_alert(networkWide=True,lines=[]),hours_alert(start='2026-12-24T20:00:00+01:00'),
                        hours_alert(start=None),hours_alert(closing='bad'),hours_alert(opening='08:00'),
                        hours_alert(kind='closure'),hours_alert(end='2026-12-24T20:00:00+01:00')]:
            self.assertIsNone(p.incident_event('metro',invalid))

    def test_station_only_and_hours_dedup_never_change_legacy_identity(self):
        original=event()
        import hashlib
        legacy_scope=['metro','suspension',[],['metro:3'],['1','2'],
                      date(original['start']).isoformat(),date(original['end']).isoformat()]
        self.assertEqual(p.incident_event('metro',original)['key'],hashlib.sha256(json.dumps(legacy_scope).encode()).hexdigest())
        skip=event(kind='skipStop',affected=['410'],segment=[],directionId='2')
        transfer=dict(skip,kind='transferOnly')
        for alert in (skip,transfer):
            e=p.incident_event('metro',alert)
            self.assertFalse(p.matches(dict(stations='[]',lines='["metro:3"]'),e))
            self.assertTrue(p.matches(dict(stations='["metro:410"]',lines='[]'),e))
            self.assertFalse(p.matches(dict(stations='["metro:999"]',lines='["metro:3"]'),e))
            self.assertIsNone(p.incident_event('metro',dict(alert,affected=[])))
            self.assertEqual(p.incident_event('metro',dict(alert,summary={'es':'Otro texto'},id='new'))['key'],e['key'])
        self.assertNotEqual(p.incident_event('metro',skip)['key'],p.incident_event('metro',dict(skip,directionId='1'))['key'])
        self.assertNotEqual(p.incident_event('metro',skip)['key'],p.incident_event('metro',transfer)['key'])
        wide=hours_alert(networkWide=True)
        a=p.incident_event('metro',wide)
        for changed in [dict(wide,summary={'es':'Nueva redacción'},id='new',lines=['3','5']),
                        dict(wide,end='2026-12-25T02:00:00+01:00')]:
            self.assertEqual(p.incident_event('metro',changed)['key'],a['key'])
        self.assertNotEqual(p.incident_event('metro',dict(wide,closing='23:00'))['key'],a['key'])
        self.assertNotEqual(p.incident_event('metro',dict(wide,networkWide=False))['key'],a['key'])
        renfe=p.incident_event('renfe',hours_alert(lines=['C4a']))
        self.assertTrue(p.matches(dict(stations='[]',lines='["renfe:C4"]'),renfe))
        self.assertFalse(p.matches(dict(stations='[]',lines='["renfe:C4b"]'),renfe))

    def test_dispatch_new_events_exact_audience_and_no_duplicate(self):
        valid_stations,valid_lines={'metro:410','metro:999','renfe:35702'},{'metro:3','metro:5','renfe:C5'}
        endpoints={}
        for name,stations,lines in [
            ('empty',[],[]),('station',['metro:410'],[]),('line',[],['metro:3']),
            ('both',['metro:410'],['metro:3']),('other',['metro:999'],['metro:5']),
            ('renfe',['renfe:35702'],['renfe:C5']),
        ]:
            reg=registration('https://fcm.googleapis.com/fcm/send/'+name,stations=stations,lines=lines)
            self.store.save(reg,valid_stations,valid_lines)
            endpoints[name]=reg['subscription']['endpoint']
        # Existing fixture subscriber should not be mistaken for a seventh audience member.
        self.store.remove(self.url,self.reg['token'])
        now=date('2026-12-24T09:00:00+01:00')
        samples=[
            (hours_alert(networkWide=True),set(endpoints)),
            (hours_alert(),{'line','both'}),
            (hours_alert(affected=['410']),{'station','both'}),
            (event(kind='skipStop',affected=['410'],segment=[],start=None,end=None),{'station','both'}),
            (event(kind='transferOnly',affected=['410'],segment=[],start=None,end=None),{'station','both'}),
            (event(kind='shortTurn',affected=['410'],segment=[],start=None,end=None),set()),
        ]
        for alert,expected in samples:
            with self.subTest(kind=alert['kind'],scope=alert.get('affected'),wide=alert.get('networkWide')):
                alerts=[alert]
                sender=Mock(return_value=201)
                analysis=SimpleNamespace(lock=threading.RLock(),snapshot=lambda n: {'alerts':alerts if n=='metro' else [],'stale':False})
                dispatch=p.Dispatcher(self.store,analysis,sender).dispatch
                dispatch(now)
                dispatch(now+timedelta(seconds=30))
                self.assertEqual({c.args[0]['endpoint'] for c in sender.call_args_list},{endpoints[n] for n in expected})
                self.assertEqual(sender.call_count,len(expected))
                if alert.get('affected') and expected:
                    self.assertTrue(all(c.args[1]['station']=='410' for c in sender.call_args_list))


class HTTPTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.temp=TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.control=fake_control(self.temp.name)
        configure(self.temp.name)
        app=web.Application(client_max_size=2048)
        p.install_push(app,SimpleNamespace(control=self.control))
        self.client=TestClient(TestServer(app))
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)

    async def test_config_ownership_and_same_origin(self):
        response=await self.client.get('/api/push/config')
        config=await response.json()
        self.assertTrue(config['enabled'])
        self.assertEqual(len(p.decode(config['publicKey'],65)),65)
        reg=registration()
        url='/api/push/subscriptions'
        self.assertEqual((await self.client.post(url,json=reg)).status,403)
        header={'Origin':self.control.origin}
        self.assertEqual((await self.client.post(url,json=reg,headers=header)).status,200)
        # Request larger than aiohttp's unrelated admin limit, but bounded per push endpoint.
        self.assertEqual((await self.client.post(url,json=dict(reg,padding='x'*3000),headers=header)).status,200)
        self.assertEqual((await self.client.post(url,json=dict(reg,padding='x'*p.MAX_REQUEST),headers=header)).status,403)
        endpoint=reg['subscription']['endpoint']
        self.assertEqual((await self.client.delete(url,json=dict(endpoint=endpoint,token=p.encode(b'c'*32)),headers=header)).status,403)
        self.assertEqual((await self.client.delete(url,json=dict(endpoint=endpoint,token=reg['token']),headers=header)).status,200)

    async def test_catalogue_changed_between_client_refresh_and_post(self):
        url='/api/push/subscriptions'
        header={'Origin':self.control.origin}
        reg=registration(stations=['metro:410', 'metro:999'], lines=['metro:3', 'metro:99'])
        self.assertEqual((await self.client.post(url,json=reg,headers=header)).status,200)
        row = p.Store(Path(self.temp.name)/'push.sqlite3').candidates()[0]
        self.assertEqual(json.loads(row['stations']), ['metro:410'])
        self.assertEqual(json.loads(row['lines']), ['metro:3'])
        self.assertEqual((await self.client.post(url,json=dict(reg,lines=['unknown']),headers=header)).status,400)

    async def test_unconfigured_has_no_db(self):
        with TemporaryDirectory() as tmp:
            app=web.Application()
            p.install_push(app,SimpleNamespace(control=fake_control(tmp)))
            async with TestClient(TestServer(app)) as client:
                self.assertEqual(await (await client.get('/api/push/config')).json(),{'enabled':False,'publicKey':None})
                self.assertEqual((await client.post('/api/push/subscriptions',json=registration())).status,503)
                self.assertFalse((Path(tmp)/'push.sqlite3').exists())


class TransportTest(unittest.TestCase):
    def test_redirect_disabled_and_no_proxy(self):
        with patch.object(p.requests.Session,'request',return_value=SimpleNamespace(status_code=302)) as request:
            with p.NoRedirectSession() as session:
                self.assertFalse(session.trust_env)
                session.request('POST','https://fcm.googleapis.com/fcm/send/fixture',allow_redirects=True)
                self.assertFalse(request.call_args.kwargs['allow_redirects'])
                with self.assertRaises(p.Invalid):
                    session.request('POST','https://127.0.0.1/secret')


if __name__ == '__main__':
    unittest.main()
