import re
import tempfile
import unittest
from pathlib import Path
from deploy.docker import publish as pub


class StaticRelease(unittest.TestCase):
    def test_graph(self):
        with tempfile.TemporaryDirectory() as d:
            src = Path(d)/'public'
            src.mkdir()
            (src/'index.html').write_text('<script src="/main.mjs?v=41"></script>')
            (src/'main.mjs').write_text("import './dep.mjs?v=3';")
            (src/'dep.mjs').write_text('export const x=1;')
            (src/'sw.js').write_text("const CACHE='anden-shell-v88';const ASSETS=['/','/main.mjs?v=41','/dep.mjs?v=3','/dep.mjs?v=4'];")
            first = pub.render(src)
            self.assertEqual(first, pub.render(src))
            path = re.search(rb'/assets/[a-f0-9]{20}/main.mjs',first['index.html']).group().decode()[1:]
            self.assertIn(b'/assets/',first[path])
            self.assertEqual(first['sw.js'].count(b'dep.mjs'),1)
            (src/'dep.mjs').write_text('export const x=2;')
            second = pub.render(src)
            self.assertNotEqual(first['index.html'],second['index.html'])
            self.assertNotEqual(first['sw.js'],second['sw.js'])
            self.assertNotIn(path,second)

    def test_reuse(self):
        self.assertTrue(pub.reuse('push','abc','abc'))
        self.assertFalse(pub.reuse('push','abc','def'))
        self.assertFalse(pub.reuse('workflow_dispatch','abc','abc'))

    def test_metro_entrypoint_is_source_file_for_installed_host_publisher(self):
        public = Path(__file__).resolve().parent/'public'
        root = public/'index.html'
        metro = public/'metro'/'index.html'
        self.assertTrue(metro.is_file())
        self.assertFalse(metro.is_symlink())
        self.assertEqual(root.read_bytes(),metro.read_bytes())
        out=pub.render(public)
        self.assertEqual(out['index.html'],out['metro/index.html'])

    def test_localized_pages_and_favicon_survive_host_publisher(self):
        public = Path(__file__).resolve().parent/'public'
        out = pub.render(public)
        origin = b'https://anden.air17.eu.org'
        for lang in ('es', 'en', 'fr', 'ru', 'uk', 'zh'):
            for network in ('metro', 'renfe', 'bus'):
                route = f'{lang}/{network}/'
                html = out[route+'index.html']
                self.assertIn(b'rel="canonical" href="'+origin+b'/'+route.encode()+b'"', html)
                self.assertIn(b'rel="icon" type="image/png" sizes="192x192" href="'+origin+b'/icon-train-board-192.png"', html)
                self.assertIn(b'/assets/', html)
        icon = out['icon-train-board-192.png']
        self.assertEqual(icon[:8], b'\x89PNG\r\n\x1a\n')
        self.assertEqual(int.from_bytes(icon[16:20], 'big'), 192)
        self.assertEqual(int.from_bytes(icon[20:24], 'big'), 192)
