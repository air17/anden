import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from map_settings import MapSettings, MODERN, LEGACY


class MapSettingsTest(unittest.TestCase):
    def test_default_and_persisted_versions(self):
        with tempfile.TemporaryDirectory() as work:
            settings=MapSettings(work)
            self.assertEqual(settings.current(),MODERN)
            settings.configure(LEGACY)
            self.assertEqual(MapSettings(work).current(),LEGACY)
            self.assertEqual(settings.path.stat().st_mode & 0o777,0o600)
            with self.assertRaises(ValueError):settings.configure('https://untrusted.invalid/leaflet.js')
            self.assertEqual(settings.current(),LEGACY)
            self.assertEqual(MapSettings(work).current(),LEGACY)
            settings.configure(MODERN)
            self.assertEqual(MapSettings(work).current(),MODERN)

    def test_failed_write_preserves_previous_setting(self):
        with tempfile.TemporaryDirectory() as work:
            s=MapSettings(work);s.configure(LEGACY)
            with patch('map_settings.os.replace',side_effect=OSError('disk error')):
                with self.assertRaises(OSError):s.configure(MODERN)
            self.assertEqual(s.current(),LEGACY)
            self.assertEqual(MapSettings(work).current(),LEGACY)
            self.assertEqual(list(Path(work).iterdir()),[s.path])

    def test_corrupt_config_uses_legacy(self):
        with tempfile.TemporaryDirectory() as work:
            Path(work,'leaflet-version').write_text('invalid')
            self.assertEqual(MapSettings(work).current(),LEGACY)
