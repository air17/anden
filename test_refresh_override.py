"""Authorized device-only manual board refresh, isolated from live operators."""
import asyncio
import base64
import json
import os
import secrets
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from aiohttp.test_utils import TestClient, TestServer
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, utils

from admin_control import issue
from async_api import create_app, REFRESH_AUTH_HEADER
from operations import Control
from server import services, UpstreamError


def sign(key, action, token='', offset=0):
    pub=base64.b64encode(key.public_key().public_bytes(serialization.Encoding.X962,serialization.PublicFormat.UncompressedPoint)).decode()
    nonce=secrets.token_hex(16)
    ts=int(time.time())+offset
    msg=f'anden:1:{action}:{ts}:{nonce}:{pub}:{token}'.encode()
    r,s=utils.decode_dss_signature(key.sign(msg,ec.ECDSA(hashes.SHA256())))
    return dict(action=action,token=token,public=pub,ts=ts,nonce=nonce,
                signature=base64.b64encode(r.to_bytes(32,'big')+s.to_bytes(32,'big')).decode())


class RefreshOverrideTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory=Path(tmp.name)
        self.http=services()
        with patch.dict(os.environ,ANDEN_CATALOGUES=tmp.name+'/catalogues.json',ANDEN_GTFS_INDEX=tmp.name+'/legs.db'):
            self.http.control=Control(self.http,tmp.name,'http://fixture.test')
        self.key=ec.generate_private_key(ec.SECP256R1())
        self.rail_calls=0
        def rail(station):
            self.rail_calls+=1
            return {'station':station,'arrivals':[],'serial':self.rail_calls}
        self.http.arrival_service.fetcher=rail
        self.http.renfe_service.fetcher=rail
        self.client=TestClient(TestServer(create_app(self.http)))
        await self.client.start_server()
        result=await self.admin('enroll',issue(self.directory))
        self.assertEqual(result.status,200)
        self.assertFalse((await result.json())['refreshOverride'])
        self.metro='/api/arrivals?station=410'
        self.renfe='/api/renfe/arrivals?station=35702'
        self.bus='/api/bus/arrivals?stop=8_06669'
    async def asyncTearDown(self):
        await self.client.close()
    async def admin(self,action,value='',key=None):
        return await self.client.post('/api/admin',headers={'Origin':'http://fixture.test'},
                                      json=sign(key or self.key,action,value))
    async def force(self,url,proof=None):
        if proof is None:
            proof=sign(self.key,'refreshBoard',url)
        return await self.client.get(url,headers={REFRESH_AUTH_HEADER:json.dumps(proof)})

    async def test_signed_cache_setting_applies_to_all_boards_without_restart(self):
        from arrival_cache_settings import ArrivalCacheSettings
        from unittest.mock import Mock
        import bus_service
        self.assertEqual((await (await self.admin('status')).json())['arrivalCacheSeconds'],10)
        other=ec.generate_private_key(ec.SECP256R1())
        self.assertEqual((await self.admin('setArrivalCache','25',other)).status,403)
        for value in ('0','121','10.5','abc'):
            self.assertEqual((await self.admin('setArrivalCache',value)).status,400)
        self.assertEqual(self.http.control.arrival_cache.current(),10)
        clock=Mock(wraps=time)
        clock.monotonic.return_value=100
        board={'stop':'8_06669','asOf':'2026-12-27T11:00:00Z','arrivals':[]}
        with patch.object(bus_service,'time',clock), patch('bus_service.fetch_board',AsyncMock(return_value=board)) as fetch:
            first=await self.client.get(self.bus)
            self.assertEqual(first.headers['X-Anden-Refresh-After-Ms'],'10000')
            for url in (self.metro,self.renfe):
                result=await self.client.get(url)
                self.assertGreater(int(result.headers['X-Anden-Refresh-After-Ms']),9000)
                self.assertLessEqual(int(result.headers['X-Anden-Refresh-After-Ms']),10000)
            self.assertEqual(self.rail_calls,2)
            result=await self.admin('setArrivalCache','25')
            self.assertEqual(result.status,200)
            self.assertEqual((await result.json())['arrivalCacheSeconds'],25)
            self.assertEqual(ArrivalCacheSettings(self.directory).current(),25)
            clock.monotonic.return_value=111
            self.assertEqual((await self.client.get(self.bus)).headers['X-Anden-Refresh-After-Ms'],'14000')
            self.assertEqual(fetch.await_count,1)
            for service,url,station in ((self.http.arrival_service,self.metro,'410'),(self.http.renfe_service,self.renfe,'35702')):
                service.cache[station]=(time.monotonic()-11,service.cache[station][1])
                result=await self.client.get(url)
                self.assertGreater(int(result.headers['X-Anden-Refresh-After-Ms']),13000)
                self.assertLessEqual(int(result.headers['X-Anden-Refresh-After-Ms']),14000)
            self.assertEqual(self.rail_calls,2)
            self.assertEqual((await self.admin('setArrivalCache','10')).status,200)
            self.assertEqual((await self.client.get(self.bus)).headers['X-Anden-Refresh-After-Ms'],'10000')
            self.assertEqual(fetch.await_count,2)
            for url in (self.metro,self.renfe):
                result=await self.client.get(url)
                self.assertGreater(int(result.headers['X-Anden-Refresh-After-Ms']),9000)
            self.assertEqual(self.rail_calls,4)
            self.assertFalse(self.http.control.device.refresh_override())

    async def test_default_off_and_signed_requests_only(self):
        self.assertEqual((await self.force(self.metro)).status,403)
        self.assertEqual(self.rail_calls,0)
        first=await (await self.client.get(self.metro)).json()
        self.assertEqual((await (await self.client.get(self.metro)).json()),first)
        self.assertEqual(self.rail_calls,1)
        fake=ec.generate_private_key(ec.SECP256R1())
        self.assertEqual((await self.admin('setRefreshOverride','1',fake)).status,403)
        self.assertEqual((await self.admin('setRefreshOverride','unexpected')).status,403)
        self.assertFalse(self.http.control.device.refresh_override())
        enabled=await self.admin('setRefreshOverride','1')
        self.assertTrue((await enabled.json())['refreshOverride'])
        self.assertEqual((await self.force(self.metro,sign(fake,'refreshBoard',self.metro))).status,403)
        self.assertEqual((await self.force(self.metro,sign(self.key,'refreshBoard',self.renfe))).status,403)
        self.assertEqual((await self.force(self.metro,sign(self.key,'refreshBoard',self.metro,-500))).status,403)
        self.assertEqual((await self.force('/api/stations')).status,403)
        self.assertEqual((await self.admin('refreshBoard',self.metro)).status,403)
        self.assertEqual(self.rail_calls,1)
        proof=sign(self.key,'refreshBoard',self.metro)
        self.assertEqual((await self.force(self.metro,proof)).status,200)
        self.assertEqual(self.rail_calls,2)
        self.assertEqual((await self.force(self.metro,proof)).status,403)
        self.assertEqual((await self.force(self.renfe)).status,200)
        self.assertEqual(self.rail_calls,3)
        self.assertEqual((await self.client.get(self.metro)).status,200)
        self.assertEqual(self.rail_calls,3)
        self.assertFalse((await (await self.admin('setRefreshOverride','0')).json())['refreshOverride'])
        self.assertEqual((await self.force(self.metro)).status,403)

    async def test_verified_owner_can_refresh_after_public_rate_limit(self):
        self.assertTrue((await (await self.admin('setRefreshOverride','1')).json())['refreshOverride'])
        for _ in range(40):
            last=await self.client.get('/api/arrivals?station=x')
        self.assertEqual(last.status,429)
        self.assertEqual((await self.force(self.metro)).status,200)
        self.assertEqual(self.rail_calls,1)
        self.assertEqual((await self.client.get('/api/arrivals?station=x')).status,429)

    async def test_concurrent_verified_refreshes_share_one_operator_request(self):
        await self.admin('setRefreshOverride','1')
        calls=[]
        def fetch(station):
            calls.append(station['id'])
            time.sleep(.08)
            return {'station':station,'arrivals':[]}
        self.http.arrival_service.fetcher=fetch
        results=await asyncio.gather(*(self.force(self.metro) for _ in range(3)))
        self.assertTrue(all(result.status==200 for result in results))
        self.assertEqual(calls,['410'])

    async def test_bus_cache_and_failure_cooldown(self):
        self.assertTrue((await (await self.admin('setRefreshOverride','1')).json())['refreshOverride'])
        board={'stop':'8_06669','asOf':'2026-12-27T11:00:00Z','arrivals':[]}
        with patch('bus_service.fetch_board',AsyncMock(return_value=board)) as fetch:
            self.assertEqual((await self.client.get(self.bus)).status,200)
            self.assertEqual((await self.client.get(self.bus)).status,200)
            self.assertEqual(fetch.await_count,1)
            self.assertEqual((await self.force(self.bus)).status,200)
            self.assertEqual(fetch.await_count,2)
            fetch.side_effect=ValueError('fixture failure')
            self.assertEqual((await self.force(self.bus)).status,502)
            self.assertEqual((await self.force(self.bus)).status,502)
            self.assertEqual(fetch.await_count,3)
    async def test_rail_failure_backoff_and_key_rotation(self):
        await self.admin('setRefreshOverride','1')
        await self.client.get(self.metro)
        calls=[]
        def fail(station):
            calls.append(station['id']);raise UpstreamError('offline')
        self.http.arrival_service.fetcher=fail
        for _ in range(2):
            result=await self.force(self.metro)
            self.assertTrue((await result.json())['stale'])
        self.assertEqual(len(calls),1)
        new_key=ec.generate_private_key(ec.SECP256R1())
        result=await self.admin('enroll',issue(self.directory),new_key)
        self.assertEqual(result.status,200)
        self.assertFalse((await result.json())['refreshOverride'])
        self.assertEqual((await self.force(self.metro)).status,403)
        self.assertEqual((await self.force(self.metro,sign(new_key,'refreshBoard',self.metro))).status,403)
