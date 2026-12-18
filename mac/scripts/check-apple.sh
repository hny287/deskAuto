#!/bin/sh
# Type-check and lint every crate for the Mac (aarch64-apple-darwin) from Linux, without Apple's SDK: `cargo clippy`
# never links, so stand-in `cc`/`ar` (scripts/fakecc) only have to get SQLite's build script through.
# Needs: rustup target add aarch64-apple-darwin. The real build runs on macOS in CI.
set -e
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/.."
[ -f ui/dist/index.html ] || (cd .. && node mac/ui/build.mjs)
CC_aarch64_apple_darwin="$here/fakecc/cc" AR_aarch64_apple_darwin="$here/fakecc/ar" \
  cargo clippy -p deskauto-macos -p deskauto-ax -p deskauto-mac --target aarch64-apple-darwin -- -D warnings
