import unittest
from test_analysis import CAT,RESULT
from service_hours import hours

class ServiceHours(unittest.TestCase):
    def test_saved_early_closing_remains_visible_until_two(self):
        from datetime import datetime
        from unittest.mock import patch
        from incident_analysis import active_only, merge

        raw=dict(id='extra:h',network='metro',lines=[],text='El 24 de diciembre Metro de Madrid finalizará el servicio a las 22:00 horas.',url='https://www.metromadrid.es/')
        item=dict(RESULT,hours=[dict(day='2026-12-24',close='22:00',networkWide=True)])
        saved=dict(rows=hours(raw,item,CAT,'2026-12-23T16:30:00+01:00'))
        for clock,expected in [('01:59:59',True),('02:00:00',False)]:
            with self.subTest(clock=clock), patch('time.time',return_value=datetime.fromisoformat('2026-12-25T'+clock+'+01:00').timestamp()):
                alerts=active_only(merge('metro',None,saved))['alerts']
                self.assertEqual(bool(alerts),expected)
                if expected:
                    self.assertEqual(alerts[0]['end'],'2026-12-25T02:00:00+01:00')
                    self.assertEqual(alerts[0]['closing'],'22:00')

    def test_public_hours_use_clock_not_service_day_midnight(self):
        from datetime import datetime
        from unittest.mock import patch
        from incident_analysis import active_only
        for key,clock,when,end in [('closing','23:00','24T23:00','25T01:30'),('closing','00:30','25T00:30','25T01:30'),('opening','08:00','24T08:00','24T08:00')]:
            event=dict(start='2026-12-24T00:00:00+01:00',end='2026-12-'+end+':00+01:00',**{key:clock})
            at=datetime.fromisoformat('2026-12-'+when+':00+01:00').timestamp()
            for offset,expected in [(-1801,[]),(-1800,[True]),(0,[] if key=='opening' else [False])]:
                with patch('time.time',return_value=at+offset):
                    self.assertEqual([a['planned'] for a in active_only(dict(alerts=[event]))['alerts']],expected)

    def test_hours(self):
        now='2026-12-17T14:00:00+01:00'
        raw=dict(id='extra:h',network='metro',lines=[],text='El 24 de diciembre Metro de Madrid finalizará el servicio a las 23:00 horas.',url='https://www.metromadrid.es/')
        item=dict(RESULT,hours=[dict(day='2026-12-24',close='23:00',networkWide=True)])
        row,=hours(raw,item,CAT,now)
        self.assertEqual(row['alert']['closing'],'23:00')
        self.assertEqual(row['alert']['start'],'2026-12-24T00:00:00+01:00')
        item['hours'][0]['close']='22:00'
        self.assertFalse(hours(raw,item,CAT,now))

    def test_opening_and_closing_same_bulletin_are_distinct_snapshot_events(self):
        from datetime import datetime
        from unittest.mock import patch
        from incident_analysis import merge
        raw=dict(id='extra:h',network='metro',lines=[],text='El 24 de diciembre Metro de Madrid abrirá a las 08:00 horas y cerrará a las 22:00 horas.',url='https://www.metromadrid.es/')
        item=dict(RESULT,hours=[dict(day='2026-12-24',open='08:00',close='22:00',networkWide=True)])
        rows=hours(raw,item,CAT,'2026-12-23T16:30:00+01:00')
        self.assertEqual(len(rows),2)
        # Old anchored rows must also remain visible even if the primary revision changed.
        rows[0]['anchor']='previous-primary-revision'
        with patch('time.time',return_value=datetime.fromisoformat('2026-12-24T05:00:00+01:00').timestamp()):
            alerts=merge('metro',None,dict(rows=rows))['alerts']
            self.assertEqual(len(alerts),2)
            self.assertEqual({a.get('opening') or a.get('closing') for a in alerts},{'08:00','22:00'})

    def test_validated_station_and_line_hours_keep_exact_scope(self):
        import json
        import push_service as p
        for station_only,text,ids in [(True,'El 24 de diciembre la estación Uno cerrará a las 22:00 horas.', ['1']),
                                      (False,'El 24 de diciembre la línea 2 cerrará a las 22:00 horas.', [])]:
            with self.subTest(station_only=station_only):
                raw=dict(id='extra:h',network='metro',lines=['2'],text=text,url='https://www.metromadrid.es/')
                item=dict(RESULT,hours=[dict(day='2026-12-24',close='22:00',stationIds=ids,lines=['2'],networkWide=False)])
                row,=hours(raw,item,CAT,'2026-12-23T16:30:00+01:00')
                e=p.incident_event('metro',row['alert'])
                self.assertEqual(e['mode'],'station' if station_only else 'line')
                self.assertEqual(p.matches(dict(stations='["metro:1"]',lines='[]'),e),station_only)
                self.assertEqual(p.matches(dict(stations='[]',lines='["metro:2"]'),e),not station_only)
                self.assertFalse(p.matches(dict(stations='[]',lines='[]'),e))
