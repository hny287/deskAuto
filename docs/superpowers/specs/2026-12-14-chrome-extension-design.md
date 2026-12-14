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
| Who controls it? | **Both sides** (see "Control from both sides"): the dashboard can start, follow, answer and stop tasks, and *ask* the browser to share a tab; the extension's side panel can share, start, follow, answer and stop. Only the browser can say yes to sharing. |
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
│  side panel: Connect,    │   (outbound from the extension;    │  one socket per browser,     │
│   share, Run, steps, Stop│    API key in the first message)   │  which tab each user shared  │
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
   - `manifest.json`: permissions `debugger`, `identity`, `storage`, `tabs`, `sidePanel`, `notifications`;
     `optional_host_permissions: ["http://*/*", "https://*/*"]`, of which only the user's own server is requested
     at Connect (`chrome.permissions.request`), so the side panel's `fetch` to `/api/mcp` is not blocked by CORS.
     The WebSocket and `launchWebAuthFlow` need no host permission.
   - `panel.html` / `panel.js` (side panel, opened from the toolbar icon): address field, Connect; "Let DeskAuto
     use this tab", Stop; a goal box with Run; the running task's steps, questions with quick replies, and Stop;
     share requests from the dashboard with Allow / Deny.
   - `mcp.js`: `mcpCall(address, key, tool, args)`, a JSON-RPC `tools/call` to the existing `/api/mcp`.
   - `background.js`: the WebSocket to the server (open whenever signed in), `chrome.debugger` attach/detach, the
     20-second ping, share-request notifications.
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

## Control from both sides

| | DeskAuto dashboard | Chrome extension (side panel) |
|---|---|---|
| Share a tab | **Asks** the browser ("Use my Chrome") | **Yes**: "Let DeskAuto use this tab" |
| Start a task | Yes (picker) | **Yes**: goal box → Run |
| Follow it | Yes (steps, trace) | **Yes**: latest steps |
| Answer its questions | Yes | **Yes**: quick replies, approvals |
| Stop it | Yes | Yes (Stop, the banner's ×, closing the tab) |

- **From the browser**, the side panel uses the existing MCP tools (`lib/mcp/tools.ts`, served at `/api/mcp`,
  Bearer `dka_…` key): `start_task` with `runs_on: 'browser'` and `browser_id: 'ext:<shareId>'`, `get_steps`,
  `get_session` (status, `waiting_for_you`), `answer`, `stop_session`. Run shares the current tab first if it
  is not shared. While a task runs the panel polls every 2 s (`ponytail:` poll; push over the socket if it lags).
  Password requests are not answered in the panel: it links to the session in DeskAuto (the Vault form).
- **From the dashboard**, "Use my Chrome" in the picker calls `POST /api/ext/request-share`. The relay sends
  `{type:'request-share', requestId}` to each of that user's connected extensions. The extension shows a Chrome
  notification with Allow / Deny buttons (and the same prompt in the side panel if open): *"DeskAuto wants to use
  this tab: ‹title of the active tab›."* Allow shares that tab and answers `{type:'share-answer', requestId,
  allowed: true}` followed by the normal `share`; Deny, or 60 s without an answer, answers `allowed: false`. The
  endpoint returns `{ id: 'ext:<shareId>' }` or 403 `Not allowed in Chrome`; 404 `The DeskAuto extension is not
  connected` when no extension of that user is connected.
- `start_task` with an `ext:` id from another user's share fails: the relay only connects a share to its own user.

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

1. Once signed in, the worker keeps `wss://‹address›/ext/connect` open (it sends `{type:'hello', key}` first;
   after a drop it reconnects with backoff, 1 s doubling to 30 s). "Let DeskAuto use this tab" (or Allow on a
   request) sends `{type:'share', tabId, title, url}`. Title and URL changes are sent as they happen.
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
| Stop in the side panel, the tab is closed, or the × on Chrome's debugging banner (`chrome.debugger.onDetach`) | Debugger detaches, the relay closes Playwright's connection; the task stops with "You took your Chrome tab back." |
| Task stopped in DeskAuto | Relay sends `detach`; banner goes, tab stays |
| Key revoked | Relay drops that socket; the next `hello` is refused |
| Browser closed, laptop asleep, network lost | Socket closes or 3 missed pings (60 s): Playwright's connection closes; the task fails with "Your Chrome went away." No replacement browser. |
| Server unreachable when connecting | The side panel shows the exact address tried; for `localhost`, it explains the server must be reachable from this browser |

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
4. `tests/ext-mcp.test.ts`: `mcpCall` parses both a JSON and an SSE (`text/event-stream`) MCP response, and turns a
   tool error into a thrown message; `start_task` with another user's `ext:` id is refused.
5. Manual checklist in `extension/README.md`: load unpacked, connect to `http://localhost:3000`, share, run a task
   from the dashboard and from the side panel, answer a question in the panel, "Use my Chrome" with Allow and with
   Deny, stop each of the four ways.

## Out of scope (first version)

An agent-owned tab group, several tabs per task, Firefox, publishing to the Chrome Web Store.
