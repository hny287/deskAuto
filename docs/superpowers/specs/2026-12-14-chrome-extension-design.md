# DeskAuto for Chrome: tasks in a tab you share

Date: 2026-12-14 · Branch: `feat/chrome-extension`

## Goal

Let a DeskAuto task run in the user's own Chrome, in one tab they choose, with their logins, while they watch it
happen live. DeskAuto is self-hosted, so the extension works with any DeskAuto server the user points it at.

Success: a user installs the extension, enters their DeskAuto address, connects with one click, shares a tab, picks
"Your Chrome: ‹tab title›" when starting a task, and the agent uses its normal browser tools in that tab until the
user or the task stops it.

## Decisions

| Question | Decision |
|---|---|
| What can the agent reach? | **One tab the user shares.** It can navigate within that tab; nothing else. |
| How does the extension sign in? | **Address field + Connect button** (`chrome.identity.launchWebAuthFlow`), with an approval page on the user's server that issues an API key. |
| How is a task tied to the tab? | **Share first, then pick.** Shared tabs appear in the "Where it runs" picker; greyed out when none is shared. |
| How is the tab driven? | **Relay CDP** (Chrome DevTools Protocol) between `chrome.debugger` and the server, and drive it with the existing Playwright-based browser tools as a new provider, `extension`. |

Rejected: a custom high-level command set in the extension (duplicates every browser tool); content scripts only
(synthetic input, visible-area screenshots, breaks on many sites).

Defaults: no live view (the user is looking at the tab); one task per shared tab; the user's own input is never
blocked.

## Architecture

```
Your Chrome                               DeskAuto server (server.mjs, same port)
┌──────────────────────────┐   wss://<your-desk>/ext/connect    ┌──────────────────────────────┐
│ extension/               │ ─────────────────────────────────► │ server/ext-relay.mjs         │
│  popup: address, Connect,│   (outbound from the extension;    │  one socket per browser,     │
│   share this tab, Stop   │    API key in the first message)   │  which tab each user shared  │
│  background worker:      │ ◄── CDP commands ──────────────────│                              │
│   chrome.debugger on the │ ─── CDP replies + events ────────► │  local CDP endpoint for      │
│   ONE shared tab         │                                    │  Playwright (secret URL)     │
└──────────────────────────┘                                    └──────────────┬───────────────┘
                                                                               │ connectOverCDP
                                                                ┌──────────────▼───────────────┐
                                                                │ CloudBrowser provider        │
                                                                │ 'extension' → existing tools │
                                                                └──────────────────────────────┘
```

### Units

1. **`extension/`** (new top-level folder): Manifest V3, plain JavaScript, no build step.
   - `manifest.json`: permissions `debugger`, `identity`, `storage`, `tabs`. No host permissions needed (WebSockets
     and `launchWebAuthFlow` do not need them).
   - `popup.html` / `popup.js`: address field, Connect, "Let DeskAuto use this tab", Stop, connection status.
   - `background.js`: the WebSocket to the server, `chrome.debugger` attach/detach, the 20-second ping.
   - `router.js`: pure module, no `chrome.*` calls: decides for each CDP message from the server whether to answer
     it locally, refuse it, or pass it to the tab. Tested directly.
   - `README.md`: install (load unpacked), connect, and the manual test checklist.
2. **`server/ext-relay.mjs`**: mounted in `server.mjs`'s upgrade handler under `/ext/`.
   - `/ext/connect`: the extension's socket. First message must be `{type:'hello', key}`; the key is checked with
     `userForKey` (`lib/api-keys.ts`). Keeps a registry on `globalThis` (like `globalThis.__cua`) of
     share (random `shareId`, never `tabId`: tab ids collide across browsers) → user, `tabId`, `title`, `url`, socket.
   - `/ext/cdp/<secret>`: the local CDP endpoint Playwright connects to. One-time secret per session, accepted only
     from loopback. Messages are relayed to and from the extension socket.
3. **Provider `extension`** in `lib/sandbox/cloud-browser.ts`: `BrowserSpec` gains `{ provider: 'extension'; userId: string; shareId: string }`.
   `acquire()` asks the relay for a secret endpoint (checking the share belongs to `userId`) and connects with
   `connectOverCDP`. `release()` tells the relay to detach. `get()` never replaces a lost browser for this provider;
   `destroy()` never sends `Browser.close`. `PROVIDER_NAME.extension = 'Your Chrome'`.
4. **Approval page** `app/(app)/extension/connect`: behind normal sign-in. Shows what is being allowed; Approve
   creates an API key named "Chrome extension" with `createKey` and redirects to the extension. Approve is a
   same-origin POST and goes through the existing cross-site checks.
5. **`GET /api/ext/tabs`**: the signed-in user's shared tabs (title, url, id), for the picker.
6. **"Where it runs" picker**: adds "Your Chrome: ‹tab title›" per shared tab; greyed out with "Click the DeskAuto
   extension icon on a tab to share it" when none is shared.

## Flows

### Connect (once per browser)

1. User enters their DeskAuto address (e.g. `https://desk.example.com`, `http://localhost:3000`) and clicks Connect.
2. Extension calls `launchWebAuthFlow` on
   `‹address›/extension/connect?redirect=‹chrome.identity.getRedirectURL()›&state=‹random›`.
3. DeskAuto's login runs if needed; the approval page asks: "Allow the DeskAuto Chrome extension to control tabs you
   choose to share?" Approve / Cancel.
4. On Approve the server creates the key and redirects to `https://‹ext-id›.chromiumapp.org/#key=…&state=…`.
   The redirect must match `^https://[a-p]{32}\.chromiumapp\.org/$` exactly, or the page refuses.
5. The extension checks `state`, stores address and key in `chrome.storage.local` (never `sync`).

The key is listed in Settings → API keys; revoking it disconnects the extension.

### Share a tab

1. "Let DeskAuto use this tab" → worker opens `wss://‹address›/ext/connect`, sends `{type:'hello', key}`, then
   `{type:'share', tabId, title, url}`. Title and URL changes are sent as they happen.
2. Not shareable, button greyed out with the reason: `chrome://`, `chrome-extension://`, the Chrome Web Store.
3. `chrome.debugger` is attached **only while a task is connected**: the relay sends `attach` when Playwright
   connects and `detach` when it disconnects, so Chrome's "is debugging this browser" banner shows only while the
   agent works.
4. The worker pings every 20 s, which keeps the MV3 service worker alive (Chrome 116+).

### Run a task

1. The picker lists shared tabs from `GET /api/ext/tabs`.
2. The session is created with the `extension` provider. The relay checks the session's user is the user who
   shared the tab, then issues the secret CDP endpoint.
3. The agent's existing browser tools (`lib/tools/browser.ts`) drive the tab through Playwright.

## CDP handling in the extension (`router.js`)

Playwright expects a whole browser; the extension presents the shared tab as the only page in it.

| Command from the server | Handling |
|---|---|
| `Browser.getVersion` | Answered locally with Chrome's real version |
| `Target.setAutoAttach`, `Target.getTargets`, `Target.setDiscoverTargets` | Answered locally: the shared tab as the only page target |
| `Target.attachToTarget` | Answered locally with that tab's session |
| `Browser.close`, `Target.closeTarget`, `Target.createTarget` | **Refused**: error "Not allowed in your Chrome" |
| Anything else (`Page.*`, `Runtime.*`, `Input.*`, `DOM.*`, …) | `chrome.debugger.sendCommand` on the shared tab; reply and events relayed back |

Pop-ups and tabs the site opens itself are not shared; the agent is told it cannot reach them.

Reference: Microsoft's Playwright MCP Chrome extension solves the same problem (Apache-2.0, compatible with this
GPL-3.0 project with attribution if code is reused).

## Stopping and failures

| Event | Result |
|---|---|
| Stop in the popup, the tab is closed, or the × on Chrome's debugging banner (`chrome.debugger.onDetach`) | Debugger detaches, the relay closes Playwright's connection; the task stops with "You took your Chrome tab back." |
| Task stopped in DeskAuto | Relay sends `detach`; banner goes, tab stays |
| Key revoked | Relay drops that socket; the next `hello` is refused |
| Browser closed, laptop asleep, network lost | Socket closes or 3 missed pings (60 s): Playwright's connection closes; the task fails with "Your Chrome went away." No replacement browser. |
| Server unreachable when connecting | The popup shows the exact address tried; for `localhost`, it explains the server must be reachable from this browser |

The user's own clicks and typing are never blocked; the agent sees the page as it is.

## Testing

Vitest, as the repo already uses:

1. `tests/ext-router.test.ts`: browser-level commands get the single-tab answers; the three refused commands are
   refused; everything else passes through unchanged.
2. `tests/ext-relay.test.ts`: relay on a random port, a fake extension in Node that forwards to a real headless
   Chromium page. Playwright through the `extension` provider opens a `data:` page, reads and clicks it; a bad key
   and another user's session are refused; when the fake extension disconnects, Playwright disconnects with "Your
   Chrome went away" and nothing is replaced; unshare and Stop send `detach`. Skips the browser part when no
   Chromium is installed.
3. `tests/ext-connect.test.ts`: the redirect check accepts a valid `chromiumapp.org` URL and rejects other domains,
   `http`, extra paths and `@` tricks.
4. Manual checklist in `extension/README.md`: load unpacked, connect to `http://localhost:3000`, share, run a task,
   stop each of the four ways.

## Out of scope (first version)

An agent-owned tab group, several tabs per task, Firefox, publishing to the Chrome Web Store.
