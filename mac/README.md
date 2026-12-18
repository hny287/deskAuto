# DeskAuto for Mac

A native Mac app that works your Mac for you: hold ⌥Space and say what you need, and it reads your apps, clicks and
types, showing each step on screen. Standalone (it calls the AI you choose directly); a DeskAuto server is optional.

| Folder | What |
|---|---|
| `core/` | everything that does not need macOS, tested on any OS against fakes (`cargo test -p deskauto-core`) |
| `macos/` | the macOS side: accessibility, input, screenshots |
| `ax-probe/` | `deskauto-ax`: dump an app's accessibility tree, act on ids |
| `src-tauri/` | the app |
| `ui/` | the windows and the agent loop (`pnpm build:mac-ui`) |

Build on a Mac: `pnpm install && pnpm build:mac-ui && cd mac/src-tauri && pnpm exec tauri build --bundles app`.
