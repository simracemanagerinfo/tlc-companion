import pathlib
import struct
import tempfile
import unittest
import xml.etree.ElementTree as ET
import zipfile

from build_msix import BASE, OID, UAP10, RESCAP, tag, stage, check_archive

class MsixTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.root=pathlib.Path(self.temp.name)
        self.source=self.root/'source';self.source.mkdir()
        (self.source/'TLC Companion.exe').write_bytes(b"synthetic, not executable")

    def tearDown(self):
        self.temp.cleanup()

    def make_stage(self,target=None,version="0.1.0.0"):
        target=target or self.root/'stage'
        stage(self.source,target,"GameFacility.TLCCompanion.Dev","CN=Development, "+OID,"Development",version)
        return target

    def test_manifest_and_assets(self):
        target=self.make_stage()
        xml=ET.parse(target/'AppxManifest.xml').getroot()
        identity=xml.find(tag(BASE,"Identity"))
        self.assertTrue(identity.attrib["Publisher"].endswith(OID))
        self.assertEqual(identity.attrib["ProcessorArchitecture"],"x64")
        app=xml.find(f"{tag(BASE,'Applications')}/{tag(BASE,'Application')}")
        self.assertEqual(app.attrib[tag(UAP10,"TrustLevel")],"mediumIL")
        self.assertEqual(app.attrib["Executable"],"TLC Companion.exe")
        self.assertIsNotNone(xml.find(f"{tag(BASE,'Capabilities')}/{tag(RESCAP,'Capability')}"))
        for name,n in [("StoreLogo.png",50),("Square44x44Logo.png",44),("Square150x150Logo.png",150)]:
            data=(target/'TlcPackageAssets'/name).read_bytes()
            self.assertEqual(struct.unpack_from(">II",data,16),(n,n))
        self.assertEqual((self.source/'TLC Companion.exe').read_bytes(),b"synthetic, not executable")
        self.assertFalse((self.source/'AppxManifest.xml').exists())

    def test_invalid_version_and_existing_stage_rejected(self):
        with self.assertRaises(ValueError): self.make_stage(version="bad")
        target=self.make_stage()
        with self.assertRaises(ValueError): self.make_stage(target)

    def test_archive_has_all_resources(self):
        path=self.root/'dev.msix'
        with zipfile.ZipFile(path,"w") as archive:
            for name in ["AppxManifest.xml","AppxBlockMap.xml","TLC%20Companion.exe","resources/tlc-save-reader.exe","resources/tlc-kraken-decoder.exe"]:
                archive.writestr(name,b"synthetic")
        check_archive(path)
        with zipfile.ZipFile(path,"a") as archive: archive.writestr("AppxSignature.p7x",b"synthetic")
        with self.assertRaises(ValueError):check_archive(path)

    def test_incomplete_archive_rejected(self):
        path=self.root/'incomplete.msix'
        with zipfile.ZipFile(path,"w") as archive: archive.writestr("AppxManifest.xml",b"synthetic")
        with self.assertRaises(ValueError):check_archive(path)

if __name__=="__main__":
    unittest.main()
