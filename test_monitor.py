import unittest
from unittest.mock import patch
from monitoring import Monitor

class Metrics(unittest.TestCase):
    @patch('monitoring.time.time')
    def test_expiry(self, clock):
        clock.return_value=6000
        m=Monitor()
        m.request(200,.042,'metro',True)
        m.request(503,.76,'metro',False)
        m.request(429,.004,None,False)
        w=m.snapshot()['windows']['15']
        self.assertEqual((w['total'],w['errors'],w['limited'],w['p95']),(3,1,1,760))
        self.assertEqual(w['metro']['stale'],1)
        clock.return_value+=900
        s=m.snapshot()['windows']
        self.assertEqual(s['15']['total'],0)
        self.assertIsNone(s['15']['p95'])
        self.assertEqual(s['60']['total'],3)
        clock.return_value+=2700
        self.assertFalse(m.snapshot()['windows']['60']['total'])

    def test_bus_board_counters_are_separate(self):
        m=Monitor();m.request(200,.01,'bus_emt',False);m.request(502,.02,'bus_regional',False)
        s=m.snapshot()['windows']['15'];self.assertEqual(s['bus_emt']['total'],1);self.assertEqual(s['bus_regional']['errors'],1);self.assertEqual(s['metro']['total'],0)
