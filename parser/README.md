# SaveReader (offline, read only)

Requirements for development: Python 3.11 or newer. The reader itself uses
only the standard library. Read a save from a stable copy or with the game
closed; it opens the file in binary read-only mode, performs bounded reads,
checks file identity/size/mtime before returning, and computes SHA-256 over
the original bytes.

## Run

From the repository root:

```sh
python -m parser snapshot --save /path/to/save.sav --decoder /path/to/tlc-kraken-decoder
```

On Windows use the `tlc-kraken-decoder.exe` produced from `decoder/`; see its
own build instructions. Alternatively set `TLC_DECODER` to that trusted
executable. Raw GVAS input (e.g. the synthetic fixture) requires no decoder.

The packaged parser can discover the exact adjacent executable
`tlc-kraken-decoder.exe` (Windows) or `tlc-kraken-decoder` (Linux) when no
explicit decoder is configured. It never searches the save directory for
executables. Do not select an untrusted executable. Build a candidate parser
from the repository root using the packaging/CI versions of PyInstaller, e.g.:

```sh
python -m PyInstaller --paths . --onefile --name tlc-save-reader parser/cli.py
```

A missing helper is an explicit `TLC_ERROR:KRAKEN_DECODER_REQUIRED` error, not
an empty save. Successful stdout is a single JSON record. On failure the
exit code is 2 and a stable diagnostic is written to stderr; it does not
contain the save path. The stdout contains **player-local save data**; do
not place it in CI logs, repository files, screenshots, telemetry or public
fixtures.

## Snapshot schema 1

- `source: "save"`, `schemaVersion: 1`, `gameBuild` string,
  `formatVersion` integer, `savedAt` UTC ISO timestamp or null, `contentHash`
  SHA-256 of input bytes, `worldKey` null until unique world identity is
  independently proven.
- `quests` records carry `id` (opaque compound PrimaryAssetType:PrimaryAssetName),
  `assetType`, `status` (completed, inProgress, unknown), `rawStatus`, and
  `tasks` (`key` decimal string and raw uint32 `value`). Do not treat
  positive task values as objective completion.
- `discoveries` separates locations, items, professions and gameVersions;
  `scans` lists opaque asset IDs. IDs must not be used as player-facing text
  in anti-spoiler mode. No undiscovered catalog is present.
- `locations`, `playerPosition`, `shipPosition` reserved for independently
  verified coordinates; empty/null now. A player vector in the binary is
  not a verified map coordinate or location-to-mission relation.
- `warnings` lists stable codes. World identity, coordinate interpretation
  and raw task semantics currently remain unverified. A valid internal
  `LastUpdateTime` (Unix seconds UTC) is preferred over file mtime.

## Compatibility and failure-safe handling

This is a deliberately bounded profile reader for the observed TLC 30/31
saves: GVAS v3, UE package versions 522/1018, complete typed property tags,
one GameProgress map value. It is not a universal Unreal serializer.
Unknown root versions, unsupported property flag extensions, ambiguous
multi-world maps, malformed/truncated property or block boundaries, unknown
required types and invalid duplicate IDs fail closed. Missing required
progress structures are not reported as zero progress. Unknown enum statuses
remain unknown. The parser skips large irrelevant tagged bodies (e.g.
PersistentActors) by their checked size instead of materializing their
contents. It has explicit byte, count, string and nesting caps.

The observed compressed container uses 49-byte block headers, 128 KiB nominal
decoded chunks, compression method 2, repeated compressed and raw lengths,
and starts its decoded buffer with a four-byte little-endian length followed
by GVAS. The length excludes the prefix; it must exactly match all bytes
following it. The reader validates all headers and bounds before forwarding
each chunk. It validates the decompressed prefix and GVAS structure, not
just the compressed decoder's exit status.

The decoder is an isolated, replaceable executable:
- stdin: repeated frames, each little-endian uint32 compressed byte count,
  uint32 expected uncompressed byte count, then compressed bytes.
- stdout: exactly the expected uncompressed bytes for that frame, flush
  before reading the next frame, no other output. Exit zero on clean EOF.
- Maximum compressed frame 262144 bytes, maximum raw frame 131072 bytes.
- No network, save pathname or access to the game is needed by the decoder.
- Parent limits total raw size to 512 MiB and decode duration to 120 seconds,
  kills a stalled child, and rejects short or extra output.

The candidate helper uses the separately pinned lztans decoder (upstream
declares MIT OR Apache-2.0). GPL reference decoder code/binaries are not
included. Runtime dependency provenance and packaging follow the helper's
notices and project release review; no project license is chosen here.

## Tests

```sh
python -m unittest discover -s parser/tests -v
python parser/tests/make_fixture.py --out synthetic.sav
python -m parser snapshot --save synthetic.sav
```

The fixture contains only invented synthetic asset identities; it exercises
the observed GVAS structure with two quests and two discovered places, but
does not create any authoritative local relationship or coverage claim.
The generator refuses to overwrite an existing file. Never use an existing
game save path as its output. Compressed-frame protocol unit tests use an
explicit identity stub, **not** Kraken; real compressed regression evidence is
recorded in the project's restricted test report. No real saves or extracted
data are included in this repository.
