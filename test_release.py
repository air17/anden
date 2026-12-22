import os
import tempfile
import unittest
from pathlib import Path
from deploy.docker import publish as pub


class Release(unittest.TestCase):
    def test_retention(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            releases = [root/('a'*40 + f'-{i}-1') for i in range(6)]
            for i, folder in enumerate(releases):
                folder.mkdir()
                (folder/'image.env').write_text('IMAGE=anden-backend:' + folder.name + '\n')
                os.utime(folder,(i+1,i+1))
            (root/'foreign').mkdir()
            (root/('b'*40+'-2-1')).symlink_to(root/'foreign')
            self.assertEqual(set(pub.expired(root, releases[0], releases[1])), set(releases[2:5]))

    def test_compose_policy(self):
        base = {'services':{'api':{'mem_limit':'256m','user':'10001'}}}
        pub.validate(base, {'services':{'api':{'mem_limit':'320m','user':'10001'}}})
        for extra in ({'privileged':True}, {'user':'0'}, {'mem_limit':'8g'}, {'volumes':['/:/host']}):
            with self.assertRaises(ValueError):
                pub.validate(base, {'services':{'api':dict(base['services']['api'], **extra)}})
