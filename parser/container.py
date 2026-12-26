"""Integrity-checked read-only input container for TLC saves.

A Kraken decoder is optional and user-specified. Its process protocol is
independent of any third-party implementation. No decoder code or binary is
bundled here. Only a trusted local executable must be configured.
"""
from __future__ import annotations

import hashlib
import os
import pathlib
import struct
import subprocess
import threading
from typing import BinaryIO

from .gvas import SaveError, gvas_snapshot

CONTAINER_MAGIC = bytes.fromhex("c1832a9e22222222")
CHUNK_HEADER = struct.Struct("<8sQBQQQQ")
CHUNK_NOMINAL = 131072
MAX_RAW_BYTES = 512 * 1024 * 1024
MAX_COMPRESSED_BYTES = 128 * 1024 * 1024
MAX_CHUNK_BYTES = 2 * CHUNK_NOMINAL
MAX_CHUNKS = 8192
DECODER_TIMEOUT = 120.0


def read_exact(f: BinaryIO, n: int, code: str) -> bytes:
    data = f.read(n)
    if len(data) != n:
        raise SaveError(code)
    return data


def decode_chunks(f: BinaryIO, file_size: int, decoder: subprocess.Popen, digest) -> bytearray:
    output = bytearray()
    position = 0
    count = 0
    while position < file_size:
        count += 1
        if count > MAX_CHUNKS or file_size - position < CHUNK_HEADER.size:
            raise SaveError("CHUNK_HEADER_LIMIT")
        header = read_exact(f, CHUNK_HEADER.size, "TRUNCATED_CHUNK_HEADER")
        digest.update(header)
        magic, nominal, method, clen, rlen, ctotal, rtotal = CHUNK_HEADER.unpack(header)
        if (magic, nominal, method) != (CONTAINER_MAGIC, CHUNK_NOMINAL, 2):
            raise SaveError("UNSUPPORTED_CHUNK_PROFILE")
        position += CHUNK_HEADER.size
        if not (0 < clen <= MAX_CHUNK_BYTES and 0 < rlen <= nominal):
            raise SaveError("CHUNK_LENGTH_LIMIT")
        if (clen, rlen) != (ctotal, rtotal) or clen > file_size - position:
            raise SaveError("CHUNK_LENGTH_MISMATCH")
        if rlen > MAX_RAW_BYTES - len(output):
            raise SaveError("DECOMPRESSED_SIZE_LIMIT")
        block = read_exact(f, clen, "TRUNCATED_CHUNK")
        digest.update(block)
        position += clen
        # The decoder reads a framed block and returns exactly rlen raw bytes.
        # The next frame is sent only after the previous response is consumed.
        assert decoder.stdin is not None and decoder.stdout is not None
        decoder.stdin.write(struct.pack("<II", clen, rlen))
        decoder.stdin.write(block)
        decoder.stdin.flush()
        output.extend(read_exact(decoder.stdout, rlen, "DECODER_TRUNCATED_OUTPUT"))
    if f.read(1):
        raise SaveError("FILE_CHANGED_DURING_READ")
    assert decoder.stdin is not None and decoder.stdout is not None
    decoder.stdin.close()
    if decoder.stdout.read(1):
        raise SaveError("DECODER_EXTRA_OUTPUT")
    if decoder.wait() != 0:
        raise SaveError("DECODER_FAILED")
    return output


def decode_compressed(f: BinaryIO, size: int, decoder_path: str | None, digest) -> bytearray:
    if size > MAX_COMPRESSED_BYTES:
        raise SaveError("COMPRESSED_SIZE_LIMIT")
    if decoder_path is None:
        raise SaveError("KRAKEN_DECODER_REQUIRED")
    try:
        # Absolute path, no searches based on save content, no shell. Windows
        # scripts are deliberately unsupported; configure a trusted .exe.
        exe = pathlib.Path(decoder_path).expanduser().resolve(strict=True)
        if not exe.is_file() or (os.name == "nt" and exe.suffix.lower() != ".exe"):
            raise SaveError("DECODER_INVALID_PATH")
        process = subprocess.Popen(
            [str(exe)],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, shell=False,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0,
        )
    except (OSError, RuntimeError) as exc:
        raise SaveError("DECODER_UNAVAILABLE") from exc
    result: dict = {}
    finished = threading.Event()

    def worker():
        try:
            result["data"] = decode_chunks(f, size, process, digest)
        except SaveError as exc:
            result["error"] = exc
        except (BrokenPipeError, OSError, ValueError):
            result["error"] = SaveError("DECODER_IO_FAILURE")
        finally:
            finished.set()

    thread = threading.Thread(target=worker, daemon=True)
    thread.start()
    try:
        if not finished.wait(DECODER_TIMEOUT):
            raise SaveError("DECODER_TIMEOUT")
        if "error" in result:
            raise result["error"]
        if "data" not in result:
            raise SaveError("DECODER_FAILED")
        return result["data"]
    finally:
        if process.poll() is None:
            process.kill()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            pass
        finished.wait(5)
        for pipe in (process.stdin, process.stdout):
            if pipe is not None and not pipe.closed and finished.is_set():
                pipe.close()


def identity(st: os.stat_result):
    return st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns


def snapshot(save_path: str, decoder_path: str | None = None) -> dict:
    p = pathlib.Path(save_path)
    if p.name.lower() == "account.sav":
        raise SaveError("ACCOUNT_SAVE_NOT_SUPPORTED")
    try:
        with p.open("rb") as f:
            before = os.fstat(f.fileno())
            if not (0 < before.st_size <= MAX_RAW_BYTES + 4):
                raise SaveError("INPUT_SIZE_LIMIT")
            first = f.read(8)
            f.seek(0)
            digest = hashlib.sha256()
            if first.startswith(b"GVAS") or first[4:8] == b"GVAS":
                data: bytes | bytearray = f.read(before.st_size + 1)
                if len(data) != before.st_size:
                    raise SaveError("FILE_CHANGED_DURING_READ")
                digest.update(data)
            elif first == CONTAINER_MAGIC:
                data = decode_compressed(f, before.st_size, decoder_path, digest)
                # Observed compressed TLC format stores GVAS length first.
                if len(data) < 8 or struct.unpack_from("<I", data)[0] != len(data) - 4:
                    raise SaveError("GVAS_LENGTH_MISMATCH")
            else:
                raise SaveError("UNSUPPORTED_FILE_MAGIC")
            if identity(os.fstat(f.fileno())) != identity(before) or identity(p.stat()) != identity(before):
                raise SaveError("FILE_CHANGED_DURING_READ")
            if len(data) > MAX_RAW_BYTES:
                raise SaveError("DECOMPRESSED_SIZE_LIMIT")
            view = memoryview(data)
            if bytes(view[:4]) == b"GVAS":
                gvas = view
            elif len(view) >= 8 and bytes(view[4:8]) == b"GVAS" and struct.unpack_from("<I", view)[0] == len(view) - 4:
                gvas = view[4:]
            else:
                raise SaveError("INVALID_GVAS_MAGIC")
            return gvas_snapshot(gvas, digest.hexdigest(), before.st_mtime)
    except OSError as exc:
        # Paths may contain a Steam identifier; never reveal exception text.
        raise SaveError("SAVE_READ_FAILED") from exc
