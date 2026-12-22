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
        started = asyncio.Event()
        release = threading.Event()
        loop = asyncio.get_running_loop()
        calls = []

        def fetch(station):
            calls.append(station['id'])
            loop.call_soon_threadsafe(started.set)
            if not release.wait(5):
                raise AssertionError('test never released fixture')
            return {'source': 'fixture', 'arrivals': []}

        board = Boards(Monitor(), 'metro')
        self.addCleanup(board.pool.shutdown)
        service = ArrivalService([{'id': '410'}], fetcher=fetch)
        first = asyncio.create_task(board.get(service, '410'))
        try:
            await asyncio.wait_for(started.wait(), 2)
            first.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await first
            second = asyncio.create_task(board.get(service, '410'))
            release.set()
            result = await asyncio.wait_for(second, 2)
            self.assertEqual(result['source'], 'fixture')
            self.assertEqual(await board.get(service, '410'), result)
            self.assertEqual(calls, ['410'])
        finally:
            release.set()

    def test_stale_cutoff_keeps_source_times_and_does_not_mutate_cache(self):
        original = {'fetchedAt': 'original fetch', 'arrivals': [{'eta': 3}]}
        with patch('async_api.time.monotonic', return_value=200):
            result = Boards.fallback((80.001, original), 'source')
            self.assertEqual(result, dict(original, stale=True, staleReason='source'))
            self.assertNotIn('stale', original)
            with self.assertRaises(UpstreamError):
                Boards.fallback((80, original), 'source')
