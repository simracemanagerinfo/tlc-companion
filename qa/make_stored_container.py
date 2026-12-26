"""Wrap a synthetic raw GVAS in stored Kraken frames for CI; never use real saves."""
from __future__ import annotations
import argparse
import pathlib
import struct

BLOCK = 131_072
MAGIC = bytes.fromhex("c1832a9e22222222")

def wrap(raw: bytes) -> bytes:
    if not raw.startswith(b"GVAS") or len(raw) > 4 * BLOCK:
        raise ValueError("expected small synthetic raw GVAS")
    payload = struct.pack("<I", len(raw)) + raw
    frames = []
    for i in range(0, len(payload), BLOCK):
        chunk = payload[i:i + BLOCK]
        # An uncompressed Kraken block still exercises framing and the real decoder.
        compressed = b"\xcc\x06" + chunk
        sizes = struct.pack("<QQ", len(compressed), len(chunk))
        frames.append(MAGIC + struct.pack("<Q", BLOCK) + b"\x02" + sizes + sizes + compressed)
    return b"".join(frames)

if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--input", type=pathlib.Path, required=True)
    p.add_argument("--output", type=pathlib.Path, required=True)
    a = p.parse_args()
    if a.input.resolve() == a.output.resolve():
        raise ValueError("input and output must differ")
    # Exclusive create, never overwrite input or existing files.
    with a.output.open("xb") as f:
        f.write(wrap(a.input.read_bytes()))
