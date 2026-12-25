import copy
import gzip
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from bus_catalogue import CatalogueStore, atomic_write, validate
import bus_catalogue_update as updater


class BusCatalogueTests(unittest.TestCase):
    def setUp(self):
        directory=tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.store=CatalogueStore(directory.name)
        self.before=self.store.current()

    def test_metadata_only_and_reordering_do_not_publish(self):
        changed=copy.deepcopy(self.before.data)
        changed['sources']['6']='20991231'
        changed['stops'].reverse()
        with patch.object(updater,'download',return_value=changed):
            report=updater.refresh(self.store,True)
        self.assertEqual(report['state'],'unchanged')
        self.assertFalse(self.store.path.exists())
        self.assertEqual(self.store.current().version,self.before.version)
        self.assertEqual(self.store.status()['observedSources']['6'],'20991231')
        self.assertIsNone(self.store.status()['changedAt'])

    def test_actual_changes_publish_once_and_reload_atomically(self):
        changed=copy.deepcopy(self.before.data)
        changed['stops'][0][3]+=0.00001
        changed['sources']['6']='20991231'
        with patch.object(updater,'download',return_value=changed):
            report=updater.refresh(self.store,True)
            self.assertEqual(report['state'],'updated')
            self.assertEqual(report['changes']['6']['modified'],1)
            after=self.store.current()
            self.assertNotEqual(after.version,self.before.version)
            self.assertTrue(after.cached)
            stamp=self.store.path.stat().st_mtime_ns
            report2=updater.refresh(self.store,True)
        self.assertEqual(report2['state'],'unchanged')
        self.assertEqual(report2['changedAt'],report['changedAt'])
        self.assertEqual(stamp,self.store.path.stat().st_mtime_ns)
        self.assertEqual(after.version,self.store.current().version)
        self.assertEqual(self.store.status()['counts'],self.before.counts)

    def test_failure_retains_complete_prior_catalogue(self):
        changed=copy.deepcopy(self.before.data);changed['stops'][0][3]+=0.00001
        with patch.object(updater,'download',return_value=changed):updater.refresh(self.store,True)
        version=self.store.current().version
        with patch.object(updater,'download',side_effect=TimeoutError),self.assertRaises(TimeoutError):updater.refresh(self.store,True)
        self.assertEqual(self.store.status()['state'],'error')
        self.assertEqual(self.store.current().version,version)
        partial=copy.deepcopy(changed);partial['stops']=[r for r in partial['stops'] if not r[0].startswith('6_')]+[r for r in partial['stops'] if r[0].startswith('6_')][:4300]
        with patch.object(updater,'download',return_value=partial),self.assertRaises(ValueError):updater.refresh(self.store,True)
        self.assertEqual(self.store.current().version,version)
        self.assertEqual(self.store.status()['state'],'error')

    def test_bad_cache_falls_back_to_bundled_and_dry_run_does_not_write(self):
        atomic_write(self.store.path,b'not gzip')
        self.assertEqual(self.store.current().version,self.before.version)
        with patch.object(updater,'download',return_value=self.before.data):updater.refresh(self.store,False)
        self.assertFalse(self.store.report.exists())
        self.assertEqual(self.store.path.read_bytes(),b'not gzip')

    def test_duplicate_and_invalid_bearing_are_rejected(self):
        bad=copy.deepcopy(self.before.data);bad['stops'].append(bad['stops'][0])
        with self.assertRaises(ValueError):validate(bad)
        bad['stops'].pop();bad['stops'][0][5]=360
        with self.assertRaises(ValueError):validate(bad)
