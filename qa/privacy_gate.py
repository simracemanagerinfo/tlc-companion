"""Conservative repository and package privacy check. Does not inspect real saves."""
from __future__ import annotations

import argparse
import pathlib
import re
import subprocess
import sys
import zipfile
from urllib.parse import unquote

STEAM_ID = re.compile(rb"(?<![0-9])7656119[0-9]{10}(?![0-9])")
SAVE_MAGIC = (b"GVAS", bytes.fromhex("c1832a9e22222222"))
ARCHIVE_PART = re.compile(r"\.zip\.part\d+$", re.IGNORECASE)
PRIVATE_NAMES = {"account.sav", "salvataggiotlc.zip", "save_evidence.md", "parser_evidence.md", "app_evidence.md", "integration_evidence.md"}

def suspicious_name(name: str) -> bool:
    p = pathlib.PurePosixPath(name.replace("\\", "/"))
    return (
        p.suffix.lower() in {".sav", ".gvas"}
        or p.name.lower() in PRIVATE_NAMES
        or bool(ARCHIVE_PART.search(p.name))
        or bool(STEAM_ID.search(name.encode("utf-8", errors="replace")))
    )

def suspicious_data(path: pathlib.Path) -> bool:
    # Bounded scan for direct save signatures and accidental Steam identifiers.
    # This gate is not proof that arbitrary binaries or compressed bytes are clean.
    with path.open("rb") as f:
        header = f.read(8)
        if any(header.startswith(m) for m in SAVE_MAGIC):
            return True
        f.seek(0)
        if path.suffix.lower() in {".json", ".txt", ".jsonl", ".ndjson", ".md", ".csv", ".log", ".py", ".ts", ".tsx", ".js", ".cjs", ".mjs", ".yml", ".yaml", ".toml", ".ini", ".xml", ".html"}:
            tail = b""
            while chunk := f.read(1024 * 1024):
                data = tail + chunk
                if STEAM_ID.search(data):
                    return True
                tail = data[-32:]
    return False

def check_repo(root: pathlib.Path) -> int:
    entries = subprocess.check_output(["git", "-C", str(root), "ls-files", "-z"]).split(b"\0")
    count = 0
    for raw in entries:
        if not raw:
            continue
        name = raw.decode("utf-8", errors="replace")
        path = root / name
        if suspicious_name(name):
            count += 1
        elif path.is_file() and not path.is_symlink() and suspicious_data(path):
            count += 1
    return count

def check_directory(path: pathlib.Path) -> int:
    if not path.is_dir():
        raise ValueError("unpacked candidate directory missing")
    count = 0
    for entry in path.rglob("*"):
        if entry.is_symlink():
            count += 1
        elif entry.is_file() and (suspicious_name(entry.relative_to(path).as_posix()) or suspicious_data(entry)):
            count += 1
    return count

def check_package(path: pathlib.Path) -> int:
    if path.suffix.lower() not in {".zip", ".msix", ".appx"}:
        raise ValueError("use a ZIP/MSIX/APPX archive; opaque EXE needs separate packaging review")
    with zipfile.ZipFile(path) as archive:
        return sum(suspicious_name(entry.filename) or suspicious_name(unquote(entry.filename, errors="strict")) for entry in archive.infolist())

def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root", type=pathlib.Path, default=pathlib.Path.cwd())
    p.add_argument("--package", type=pathlib.Path, action="append", default=[])
    p.add_argument("--directory", type=pathlib.Path, action="append", default=[])
    a = p.parse_args()
    count = check_repo(a.root)
    for package in a.package:
        count += check_package(package)
    for directory in a.directory:
        count += check_directory(directory)
    if count:
        print(f"Privacy gate FAILED ({count} suspicious entries; paths omitted).", file=sys.stderr)
        return 1
    print("Privacy gate passed (tracked/unpacked paths, direct save header, text Steam IDs, archive entry names).")
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
