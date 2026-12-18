# DeskAuto for Mac

A native Mac app that works your Mac for you: hold ⌥Space and say what you need, and it reads your apps, clicks and
types, showing each step on screen. It calls the AI you choose directly (Anthropic, OpenAI, Google, or a model on your
Mac through Ollama or LM Studio); a DeskAuto server is optional.

## Install

Download `DeskAuto.dmg` from the [latest release](https://github.com/hny287/deskAuto/releases?q=mac-v), drag DeskAuto to
Applications and open it. The first time macOS blocks it (open source, not notarised): open System Settings › Privacy &
Security and click **Open Anyway**, or run `xattr -dr com.apple.quarantine /Applications/DeskAuto.app` once.
DeskAuto then asks for two permissions, Accessibility and Screen Recording; the rest (Microphone, Speech) only when first
needed. Later versions install from inside the app (Settings › Check), keeping your permissions.

## What is where

| Folder | What |
|---|---|
| `core/` | everything that does not need macOS, tested on any OS against fakes: element ids and the re-check, the line format, the safety rules, the guard, approvals, settle, typing, the store, the step cache, the tools, MCP tokens, updates |
| `macos/` | the macOS side: accessibility, input, screenshots, the keyboard layout, the input tap |
| `ax-probe/` | `deskauto-ax`: read an app's accessibility tree, act on it, re-check, screenshot, watch input |
| `fixture/` | FixtureApp, a small AppKit app for end-to-end runs |
| `src-tauri/` | the app: commands, windows, overlay, hotkeys, Keychain, provider fetch, voice, sounds, the server link, MCP, tunnels, the updater |
| `ui/` | the windows (command bar, chat, History, Settings, welcome, overlay) and the agent loop (`ui/src/agent`) |
| `CHECKLIST.md` | what only a real Mac can show: run it before a release |

The loop's shared System 1 code (deciders, text-match ranking) is in `lib/decide/` at the repository root.

## Build from source (on a Mac)

```sh
pnpm install
mac/scripts/local-identity.sh                 # once: a self-signed certificate for your own builds
pnpm build:mac-ui
cd mac/src-tauri && APPLE_SIGNING_IDENTITY="DeskAuto Local" pnpm exec tauri build --bundles app
```

Use the same certificate for every build: macOS ties DeskAuto's permissions to it. `tauri dev` gives the permissions to
your terminal instead; test with signed builds.

Tests that run anywhere: `cargo test -p deskauto-core` (in `mac/`) and `pnpm vitest run tests/mac-*.test.ts`.
`mac/scripts/check-apple.sh` type-checks and lints every Mac crate from Linux.

## Releases

Push a tag `mac-v<version>` (matching `src-tauri/tauri.conf.json`): `.github/workflows/mac-release.yml` builds, signs
with the project's stable certificate (repository secrets `MAC_CERT_P12`, base64 of a .p12, and `MAC_CERT_PASSWORD`;
identity "DeskAuto Self-Signed") and publishes `DeskAuto.zip`, `DeskAuto.dmg` and `SHA256SUMS`. The app updates only to a
release signed with that same certificate.
