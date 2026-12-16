import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import private_apk as delivery


class Rotation(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.folder = self.root / 'App test builds'
        self.folder.mkdir()
        self.package = next(iter(delivery.APPS))
        def inspect(file):
            package, code, signer = file.read_text().split()
            return dict(package=package, code=int(code), signer=signer, sha256=delivery.digest(file))
        mock = patch.object(delivery, 'inspect', inspect)
        mock.start()
        self.addCleanup(mock.stop)
        self.old = self.folder / 'old.apk'
        self.old.write_text(self.package + ' 100 A')
        self.new = self.root / 'new.apk'
        self.new.write_text(self.package + ' 101 A')

    def apply(self):
        return delivery.rotate(self.new, delivery.digest(self.new), True, self.root)

    def test_one_current_preserves_unrelated_and_archives_preview(self):
        (self.folder / 'legacy.APK').write_text(self.package + '.preview 9 B')
        (self.folder / 'other.apk').write_text('other 100 Z')
        (self.folder / 'notes').write_text('keep')
        plan = self.apply()
        self.assertEqual(Path(plan['destination']).read_bytes(), self.new.read_bytes())
        self.assertEqual(len(list(Path(plan['archived_in']).iterdir())), 2)
        self.assertEqual((self.folder / 'other.apk').read_text(), 'other 100 Z')
        self.assertEqual((self.folder / 'notes').read_text(), 'keep')
        self.assertEqual(len(list(self.folder.iterdir())), 3)

    def test_refusals_leave_original_intact(self):
        with self.assertRaises(ValueError):
            delivery.rotate(self.new, 'untested', True, self.root)
        for suffix in [' 100 A', ' 99 A', ' 101 B', '.preview 101 A']:
            self.new.write_text(self.package + suffix)
            with self.assertRaises(ValueError):
                self.apply()
            self.assertEqual(list(self.folder.iterdir()), [self.old])

    def test_rollback(self):
        scan = delivery.candidates
        with patch.object(delivery, 'candidates', side_effect=[scan(self.folder, self.package)] * 2 + [{}]):
            with self.assertRaises(ValueError):
                self.apply()
        self.assertEqual(list(self.folder.iterdir()), [self.old])
