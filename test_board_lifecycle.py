"""Regression tests for the async board shared by concurrent station requests."""
import asyncio
import threading
import unittest
from unittest.mock import patch

from async_api import Boards
from monitoring import Monitor
from server import ArrivalService, UpstreamError


class BoardLifecycle(unittest.IsolatedAsyncioTestCase):
    async def test_cancelled_waiter_does_not_cancel_shared_fetch(self):
        for cancel_joiner in (False, True):
            with self.subTest(cancel_joiner=cancel_joiner):
                await self._cancel_waiter(cancel_joiner)

    async def _cancel_waiter(self, cancel_joiner):
        started = asyncio.Event()
        joined = asyncio.Event()
        release = threading.Event()
        loop = asyncio.get_running_loop()
        calls = []

        def fetch(station):
            calls.append(station['id'])
            loop.call_soon_threadsafe(started.set)
            if not release.wait(5):
                raise AssertionError('test never released fixture')
            return {'source': 'fixture', 'arrivals': []}

        class JoinMonitor(Monitor):
            def count(self, network, metric):
                super().count(network, metric)
                if metric == 'joined':
                    joined.set()

        board = Boards(JoinMonitor(), 'metro')
        self.addCleanup(board.pool.shutdown)
        service = ArrivalService([{'id': '410'}], fetcher=fetch)
        first = asyncio.create_task(board.get(service, '410'))
        tasks = [first]
        try:
            await asyncio.wait_for(started.wait(), 2)
            second = asyncio.create_task(board.get(service, '410'))
            tasks.append(second)
            # Cancel only after both requests are attached to the blocked upstream call.
            await asyncio.wait_for(joined.wait(), 2)
            cancelled, survivor = (second, first) if cancel_joiner else (first, second)
            cancelled.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await cancelled
            release.set()
            result = await asyncio.wait_for(survivor, 2)
            self.assertEqual(result['source'], 'fixture')
            self.assertEqual(await board.get(service, '410'), result)
            self.assertEqual(calls, ['410'])
        finally:
            release.set()
            await asyncio.gather(*tasks, return_exceptions=True)

    def test_stale_cutoff_keeps_source_times_and_does_not_mutate_cache(self):
        original = {'fetchedAt': 'original fetch', 'arrivals': [{'eta': 3}]}
        with patch('async_api.time.monotonic', return_value=200):
            result = Boards.fallback((80.001, original), 'source')
            self.assertEqual(result, dict(original, stale=True, staleReason='source'))
            self.assertNotIn('stale', original)
            with self.assertRaises(UpstreamError):
                Boards.fallback((80, original), 'source')
