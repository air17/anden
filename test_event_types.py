import unittest
from incident_analysis import materialize,Failure,prompt,KINDS
from service_hours import hours
from test_analysis import CAT,ROW,RESULT
NOW='2026-12-17T14:00:00+01:00'

class EventTypes(unittest.TestCase):
    def make(self,kind,text,**info):
        raw=dict(ROW,network='metro',text=text,kind='notice')
        return materialize(raw,dict(RESULT,kind=kind,**info),CAT,NOW)['alert']

    def test_types(self):
        system=prompt([],CAT)[0]['content']
        for kind in KINDS:self.assertIn(kind,system)
        for kind,text in [('transferOnly','En Uno solo se permiten transbordos, sin salida a la calle.'),
                          ('skipStop','Los trenes no efectuarán parada en Uno.'),
                          ('lift','Ascensor averiado en Uno.'),('escalator','Escaleras mecánicas fuera de servicio en Uno.'),
                          ('shortTurn','Los trenes con destino Dos finalizan su recorrido en Uno.')]:
            a=self.make(kind,text)
            self.assertEqual(a['kind'],kind)
            self.assertEqual(a['stations'],[])
            with self.assertRaises(Failure):self.make(kind,'Información en Uno.')
        with self.assertRaises(Failure):self.make('delay','Retrasos en Uno')
        with self.assertRaises(Failure):self.make('transferOnly','Salida cerrada en Uno.')

    def test_platform(self):
        text='En Uno los trenes salen de la vía 3 en lugar de la vía 2.'
        a=self.make('platform',text,oldPlatform='2',newPlatform='3')
        self.assertEqual(a['oldPlatform'],'2')
        with self.assertRaises(Failure):self.make('platform',text,oldPlatform='7',newPlatform='3')

    def test_hours(self):
        raw=dict(ROW,network='metro',lines=[],text='La estación de Uno de la línea 2 cierra el 24 de diciembre a las 23:00.')
        spec=dict(day='2026-12-24',lines=['2'],stationIds=['1'],close='23:00')
        a,=hours(raw,dict(RESULT,hours=[spec]),CAT,NOW)
        self.assertEqual(a['alert']['affected'],['1'])
        self.assertFalse(a['alert']['stations'])
        spec['stationIds']=['2']
        self.assertFalse(hours(raw,dict(RESULT,hours=[spec]),CAT,NOW))

    def test_conflicting_evidence(self):
        with self.assertRaises(Failure):
            self.make('transferOnly','En Uno solo una salida cerrada, transbordos disponibles.')
        with self.assertRaises(Failure):
            self.make('platform','En Uno vía 3 en lugar de la vía 2.',oldPlatform='3',newPlatform='2')
        with self.assertRaises(Failure):
            self.make('shortTurn','Trenes con destino Dos finalizan su recorrido en Uno.',affected=['2'],directionId='2')
        a=self.make('shortTurn','Trenes con destino Dos finalizan su recorrido en Uno.',directionId='2')
        self.assertEqual(a['directionId'],'2')

    def test_station_only_hours(self):
        raw=dict(ROW,network='metro',lines=[],text='La estación de Uno cierra el 24 de diciembre a las 23:00.')
        spec=dict(day='2026-12-24',stationIds=['1'],close='23:00')
        a,=hours(raw,dict(RESULT,hours=[spec]),CAT,NOW)
        self.assertEqual(a['alert']['affected'],['1'])
        self.assertEqual(a['alert']['lines'],['2'])
