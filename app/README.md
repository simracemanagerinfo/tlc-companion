# TLC Companion — desktop candidate

Experimental development branch. IT/EN. Offline Electron/React application, SQLite in a separate user-data folder. Nothing in this directory is a published release.

## Build and run

Use Node.js 24 and Python 3.12. Build the parser and the decoder according to their respective docs. For development, run from repository root:

```sh
npm --prefix app ci
npm --prefix app test
npm --prefix app run typecheck
npm --prefix app run build  # compiles trusted integration modules and renderer
npm --prefix app run start
```

The development application invokes `python3 -m parser snapshot --save <file>` (Windows: `python`). The bundled/default decoder is selected from app/resources or decoder/target/release; an explicit local override is available in settings. No network download at runtime. Select only a trusted decoder executable.

For Windows packaging, place `tlc-save-reader.exe`, `tlc-kraken-decoder.exe`, the upstream decoder license texts in `decoder-licenses/`, and Python runtime license in `python-license.txt` under `app/resources/` (the project notices are tracked there), then `npm --prefix app run package`. The output is under `app/release/`. Packaging is preparation only. The unsigned candidate is not a Store submission or production release.

```sh
npm --prefix app run smoke  # Electron real window + synthetic demo
python parser/tests/make_fixture.py --out synthetic.sav
npm --prefix app run start -- --smoke-save /absolute/path/synthetic.sav
```

The second smoke uses the actual parser and UI on a synthetic fixture. On Windows the same `--smoke-save` argument is accepted by the unpacked candidate executable. An optional `--smoke-watchkeeper /absolute/path/synthetic.json` argument additionally tests the packaged validator, separate UI summary and forgetting; the dialog itself still requires operator interaction. Use only a synthetic fixture for smoke. For CI, set `TLC_SMOKE_RESULT_PATH` to an absolute, new .json path with `--smoke` or `--smoke-save`; the app writes a generic PASS/FAIL and phase marker once (exclusive creation, no overwrite), which can be checked in addition to the portable process exit. Normal launch never creates this marker. Test results are separate from native game, real save, and completeness validation.

## How to use

At startup Alpha 4 automatically discovers and imports the newest .sav by file modification time in the local Voyage Saved SaveGames directory, including files directly in the directory and bounded profile subdirectories. Account.sav is excluded. If two files have equal latest times, choose one explicitly. A first manually chosen file imports immediately; a different unbound file starts a separate timeline or asks for explicit confirmation in manual mode. The same saved slot is associated with its local timeline, with chronology checks and duplicate protection. Auto refresh watches the selected stable slot, retries limited failures and keeps the last valid snapshot. You can stop monitoring or disable startup auto-load in Settings. If discovery, parsing or decoding fails, a generic diagnostic is shown instead of silently reporting zero progress. The successful-import banner displays counts. No private paths are sent to the renderer or elsewhere.

Spoiler protection defaults on, displaying neutral labels rather than unverified internal identifiers. Assign a private recognizable local alias if desired. A quest may be activated, performed, turned in, or observed at different places. Associate either a whole quest or one recorded objective, with raw numeric observation and unverified objective status. A user-confirmed association is a personal annotation with evidence, not proof of global catalog coverage; changes/removal can be undone. Stable internal objective identities survive reorder; stale forms are rejected if the world or snapshot changes. A whole quest and its local task relations are not double-counted. The screen will never declare completion solely because all known activities are completed. Coordinates appear only if the parser supplies verified discovered coordinates. Missing coordinates do not remove a location from the list.

All files remain on the device. Raw saves are never copied into the SQLite database. Delete a timeline via Settings to remove companion data only, not game files. No telemetry, service account, external requests or game writes. Settings includes an experimental manual import of existing local Watchkeeper beta 12-shaped JSON snapshots. No mod or executable is installed or bundled; Update 8 source compatibility has not been tested. The reader accepts a stable nonempty JSON up to 4 MiB, validates it with the existing bounded validator and exposes only aggregate observed-record counts and unverified position presence. Absent observations remain unavailable, not zero. Nothing is joined to a save, DB, catalog, map or progress. The summary exists only in memory and can be forgotten. Raw identifiers, values, statuses, paths and source coordinates never reach the renderer.

## Known limitations

No verified full catalog, no certified real location relation, no official live integration, and no inferred task-completion percentage. The proximity helper requires calibrated thresholds and verified short-interval player observations, so it remains inactive without evidence. Manual associations can address recorded tasks, but raw task values never imply completion. Missing tasks remain unknown, and an individual task does not classify the full quest as local. No automatic release.

## Energy and production planner (Alpha 3)

Open the Planner tab without importing a save. Create a manual project, add machines and storage, connect compatible ports in the editable 2D schematic, adjust quantities and operating conditions, and inspect energy/resource balance, forecasts and sizing. Projects can be duplicated for scenarios, and are stored independently in a separate local SQLite database. The refinery example is synthetic and uses explicitly estimated/input rates; it is not measured game telemetry. Unknown values stay unknown, maintenance forecasts require explicit assumptions, and projected repair costs are separate from network simulation. No writes to game saves or live game integration.

On Windows, `npm --prefix app run start -- --smoke-planner` checks a synthetic energy network, UI calculation and database persistence without a save. It may also be combined with both previous synthetic smoke arguments. CI checks the final generic phase marker and can capture a synthetic screenshot separately.

Alpha 4 CI additionally exercises the automatic startup import from a synthetic SaveGames hierarchy containing root-level and nested slots (and excluded Account.sav), repeat import without duplicate worlds, and bundled portable entry point. No live game or private saves in public CI.
