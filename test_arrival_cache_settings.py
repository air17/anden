import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from arrival_cache_settings import ArrivalCacheSettings


class ArrivalCacheSettingsTest(unittest.TestCase):
    def test_persistence_validation_and_failed_write(self):
        with tempfile.TemporaryDirectory() as work:
            settings=ArrivalCacheSettings(work)
            self.assertEqual(settings.current(),10)
            for value in ('4','121','-1','1.5','1e2','', ' 10',True,10):
                with self.assertRaises(ValueError):
                    settings.configure(value)
                self.assertEqual(settings.current(),10)
            for value in ('5','120','25'):
                settings.configure(value)
                self.assertEqual(ArrivalCacheSettings(work).current(),int(value))
            self.assertEqual(settings.path.stat().st_mode & 0o777,0o600)
            with patch('arrival_cache_settings.os.replace',side_effect=OSError('disk error')):
                with self.assertRaises(OSError):
                    settings.configure('10')
            self.assertEqual(settings.current(),25)
            self.assertEqual(ArrivalCacheSettings(work).current(),25)
            self.assertEqual(list(Path(work).iterdir()),[settings.path])

    def test_corrupt_state_uses_default(self):
        with tempfile.TemporaryDirectory() as work:
            Path(work,'arrival-cache-seconds').write_text('0')
            self.assertEqual(ArrivalCacheSettings(work).current(),10)
