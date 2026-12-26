"""TLC Companion CLI. Exactly one JSON snapshot on stdout after success."""
from __future__ import annotations

import argparse
import json
import os
import pathlib
import sys

from parser.container import snapshot
from parser.gvas import SaveError


def main(argv: list[str] | None = None) -> int:
    arg = argparse.ArgumentParser(prog="tlc-save-reader")
    sub = arg.add_subparsers(dest="action", required=True)
    cmd = sub.add_parser("snapshot", help="read a TLC .sav file without writing it")
    cmd.add_argument("--save", required=True, help="local file path")
    cmd.add_argument("--decoder", default=os.environ.get("TLC_DECODER"), help="trusted local Kraken decoder executable")
    args = arg.parse_args(argv)
    try:
        decoder = args.decoder
        if decoder is None and getattr(sys, "frozen", False):
            name = "tlc-kraken-decoder.exe" if os.name == "nt" else "tlc-kraken-decoder"
            adjacent = pathlib.Path(sys.executable).resolve().with_name(name)
            if adjacent.is_file():
                decoder = str(adjacent)
        result = snapshot(args.save, decoder)
    except SaveError as exc:
        print(f"TLC_ERROR:{exc.code}", file=sys.stderr)
        return 2
    except (MemoryError, RecursionError):
        print("TLC_ERROR:RESOURCE_LIMIT", file=sys.stderr)
        return 2
    # ASCII escaping keeps redirected stdout portable on Windows.
    print(json.dumps(result, ensure_ascii=True, separators=(",", ":"), allow_nan=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
