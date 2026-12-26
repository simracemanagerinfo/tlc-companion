import pathlib
import tempfile
import unittest
import zipfile

from privacy_gate import check_directory, check_package, suspicious_data, suspicious_name

class PrivacyGateTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.temp.name)

    def tearDown(self):
        self.temp.cleanup()

    def test_synthetic_name_and_forbidden_name(self):
        self.assertFalse(suspicious_name("parser/tests/generate_fixture.py"))
        self.assertTrue(suspicious_name("subdir/demo.SAV"))
        self.assertTrue(suspicious_name("private/SalvataggioTLC.zip.part006"))
        self.assertTrue(suspicious_name("reports/save_evidence.md"))

    def test_raw_header(self):
        path = self.root / "misnamed.bin"
        path.write_bytes(b"GVAS" + b"\x00" * 8)
        self.assertTrue(suspicious_data(path))

    def test_identifier_across_buffer_boundary(self):
        # Fabricated pattern, not a user identifier.
        marker = b"7656119" + b"0" * 10
        path = self.root / "output.txt"
        path.write_bytes(b"a" * (1024 * 1024 - 6) + marker)
        self.assertTrue(suspicious_data(path))

    def test_clean_and_dirty_directory(self):
        (self.root / "README.txt").write_text("only synthetic content", encoding="utf-8")
        self.assertEqual(check_directory(self.root), 0)
        (self.root / "data.sav").write_bytes(b"synthetic marker")
        self.assertEqual(check_directory(self.root), 1)

    def test_archive_entries(self):
        path = self.root / "candidate.zip"
        with zipfile.ZipFile(path, "w") as archive:
            archive.writestr("app.exe", "synthetic mock")
            archive.writestr("data.sav", "synthetic marker")
            archive.writestr("second%2Esav", "synthetic marker")
        self.assertEqual(check_package(path), 2)

if __name__ == "__main__":
    unittest.main()
