import io
import os
from pathlib import Path
import tempfile
import tarfile
import unittest
from unittest.mock import patch
from scripts.state_archive import pack, unpack, MAGIC, HEADER
from admin_control import configured_origin
from deploy.docker.publish import verified_image

class SelfHost(unittest.TestCase):
    def test_scoped_backup_restore(self):
        with tempfile.TemporaryDirectory() as work:
            a = Path(work)/'source'; b = Path(work)/'restored'
            a.mkdir(); b.mkdir()
            (a/'push.sqlite3').write_bytes(b'disposable')
            out=io.BytesIO(); pack(a,out)
            unpack(b,io.BytesIO(out.getvalue()))
            self.assertEqual((b/'push.sqlite3').read_bytes(), b'disposable')
            self.assertEqual((b/'push.sqlite3').stat().st_mode & 0o777, 0o600)
            with self.assertRaises(ValueError):
                unpack(b,io.BytesIO(out.getvalue()))
    def test_failed_validation_leaves_empty_target(self):
        with tempfile.TemporaryDirectory() as work:
            d=Path(work); buf=io.BytesIO()
            with tarfile.open(fileobj=buf,mode='w:gz') as tar:
                for name, value in [(HEADER,MAGIC),('state.db',b'x'),('../outside',b'x')]:
                    info=tarfile.TarInfo(name); info.size=len(value)
                    tar.addfile(info,io.BytesIO(value))
            with self.assertRaises(ValueError):
                unpack(d,io.BytesIO(buf.getvalue()))
            self.assertEqual(list(d.iterdir()), [])
    def test_release_receipt_and_full_sha(self):
        good='sha256:'+'1'*64
        jobs=[dict(name='tests / '+name,conclusion='success') for name in (
            'Python unit tests','Node unit tests and Chromium fixture tests','Backend image and offline smoke test')]
        jobs += [dict(name='Publish tested main',status='in_progress',conclusion=None)]
        with patch('deploy.docker.publish.api',return_value={'jobs':jobs}):
            self.assertIsNone(verified_image(123,1))
            jobs.append(dict(name='Verified image '+good,conclusion='success'))
            self.assertEqual(verified_image(123,1),'ghcr.io/air17/anden@'+good)
            jobs.append(jobs[-1]); self.assertIsNone(verified_image(123,1))
    def test_origin_matches_browser(self):
        with patch.dict(os.environ, {'ANDEN_PORT':'8789','ANDEN_ORIGIN':''}):
            self.assertEqual(configured_origin(),'http://localhost:8789')
        with patch.dict(os.environ, {'ANDEN_ORIGIN':'https://metro.example.test'}):
            self.assertEqual(configured_origin(),'https://metro.example.test')
