import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch, Mock
from deploy.docker import publish as pub

class Recovery(unittest.TestCase):
    def test_bootstrap_permit_authorizes_only_the_exact_sha(self):
        with tempfile.TemporaryDirectory() as work:
            permit=Path(work)/'ghcr-bootstrap-sha'
            with patch.object(pub,'BOOTSTRAP',permit):
                sha='a'*40
                self.assertFalse(pub.local_build_permitted(sha))
                permit.write_text(sha+'\n')
                self.assertTrue(pub.local_build_permitted(sha))
                self.assertFalse(pub.local_build_permitted('b'*40))

    def test_interrupted_switch_and_completed_switch(self):
        for receipt in (None, 'partial', 'correct'):
            with self.subTest(receipt=receipt), tempfile.TemporaryDirectory() as work:
                root=Path(work)
                old=root/('a'*40+'-1-1'); new=root/('b'*40+'-2-1')
                for d in (old,new): (d/'public').mkdir(parents=True)
                current=root/'current'; current.symlink_to(new)
                journal=root/pub.PENDING
                journal.write_text(json.dumps({'old':old.name,'new':new.name}))
                if receipt: (new/'public/release.txt').write_text(new.name.replace('-',' ') if receipt=='correct' else receipt)
                with patch.object(pub,'ROOT',root), patch.object(pub,'CURRENT',current), patch.object(pub,'switch') as switch:
                    pub.recover()
                if receipt=='correct': switch.assert_not_called()
                else: switch.assert_called_once_with(old, strict=False)
                self.assertFalse(journal.exists())

    def test_tree_identity_excludes_only_public(self):
        def fp(rows):
            with patch.object(pub.sp,'check_output',return_value=b'\0'.join(rows)):
                return pub.backend_fingerprint('.')
        base=[b'tree abc\tpublic', b'blob xyz\tserver.py']
        self.assertEqual(fp(base),fp([b'tree def\tpublic',base[1]]))
        self.assertNotEqual(fp(base),fp([*base,b'tree abc\tpublic-backup']))
        self.assertNotEqual(fp(base),fp([base[0],b'blob changed\tserver.py']))

    def test_fast_path_is_limited_to_healthy_push(self):
        with tempfile.TemporaryDirectory() as tmp:
            d=Path(tmp); (d/'host-backend-v2').write_text('same')
            with patch.object(pub.sp,'run',return_value=Mock(returncode=0,stdout='healthy')) as inspect:
                self.assertFalse(pub.keep_running('workflow_dispatch',d,'same'))
                self.assertFalse(pub.keep_running('push',d,'other'))
                inspect.assert_not_called()
                self.assertTrue(pub.keep_running('push',d,'same'))
                self.assertEqual(inspect.call_count,2)
                inspect.return_value.stdout='unhealthy'
                self.assertFalse(pub.keep_running('push',d,'same'))

    def test_failed_activation_restores_and_failed_rollback_keeps_journal(self):
        for rollback_ok in (True, False):
            with self.subTest(rollback_ok=rollback_ok), tempfile.TemporaryDirectory() as work:
                root=Path(work); old=root/('a'*40+'-1-1'); new=root/('b'*40+'-2-1')
                for d in (old,new): (d/'public').mkdir(parents=True)
                with patch.object(pub,'ROOT',root), patch.object(pub,'switch',side_effect=[
                        RuntimeError('post-switch failure'), None if rollback_ok else RuntimeError('rollback unavailable')]) as switch:
                    with self.assertRaises(RuntimeError): pub.activate(new,old,False)
                self.assertEqual([x.args[0] for x in switch.call_args_list],[new,old])
                self.assertEqual((root/pub.PENDING).exists(),not rollback_ok)
                self.assertFalse((new/'public/release.txt').exists())

    def _public_fixture(self, release):
        for route,name in pub.PUBLIC_ROUTES.items():
            f=release/'public'/name;f.parent.mkdir(parents=True,exist_ok=True)
            f.write_bytes(('fixture '+route).encode())

    def test_public_preflight_checks_routes_and_assets(self):
        with tempfile.TemporaryDirectory() as work:
            release=Path(work);self._public_fixture(release)
            self.assertEqual(set(pub.public_files(release)),set(pub.PUBLIC_ROUTES))
            (release/'public/metro/index.html').unlink()
            with self.assertRaisesRegex(RuntimeError,'Missing public route: /metro/'):
                pub.public_files(release)
            # Rolling back to a release which never shipped Metro is legal.
            self.assertNotIn('/metro/',pub.public_files(release,strict=False))
            (release/'public/metro/index.html').write_bytes(b'<script src="/assets/0123456789abcdef0123/app.mjs"></script>')
            with self.assertRaisesRegex(RuntimeError,'Missing public asset'):
                pub.public_files(release)
            asset=release/'public/assets/0123456789abcdef0123/app.mjs'
            asset.parent.mkdir(parents=True);asset.write_bytes(b'const ok=1;')
            self.assertEqual(pub.public_files(release)['/assets/0123456789abcdef0123/app.mjs'],b'const ok=1;')

    def test_live_route_404_or_wrong_body_blocks_receipt_and_rolls_back(self):
        for failure in ('404','wrong-body'):
            with self.subTest(failure=failure), tempfile.TemporaryDirectory() as work:
                root=Path(work)
                old=root/('a'*40+'-1-1');new=root/('b'*40+'-2-1')
                for release in (old,new):self._public_fixture(release)
                current=root/'current';current.symlink_to(old)
                def operator_response(route):
                    from contextlib import nullcontext
                    data=pub.public_files(current.resolve())[route]
                    if current.resolve()==new and route=='/metro/':
                        if failure=='404':raise OSError('404')
                        data=b'wrong content'
                    result=Mock(status=200);result.read.side_effect=lambda n:data[:n]
                    return nullcontext(result)
                local=Mock();local.__enter__=Mock(return_value=Mock())
                local.__exit__=Mock(return_value=False)
                with patch.object(pub,'ROOT',root),patch.object(pub,'CURRENT',current),patch.object(pub.sp,'run'),patch.object(pub,'urlopen',return_value=local),patch.object(pub.json,'load',return_value={'stations':['test']}),patch.object(pub,'open_public',side_effect=operator_response):
                    with self.assertRaisesRegex(RuntimeError,'Public route verification failed: /metro/'):
                        pub.activate(new,old,False)
                self.assertEqual(current.resolve(),old)
                self.assertFalse((new/'public/release.txt').exists())
                self.assertFalse((root/pub.PENDING).exists())

    def test_all_live_checks_precede_receipt(self):
        with tempfile.TemporaryDirectory() as work:
            from contextlib import nullcontext
            root=Path(work)
            old=root/('a'*40+'-1-1');new=root/('b'*40+'-2-1')
            for release in (old,new):self._public_fixture(release)
            current=root/'current';current.symlink_to(old)
            paths=[]
            def opener(route):
                self.assertFalse((new/'public/release.txt').exists())
                result=Mock(status=200)
                data=pub.public_files(new)[route];result.read.side_effect=lambda n:data[:n]
                paths.append(route)
                return nullcontext(result)
            with patch.object(pub,'ROOT',root),patch.object(pub,'CURRENT',current),patch.object(pub.sp,'run'),patch.object(pub,'urlopen',return_value=nullcontext(Mock())),patch.object(pub.json,'load',return_value={'stations':['test']}),patch.object(pub,'open_public',side_effect=opener):
                pub.activate(new,old,False)
            self.assertEqual(set(paths),set(pub.PUBLIC_ROUTES))
            self.assertEqual(current.resolve(),new)
            self.assertEqual((new/'public/release.txt').read_text().strip(),new.name.replace('-',' '))
