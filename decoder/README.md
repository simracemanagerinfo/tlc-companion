# TLC frame decoder

This program is an independent, bounded STDIN/STDOUT helper. No save file paths, network or game integration. It uses the public Rust crate lztans 0.1.1, pinned in Cargo.lock. Source: https://github.com/patodois/lztans/tree/18939f7b643b6909adf2940f3fa187deb9edbfe2 ; crate checksum as recorded in Cargo.lock and verified against the downloaded crate. Package metadata declares MIT OR Apache-2.0, with no runtime dependencies. Both supplied licenses are retained in licenses/. This is a notice for that dependency, not a choice of licence for TLC Companion itself.

The upstream author documents a clean-room implementation based on a prose format specification and comparisons against a reference decoder as a black box. This claim is not an independent legal or patent opinion. This project did not include source from the GPL reference decoder in the helper. No proprietary game DLL is bundled.

## Build
- Install Rust 1.88 or later.
- `cargo test --locked --manifest-path decoder/Cargo.toml`
- `cargo build --release --locked --manifest-path decoder/Cargo.toml`
- The executable is in `decoder/target/release/` (with .exe on Windows).
- Let the save reader invoke the executable; no user-supplied arguments.

Each frame is unsigned little-endian compressed length (4 bytes), raw length (4 bytes), and compressed bytes. Limits 262144 compressed / 131072 raw bytes; exact decoded bytes on STDOUT and flush. EOF closes the stream. Invalid input returns nonzero and a generic message, without leaking data. The reader validates the outer container, global size, total decoded length, GVAS structure, and input hash.

Known limitations: lztans rejects some stream families/features, including checksum-flagged blocks. No fallback silently changes or guesses input. Synthetic and real private verification are documented separately; no personal fixtures are committed. Raw or compressed import success for one game version does not prove all future saves.
