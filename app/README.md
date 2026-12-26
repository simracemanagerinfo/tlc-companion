# TLC Companion — desktop candidate

Experimental development branch. IT/EN. Offline Electron/React application, SQLite in a separate user-data folder. Nothing in this directory is a published release.

## Build and run

Use Node.js 24 and Python 3.12. Build the parser and the decoder according to their respective docs. For development, run from repository root:

```sh
npm --prefix app ci
npm --prefix app test
npm --prefix app run typecheck
npm --prefix app run build
npm --prefix app run start
```

The development application invokes `python3 -m parser snapshot --save <file>` (Windows: `python`). The bundled/default decoder is selected from app/resources or decoder/target/release; an explicit local override is available in settings. No network download at runtime. Select only a trusted decoder executable.

For Windows packaging, place `tlc-save-reader.exe`, `tlc-kraken-decoder.exe`, the upstream decoder license texts in `decoder-licenses/`, and Python runtime license in `python-license.txt` under `app/resources/` (the project notices are tracked there), then `npm --prefix app run package`. The output is under `app/release/`. Packaging is preparation only. The unsigned candidate is not a Store submission or production release.

```sh
npm --prefix app run smoke  # Electron real window + synthetic demo
python parser/tests/make_fixture.py --out synthetic.sav
npm --prefix app run start -- --smoke-save /absolute/path/synthetic.sav
```

The second smoke uses the actual parser and UI on a synthetic fixture. On Windows the same `--smoke-save` argument is accepted by the unpacked candidate executable. Test results are separate from native game, real save, and completeness validation.

## How to use

Select a .sav manually or discover profile/slot candidates in the local Voyage save folder. Account.sav is excluded. Import into a new timeline or explicitly confirm that the selected slot belongs to the same manually selected world. Duplicate imports are ignored; divergent histories require a new timeline. Optional automatic refresh watches a chosen stable slot, retries limited failures and keeps the last valid snapshot.

Spoiler protection defaults on, displaying neutral labels rather than unverified internal identifiers. Assign a private recognizable local alias if desired. A quest may be activated, performed, turned in, or observed at different places. Associate either a whole quest or one recorded objective, with raw numeric observation and unverified objective status. A user-confirmed association is a personal annotation with evidence, not proof of global catalog coverage; changes/removal can be undone. Stable internal objective identities survive reorder; stale forms are rejected if the world or snapshot changes. A whole quest and its local task relations are not double-counted. The screen will never declare completion solely because all known activities are completed. Coordinates appear only if the parser supplies verified discovered coordinates. Missing coordinates do not remove a location from the list.

All files remain on the device. Raw saves are never copied into the SQLite database. Delete a timeline via Settings to remove companion data only, not game files. No telemetry, service account, external requests or game writes.

## Known limitations

No verified full catalog, no certified real location relation, no official live integration, and no inferred task-completion percentage. The proximity helper requires calibrated thresholds and verified short-interval player observations, so it remains inactive without evidence. Manual associations can address recorded tasks, but raw task values never imply completion. Missing tasks remain unknown, and an individual task does not classify the full quest as local. No automatic release.
