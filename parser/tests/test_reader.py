import hashlib
import io
import json
import os
import pathlib
import struct
import subprocess
import sys
import tempfile
import unittest

from parser.container import (
    CHUNK_HEADER, CHUNK_NOMINAL, CONTAINER_MAGIC, decode_chunks, snapshot,
)
from parser.gvas import Reader, SaveError, gvas_snapshot, type_name
from make_fixture import fixture, fs, u32


class FakeDecoder:
    """Identity/controlled protocol stub; never presented as Kraken decoding."""
    def __init__(self, output):
        self.stdin = io.BytesIO()
        self.stdout = io.BytesIO(output)
    def wait(self):
        return 0


def chunk(data, *, raw_len=None, total_len=None, magic=CONTAINER_MAGIC):
    raw_len = len(data) if raw_len is None else raw_len
    total_len = len(data) if total_len is None else total_len
    return CHUNK_HEADER.pack(magic, CHUNK_NOMINAL, 2, len(data), raw_len, total_len, raw_len) + data


class ReaderTests(unittest.TestCase):
    def parse(self, raw):
        return gvas_snapshot(memoryview(raw), "a" * 64, 0)

    def test_synthetic_formats(self):
        for v in (30,31):
            s = self.parse(fixture(v))
            self.assertEqual(v, s["formatVersion"])
            self.assertEqual("900001", s["gameBuild"])
            self.assertEqual("2025-01-01T00:00:00Z", s["savedAt"])
            self.assertEqual(["completed", "inProgress"], [q["status"] for q in s["quests"]])
            self.assertEqual([{"key":"1","value":3}, {"key":"2","value":0}], s["quests"][1]["tasks"])
            self.assertEqual(["SyntheticPOI:Dock-A", "SyntheticPOI:Dock-B"], s["discoveries"]["locations"])
            self.assertEqual(["SyntheticItem:Tool-A"], s["scans"])
            self.assertIsNone(s["worldKey"])
            self.assertIsNone(s["playerPosition"])
            self.assertEqual([],s["locations"])
            self.assertIn("TASK_VALUES_RAW",s["warnings"])

    def test_unknown_status_not_completed(self):
        s=self.parse(fixture(unknown_status=True))
        self.assertEqual("unknown",s["quests"][1]["status"])
        self.assertIn("UNKNOWN_QUEST_STATUS",s["warnings"])

    def test_unknown_format(self):
        with self.assertRaisesRegex(SaveError,"UNSUPPORTED_SAVE_FORMAT"):
            self.parse(fixture(99))

    def test_truncated_or_oversized_string(self):
        for b in (u32(5)+b"x",u32(2**30),u32(4)+b"abcd"):
            with self.assertRaises(SaveError):
                Reader(memoryview(b)).fstring()

    def test_wide_string(self):
        raw=struct.pack("<i",-3)+"Aé\0".encode("utf-16-le")
        self.assertEqual("Aé",Reader(memoryview(raw)).fstring())

    def test_type_depth_is_bounded(self):
        malformed=(fs("Type")+u32(1))*100
        with self.assertRaisesRegex(SaveError,"TYPE_LIMIT"):
            type_name(Reader(memoryview(malformed)),[128])

    def test_duplicate_keys(self):
        with self.assertRaisesRegex(SaveError,"DUPLICATE_ASSET_ID"):
            self.parse(fixture(duplicate_quest=True))
        with self.assertRaisesRegex(SaveError,"DUPLICATE_TASK_KEY"):
            self.parse(fixture(duplicate_task=True))
        with self.assertRaisesRegex(SaveError,"DUPLICATE_ASSET_ID"):
            self.parse(fixture(duplicate_location=True))

    def test_incomplete_and_trailing(self):
        raw=fixture()
        for bad in (raw[:-1],raw[:100],raw+b"x"):
            with self.assertRaises(SaveError):
                self.parse(bad)

    def test_count_bound(self):
        with self.assertRaisesRegex(SaveError,"COUNT_LIMIT"):
            Reader(memoryview(u32(100_001))).count()

    def test_map_delta_not_assumed(self):
        with self.assertRaisesRegex(SaveError,"UNSUPPORTED_MAP_DELTA"):
            Reader(memoryview(u32(1)+u32(0))).map_count()

    def test_read_only_raw_and_prefixed(self):
        with tempfile.TemporaryDirectory() as d:
            for data in (fixture(),u32(len(fixture()))+fixture()):
                p=pathlib.Path(d)/"synthetic.sav"
                p.write_bytes(data)
                sha=hashlib.sha256(data).hexdigest()
                st=p.stat()
                s=snapshot(str(p))
                self.assertEqual(sha,s["contentHash"])
                self.assertEqual(data,p.read_bytes())
                self.assertEqual(st.st_mtime_ns,p.stat().st_mtime_ns)

    def test_cli_no_paths_in_parse_failure(self):
        with tempfile.TemporaryDirectory() as d:
            p=pathlib.Path(d)/"private-path-identifier.sav"
            p.write_bytes(b"not-a-save")
            r=subprocess.run([sys.executable,"-m","parser","snapshot","--save",str(p)],capture_output=True,check=False)
            self.assertEqual(2,r.returncode)
            self.assertEqual(b"",r.stdout)
            self.assertNotIn(b"private-path-identifier",r.stderr)
            self.assertIn(b"TLC_ERROR:",r.stderr)

    def test_cli_success(self):
        with tempfile.TemporaryDirectory() as d:
            p=pathlib.Path(d)/"synthetic.sav";p.write_bytes(fixture())
            r=subprocess.run([sys.executable,"-m","parser","snapshot","--save",str(p)],capture_output=True,check=True)
            self.assertEqual(1,json.loads(r.stdout)["schemaVersion"])
            self.assertEqual(b"",r.stderr)

    def test_account_rejected(self):
        with self.assertRaisesRegex(SaveError,"ACCOUNT_SAVE_NOT_SUPPORTED"):
            snapshot("Account.sav")

    def test_compressed_requires_configured_helper(self):
        with tempfile.TemporaryDirectory() as d:
            p=pathlib.Path(d)/"synthetic.sav";p.write_bytes(chunk(b"foo"))
            with self.assertRaisesRegex(SaveError,"KRAKEN_DECODER_REQUIRED"):
                snapshot(str(p),decoder_path=None)


class ChunkTests(unittest.TestCase):
    def decode(self, raw, output):
        return decode_chunks(io.BytesIO(raw),len(raw),FakeDecoder(output),hashlib.sha256())

    def test_protocol_stub(self):
        a,b=b"abc",b"de"
        self.assertEqual(a+b,self.decode(chunk(a)+chunk(b),a+b))

    def test_invalid_or_truncated_headers(self):
        for bad in (b"x",chunk(b"x",magic=b"x"*8),chunk(b"x",raw_len=CHUNK_NOMINAL+1),chunk(b"x",total_len=2),chunk(b"abc")[:-1]):
            with self.assertRaises(SaveError):
                self.decode(bad,b"")

    def test_decoder_short_or_extra_output(self):
        for out in (b"a",b"abcd"):
            with self.assertRaises(SaveError):
                self.decode(chunk(b"abc"),out)


if __name__ == "__main__":
    unittest.main()
