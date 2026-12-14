# DeskAuto for Chrome Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A DeskAuto task can run in one tab of the user's own Chrome, shared through a Manifest V3 extension that connects to any self-hosted DeskAuto server, and controlled from both the dashboard and the extension's side panel.

**Architecture:** The extension relays CDP between `chrome.debugger` (one tab) and a WebSocket relay in `server.mjs`. The relay exposes a loopback CDP endpoint that a new `CloudBrowser` provider, `extension`, connects Playwright to, so the existing browser tools drive the tab unchanged. A Connect button signs the extension in via `chrome.identity.launchWebAuthFlow` and an approval page that issues an API key.

**Tech Stack:** Node 22, Next.js 15 (custom `server.mjs`), `ws` 8.23.1, `playwright-core`, vitest, Chrome MV3 (plain JS, no build).

**Spec:** `docs/superpowers/specs/2026-12-14-chrome-extension-design.md`

## Global Constraints

- One shared tab per share; the agent reaches nothing else. `Browser.close`, `Target.closeTarget`, `Target.createTarget` are refused with the error message `Not allowed in your Chrome`.
- The key is never in a URL: first socket message is `{type:'hello', key}`. Stored in `chrome.storage.local`, never `sync`.
- Approval redirect must match `^https://[a-p]{32}\.chromiumapp\.org/$` exactly.
- `chrome.debugger` is attached only while a task's Playwright connection is open.
- Ping every 20 s; 3 missed (60 s without any message) = gone.
- Only the browser says yes to sharing: a dashboard request needs Allow in Chrome; Deny or 60 s silence = refused.
- The side panel reuses the MCP tools at `/api/mcp` (`start_task`, `get_session`, `get_steps`, `answer`, `stop_session`); no new task endpoints for the extension. Polls every 2 s while a task runs. Password requests link to the session page, never answered in the panel.
- Copy, exact: `You took your Chrome tab back.` · `Your Chrome went away.` · `Not allowed in your Chrome` · picker label `Your Chrome: ‹tab title›` · empty hint `Click the DeskAuto extension icon on a tab to share it` · approval question `Allow the DeskAuto Chrome extension to control tabs you choose to share?` · key name `Chrome extension` · `PROVIDER_NAME.extension = 'Your Chrome'` · dashboard button `Use my Chrome` · share request `DeskAuto wants to use this tab: ‹title›.` · `Not allowed in Chrome` · `The DeskAuto extension is not connected`.
- No lost-browser replacement and no `Browser.close` for the `extension` provider; no viewport override (the session's `viewport` stays `undefined`, so `activePage` never calls `setViewportSize` on the user's tab).
- No new dependency except `ws` pinned to `8.23.1` (already in `pnpm-lock.yaml` transitively).
- Commits: plain messages, no `Co-Authored-By`/`Claude-Session` lines; author stays the repo's configured noreply address. Do not push.

## Review Focus

1. **Two browsers, one user** (laptop + desktop Chrome, both shared): both appear in the picker, each task drives its own tab. Shares are keyed by a random `shareId`, never `tabId` (tab ids collide across browsers). Test in Task 2.
2. **A second task picks a tab already in use:** refused with 409 `That tab is already in use by another task.`, the first task unaffected. Test in Task 2.
3. **Key revoked while connected:** the socket closes at once, not at the next reconnect. Test in Task 2.
4. **Tab navigates to a `chrome://` page mid-task** (Chrome detaches the debugger, reason `target_closed`): the task stops with `Your Chrome went away.`, not a hang. Covered by the relay's `detached` handling, tested in Task 2; the extension maps `onDetach` reasons in Task 6.
5. **Server restarts while a tab is shared:** the extension shows "Reconnecting…" and re-shares automatically with backoff (1 s doubling to 30 s), without the user clicking again. Manual check in Task 6.

---

## File Map

| File | Responsibility |
|---|---|
| `extension/router.js` (new) | Pure CDP router: presents the shared tab as a one-page browser. No `chrome.*`. |
| `extension/mcp.js` (new) | `mcpCall`: JSON-RPC `tools/call` to `/api/mcp`, JSON or SSE reply. Pure, `fetch` injected. |
| `extension/background.js`, `panel.html`, `panel.js`, `manifest.json`, `icon.png`, `README.md` (new) | The extension shell: socket, debugger, side panel, notifications, sign-in. |
| `server/ext-relay.mjs` (new) | Extension sockets, share registry, loopback CDP endpoints. |
| `server.mjs` (modify) | Mount the relay on `/ext/` upgrades; publish it on `globalThis.__ext`. |
| `lib/sandbox/cloud-browser.ts` (modify) | Provider `extension`. |
| `lib/sessions.ts` (modify) | `browserId` `ext:<shareId>` → extension provider; stop the task when the tab goes. |
| `lib/ext-connect.ts` (new) | Redirect/state validation and key issuing for the approval. |
| `lib/api-keys.ts` (modify) | `revokeKey` tells the relay. |
| `app/api/ext/tabs/route.ts`, `app/api/ext/request-share/route.ts`, `app/api/ext/connect/route.ts`, `app/(app)/extension/connect/page.tsx` (new) | Picker list, "Use my Chrome", approval API, approval page. |
| `middleware.ts` (modify) | Keep the query string in `next` on the login redirect. |
| `components/desk/new-task.tsx` (modify) | "Your Chrome" options. |

---

### Task 1: The CDP router

**Files:**
- Create: `extension/router.js`
- Test: `tests/ext-router.test.ts`

**Interfaces:**
- Produces (ES module, plain JS with JSDoc types):
  ```js
  /** @param {{ targetId: string, title: string, url: string,
   *            sendToTab: (method: string, params: object|undefined, childSessionId: string|undefined) => Promise<object>,
   *            emit: (msg: object) => void }} o */
  export function createRouter(o) → {
    handle(msg: { id: number, method: string, params?: object, sessionId?: string }): Promise<void>, // answers via emit
    onTabEvent(method: string, params: object, childSessionId?: string): void,                    // events via emit
    update(info: { title?: string, url?: string }): void,
  }
  export const TAB_SESSION = 'deskauto-tab';  // the sessionId Playwright gets for the shared tab
  export const REFUSED = ['Browser.close', 'Target.closeTarget', 'Target.createTarget'];
  ```
- Target info shape the router reports: `{ targetId, type: 'page', title, url, attached: true, canAccessOpener: false, browserContextId: 'default' }`.

- [ ] **Step 1: Write the failing tests** (`tests/ext-router.test.ts`; collect `emit` calls in an array, `sendToTab` a `vi.fn` resolving `{ ok: 1 }`)

```ts
it('answers Browser.getVersion locally', ...)          // emits { id, result: { protocolVersion: '1.3', product: expect.stringContaining('Chrome') } }; sendToTab not called
it('auto-attach announces the shared tab as the only page', ...)
  // handle({ id: 1, method: 'Target.setAutoAttach', params: { autoAttach: true, flatten: true } })
  // emits { method: 'Target.attachedToTarget', params: { sessionId: TAB_SESSION, targetInfo: { targetId: 't1', type: 'page', ... }, waitingForDebugger: false } }
  // and { id: 1, result: {} }; sendToTab not called
it('Target.getTargets / getTargetInfo / setDiscoverTargets / Browser.setDownloadBehavior answer locally', ...)
it.each(REFUSED)('%s is refused', ...)                 // emits { id, error: { code: -32000, message: 'Not allowed in your Chrome' } }
it('tab-session commands go to the tab with no child session', ...)
  // handle({ id: 5, method: 'Page.navigate', params: { url: 'https://x' }, sessionId: TAB_SESSION })
  // sendToTab called with ('Page.navigate', { url: 'https://x' }, undefined); emits { id: 5, sessionId: TAB_SESSION, result: { ok: 1 } }
it('child-session commands keep their session', ...)  // sessionId 'child-1' → sendToTab(..., 'child-1'); reply carries sessionId 'child-1'
it('tab errors come back as CDP errors', ...)          // sendToTab rejects Error('boom') → emits { id, sessionId, error: { code: -32000, message: 'boom' } }
it('tab events carry the right session', ...)          // onTabEvent('Page.loadEventFired', {}) → { method, params, sessionId: TAB_SESSION }; with 'child-1' → sessionId 'child-1'
it('update() changes what getTargetInfo reports', ...)
```

- [ ] **Step 2: Run** `pnpm vitest run tests/ext-router.test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement `createRouter` in `extension/router.js`.** Browser-level (no `sessionId`) methods in the local table above are answered locally; anything else with no `sessionId` gets `{}` (Playwright sends a few harmless browser-level setup calls). Refusals checked before routing, at any session level.
- [ ] **Step 4: Run** the test → PASS.
- [ ] **Step 5: Commit** `feat(extension): a CDP router that shows one tab as the whole browser`

---

### Task 2: The relay

**Files:**
- Create: `server/ext-relay.mjs`
- Modify: `server.mjs` (upgrade handler), `package.json` (`"ws": "8.23.1"`), `lib/api-keys.ts` (`revokeKey`)
- Test: `tests/ext-relay.test.ts`

**Interfaces:**
- Consumes: `createRouter` (Task 1) in the test's fake extension; `userForKey(key)` from `lib/api-keys.ts` (passed in, so the `.mjs` doesn't import TS).
- Produces:
  ```js
  export function createExtRelay({ userForKey: (key) => Promise<{id, name}|null>, port: number }) → {
    upgrade(req, socket, head): boolean,   // true when the path is /ext/connect or /ext/cdp/<secret>
    tabs(userId): { shareId: string, title: string, url: string }[],
    connect(userId, shareId): string,      // ws://127.0.0.1:<port>/ext/cdp/<secret>; throws HttpError-like { status, message }
    reason(shareId): string | undefined,   // why the last connection ended
    revoked(keyHash: string): void,        // drop sockets whose key had this SHA-256
    requestShare(userId): Promise<string>, // → shareId on Allow; rejects { status: 403, message: 'Not allowed in Chrome' } on Deny/60 s, { status: 404, message: 'The DeskAuto extension is not connected' } with none connected
  }
  ```
  `server.mjs` sets `globalThis.__ext = createExtRelay({ userForKey, port })` and routes `/ext/` upgrades to it before the VNC proxy. `userForKey` is imported dynamically from the built lib the same way `server.mjs` reaches sessions; if that is not possible from `.mjs`, have Next code set `globalThis.__extUserForKey` on first load and the relay call that. `/ext/connect` skips the `crossSite` check (its Origin is `chrome-extension://…`; the key is the auth) but keeps `hostAllowed`. `/ext/cdp/` accepts only `req.socket.remoteAddress` in `127.0.0.1`, `::1`, `::ffff:127.0.0.1`.
- Wire protocol (JSON text frames):
  - ext → server: `{type:'hello', key, version}` · `{type:'share', tabId, title, url, requestId?}` · `{type:'share-answer', requestId, allowed}` · `{type:'tab', title, url}` · `{type:'unshare', reason?: 'taken-back'|'gone'}` · `{type:'detached', reason}` · `{type:'cdp', data}` · `{type:'ping'}`
  - server → ext: `{type:'ready', shareId?}` · `{type:'error', message}` (then close 4401) · `{type:'attach'}` · `{type:'detach'}` · `{type:'cdp', data}` · `{type:'pong'}` · `{type:'request-share', requestId}`
  - First message must be `hello` within 10 s or close 4401. The socket stays open while signed in, with or without a share. One share per extension socket; a new `share` replaces the old one (new `shareId`).
  - `requestShare(userId)`: sends `request-share` to every socket of that user; the first `share-answer` with `allowed: true` followed by its `share` (carrying the same `requestId`) resolves with that `shareId`; all denials, or 60 s, reject 403. Other sockets' late answers are ignored.
  - On a Playwright connection: send `attach`, forward frames both ways as `cdp`. Playwright closes → `detach`. Extension `unshare`/`detached`/socket close/60 s silence → close the Playwright socket and record `reason`: `taken-back` → `You took your Chrome tab back.`, anything else → `Your Chrome went away.`
  - `connect` errors: unknown share or other user → `{status: 404, message: 'That Chrome tab is no longer shared.'}`; already connected → `{status: 409, message: 'That tab is already in use by another task.'}`.
  - `revokeKey` in `lib/api-keys.ts`: read the row's hash before deleting, then `globalThis.__ext?.revoked(hash)`.

- [ ] **Step 1: Write the failing tests.** Start the relay on an ephemeral `http.createServer` port with a stub `userForKey` (`'dka_good'` → `{id:'u1'}`, `'dka_other'` → `{id:'u2'}`). The fake extension: Node's global `WebSocket` to `/ext/connect`, and a real headless Chromium (`chromium.launch({ args: ['--remote-debugging-port=<free port>'] })`, page target from `/json/list`, raw `WebSocket` to its `webSocketDebuggerUrl`) behind `createRouter`'s `sendToTab`/`onTabEvent`. Skip the Chromium tests with `it.skipIf(!chromiumInstalled)`, matching the existing browser tests.

```ts
it('refuses a bad key, and a socket that never says hello', ...)        // close code 4401 both times
it('lists a share only to its own user', ...)                           // tabs('u1') has it, tabs('u2') empty
it('Playwright drives the shared tab through the relay', ...)          // chromium.connectOverCDP(relay.connect('u1', shareId)); contexts()[0].pages()[0].goto('data:text/html,<button onclick="document.title=\'hit\'">b</button>'); click; title 'hit'
it('refuses another user and a second connection', ...)                 // connect('u2', id) → 404; second connect('u1', id) while open → 409
it('Browser.close from Playwright does not close the tab', ...)         // browser.close() → Chromium page still listed in /json/list
it('attach on connect, detach on disconnect', ...)                      // fake extension saw ['attach', 'detach'] in order
it('extension leaving ends the task connection with a reason', ...)
  // unshare {reason:'taken-back'} → Playwright 'disconnected' fires; reason(id) === 'You took your Chrome tab back.'
  // socket close → reason 'Your Chrome went away.'
it('detached (e.g. chrome:// navigation) ends it too', ...)             // {type:'detached', reason:'target_closed'} → reason 'Your Chrome went away.'
it('two browsers of one user get two shares', ...)                      // two sockets, same key, tabId 1 both → two distinct shareIds in tabs('u1')
it('a revoked key drops its socket at once', ...)                       // revoked(sha256('dka_good')) → socket closed with 4401
it('60 s of silence counts as gone', ...)                               // vi.useFakeTimers; advance 61_000 → reason 'Your Chrome went away.'
it('a signed-in socket with no share stays open and lists nothing', ...)
it('requestShare resolves with the share the browser allowed', ...)     // fake ext answers share-answer allowed + share {requestId} → shareId in tabs('u1')
it('requestShare: deny → 403, silence 60 s → 403, no extension → 404', ...)
```

- [ ] **Step 2: Run** `pnpm vitest run tests/ext-relay.test.ts` → FAIL.
- [ ] **Step 3: Implement `createExtRelay`**, mount it in `server.mjs`, add `ws`, hook `revokeKey`.
- [ ] **Step 4: Run** the test, then `pnpm vitest run tests/server-bind.test.ts tests/vnc-proxy.test.ts tests/api-keys.test.ts` → all PASS.
- [ ] **Step 5: Commit** `feat: a relay between the Chrome extension and the agent's browser`

---

### Task 3: The `extension` provider and sessions

**Files:**
- Modify: `lib/sandbox/cloud-browser.ts`, `lib/sessions.ts`
- Create: `app/api/ext/tabs/route.ts`, `app/api/ext/request-share/route.ts`
- Test: `tests/cloud-browser.test.ts` (add a `describe`), `tests/sessions.test.ts` (add cases), `tests/ext-mcp.test.ts` (server half)

**Interfaces:**
- Consumes: `globalThis.__ext.connect / reason / tabs` (Task 2).
- Produces:
  - `BrowserProvider` gains `'extension'`; `BrowserSpec` gains `{ provider: 'extension'; userId: string; shareId: string }`.
  - `new CloudBrowser(spec, viewport?, o?: { onGone?: (reason: string) => void })`.
  - `NewSession.browserId` of the form `ext:<shareId>` selects the extension provider; `Session.viewport` stays `undefined` for it.
  - `GET /api/ext/tabs` → `{ id: 'ext:<shareId>', title: string, url: string }[]` for the signed-in user (`requireUser`, `route` from `lib/http`); `[]` when `globalThis.__ext` is missing.
  - `POST /api/ext/request-share` → `{ id: 'ext:<shareId>' }`; relays `requestShare`'s 403/404 as `HttpError`s.

- [ ] **Step 1: Write the failing tests** (mock `globalThis.__ext` with `connect`/`reason` fakes; `connectOverCDP` is already mocked in `cloud-browser.test.ts`)

```ts
it('extension: connects to the relay endpoint for that user and share', ...)   // connect fake called ('u1', 's1'); connectOverCDP got its URL
it('extension: relay refusal surfaces its message', ...)                       // connect throws { status: 404, message: 'That Chrome tab is no longer shared.' } → get() rejects with that message
it('extension: a lost tab is not replaced and calls onGone with the reason', ...)
  // first browser isConnected → false, reason('s1') = 'You took your Chrome tab back.'
  // get() rejects with that text; connect called once; onGone called once with it
it('extension: destroy never sends Browser.close', ...)                        // newBrowserCDPSession not called; browser.close (disconnect) called
// sessions.test.ts
it('browserId ext:<id> starts a Your Chrome session with no viewport', ...)    // no browser integration configured; s.viewport undefined; s.cloud defined
it('a tab that goes away stops the task with the reason', ...)                 // trigger onGone → events include { type: 'error', message: 'Your Chrome went away.' }; session removed
// tests/ext-mcp.test.ts (server half)
it("start_task with another user's ext: id is refused", ...)                // deskTools(userB).start_task({ task: 'x', runs_on: 'browser', browser_id: 'ext:<userA share>' }) rejects 'That Chrome tab is no longer shared.'
```

- [ ] **Step 2: Run** `pnpm vitest run tests/cloud-browser.test.ts tests/sessions.test.ts` → new cases FAIL.
- [ ] **Step 3: Implement.** In `acquire()`, case `extension`: `connect: cdp(globalThis.__ext.connect(userId, shareId))`, `release` no-op (Playwright's disconnect makes the relay send `detach`). In `get()`, when `lost && provider === 'extension'`: call `onGone(reason ?? 'Your Chrome went away.')` once and throw that message instead of reacquiring. Also call `onGone` from the browser's `disconnected` event, so a tab lost while the agent is idle still stops the task. In `destroy()`, skip the `Browser.close` branch for `extension`. In `createSession`: if `i.browserId?.startsWith('ext:')`, use account `{ id: i.browserId, name: 'Your Chrome', provider: 'extension', spec: { provider: 'extension', userId: i.userId!, shareId }, viewport: undefined }` instead of `browserAccount`, and pass `onGone: (m) => { s.events.push({ type: 'error', message: m }); void killSession(s.id); }` (`killSession` aborts the run). Require `i.userId` for this path (400 `Sign in to use your Chrome.`).
- [ ] **Step 4: Run** the full `pnpm vitest run tests/cloud-browser.test.ts tests/sessions.test.ts tests/browser-session.test.ts` → PASS.
- [ ] **Step 5: Commit** `feat: run a task in your own Chrome tab`

---

### Task 4: Connect and approve

**Files:**
- Create: `lib/ext-connect.ts`, `app/api/ext/connect/route.ts`, `app/(app)/extension/connect/page.tsx`
- Modify: `middleware.ts:30` (the `next` parameter)
- Test: `tests/ext-connect.test.ts`, `tests/middleware.test.ts` (one case)

**Interfaces:**
- Consumes: `createKey(userId, name)` from `lib/api-keys.ts`.
- Produces:
  ```ts
  export const EXT_REDIRECT = /^https:\/\/[a-p]{32}\.chromiumapp\.org\/$/;
  export const EXT_STATE = /^[\w-]{16,128}$/;
  export async function approveExtension(userId: string, redirect: unknown, state: unknown): Promise<string>
    // → `${redirect}#key=${encodeURIComponent(key)}&state=${state}`; HttpError(400, 'This sign-in link is not from the DeskAuto extension.') on a bad redirect or state
  ```
  `POST /api/ext/connect` body `{ redirect, state }` → `{ location }` (signed-in user). The page reads `redirect` and `state` from the query, shows the approval question, Approve → POST → `window.location.href = location`; Cancel → `window.location.href = redirect + '#error=cancelled'` (only if `redirect` passes `EXT_REDIRECT`, else shows the error text).

- [ ] **Step 1: Write the failing tests**

```ts
it.each([
  'https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/',
])('accepts %s', ...)
it.each([
  'http://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/',
  'https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/x',
  'https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org.evil.com/',
  'https://evil.com/@abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/',
  'https://ABCDEFGHIJKLMNOPABCDEFGHIJKLMNOP.chromiumapp.org/',
  'https://abcdefghijklmnopqrstuvwxyzabcdef.chromiumapp.org/',  // q–z are not extension-id letters
])('rejects %s', ...)
it('approval issues a "Chrome extension" key and returns it in the fragment', ...) // DB-backed like api-keys.test.ts; userForKey(key from fragment) is that user; listKeys has name 'Chrome extension'
it('a bad state is refused', ...)                                                   // 'short', 'has space…' → 400
// middleware.test.ts
test('the login redirect keeps the query string', ...)  // /extension/connect?redirect=x&state=y signed out → location next=%2Fextension%2Fconnect%3Fredirect%3Dx%26state%3Dy
```

- [ ] **Step 2: Run** `pnpm vitest run tests/ext-connect.test.ts tests/middleware.test.ts` → FAIL.
- [ ] **Step 3: Implement** `lib/ext-connect.ts`, the route, the page (use the existing `components/ui` `Button`/card pieces, like `app/(app)/account`), and `login.searchParams.set('next', path + req.nextUrl.search)`.
- [ ] **Step 4: Run** the tests → PASS.
- [ ] **Step 5: Commit** `feat: approve the Chrome extension from your DeskAuto`

---

### Task 5: "Your Chrome" in the new-task picker

**Files:**
- Modify: `components/desk/new-task.tsx`

**Interfaces:**
- Consumes: `GET /api/ext/tabs` (Task 3).

- [ ] **Step 1: Implement.** Fetch `/api/ext/tabs` with the other lists (`.catch(() => [])`). When `kind === 'browser'`, show the Browser select whenever `browsers.length + tabs.length > 1` or tabs exist, with an item per tab, `Your Chrome: ${title}` (value `ext:<shareId>`). With no shared tab, show a disabled item `Your Chrome` and the description `Click the DeskAuto extension icon on a tab to share it`. `browserReady` becomes `browsers.length > 0 || tabs.length > 0`. Description for a Your Chrome pick: `Runs in your own Chrome tab, with your logins. You can stop it from the extension at any time.`
  Next to the select, a `Use my Chrome` button: `POST /api/ext/request-share` (button shows `Waiting for Chrome…` while pending); on success refetch tabs and select the returned id; on error `toast.error(message)`.
- [ ] **Step 2: Verify:** `pnpm tsc --noEmit -p tsconfig.json && pnpm lint components/desk/new-task.tsx` → no errors; `pnpm dev`, open New task → Browser, check the disabled hint shows with no extension connected, and `Use my Chrome` toasts `The DeskAuto extension is not connected`.
- [ ] **Step 3: Commit** `feat: pick your shared Chrome tab when starting a task`

---

### Task 6: The extension

**Files:**
- Create: `extension/manifest.json`, `extension/background.js`, `extension/panel.html`, `extension/panel.js`, `extension/mcp.js`, `extension/icon.png` (copy from `public/` icon at 128 px), `extension/README.md`
- Modify: `README.md` (one Features line + link to `extension/README.md`)
- Test: `tests/ext-mcp.test.ts` (client half)

**Interfaces:**
- Consumes: `createRouter`, `TAB_SESSION` (Task 1); the wire protocol (Task 2); `/extension/connect` (Task 4).
- `manifest.json`: `manifest_version: 3`, name `DeskAuto`, `permissions: ["debugger", "identity", "storage", "tabs", "sidePanel", "notifications"]`, `optional_host_permissions: ["http://*/*", "https://*/*"]`, `background: { service_worker: "background.js", type: "module" }`, `side_panel.default_path: "panel.html"`, toolbar click opens the panel (`chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })`),
- Produces: `export async function mcpCall(address: string, key: string, tool: string, args: object, fetchFn = fetch): Promise<object>` in `extension/mcp.js`: POST `${address}/api/mcp`, headers `Authorization: Bearer <key>`, `Content-Type: application/json`, `Accept: application/json, text/event-stream`, body `{ jsonrpc: '2.0', id, method: 'tools/call', params: { name: tool, arguments: args } }`. Reads JSON, or the last `data:` line of an SSE body; returns `result.structuredContent` or the parsed `result.content[0].text`; throws the text on `result.isError` or a JSON-RPC `error`. If the stateless server insists on `initialize` first, send it in the same helper and note it in a `ponytail:` comment. `minimum_chrome_version: "125"` (child `sessionId` in `chrome.debugger` debuggee targets).

- [ ] **Step 0: Test and write `mcp.js`.** Client-half tests in `tests/ext-mcp.test.ts` with a fake `fetchFn`: `parses a JSON reply`, `parses an SSE reply`, `throws a tool error's text`, `sends the key as a Bearer header`. Run → FAIL, implement, run → PASS. Then one live check: with `pnpm dev` and a real key, `mcpCall('http://localhost:3000', key, 'list_sessions', {})` returns an array.
- [ ] **Step 1: Implement `background.js`**:
  - **Connect:** handles a panel message `{type:'connect', address}`: normalise (trim, drop trailing `/`, require `http:`/`https:`); `chrome.permissions.request({ origins: [address + '/*'] })` (called from the panel's click handler, which carries the user gesture); `state` = 32 random base64url chars; `launchWebAuthFlow({ url: `${address}/extension/connect?redirect=${encodeURIComponent(chrome.identity.getRedirectURL())}&state=${state}`, interactive: true })`; parse the fragment, check `state`, store `{address, key}` in `chrome.storage.local`.
  - **Socket:** opened on sign-in and on worker start when a key is stored: `ws(s)://<address>/ext/connect` (scheme from the address), hello first.
  - **Share / Stop:** `{type:'share', tabId}` sends share.
  - **Share request from the dashboard:** `request-share` → `chrome.notifications.create` with title `DeskAuto`, message `DeskAuto wants to use this tab: ‹active tab title›.`, buttons Allow / Deny, `requireInteraction: true`, plus a message to the panel if open. Allow (notification button or panel) → `share-answer {allowed: true}` then `share {tabId, requestId}`. Deny → `allowed: false`. Not shareable active tab → answer `allowed: false` at once. Tab title/URL changes (`chrome.tabs.onUpdated` for that tab) are sent as `tab`. `{type:'stop'}` detaches and sends `unshare {reason:'taken-back'}`.
  - **`attach`:** `chrome.debugger.attach({tabId}, '1.3')`, then build the router with `sendToTab = (m, p, child) => chrome.debugger.sendCommand(child ? {tabId, sessionId: child} : {tabId}, m, p)`, `targetId` from `chrome.debugger.getTargets()`. Queue `cdp` frames that arrive before attach finishes and replay them after. On attach failure send `detached`.
  - **`detach`:** `chrome.debugger.detach`.
  - **Debugger events:** `chrome.debugger.onEvent` → `router.onTabEvent(method, params, source.sessionId)`. `chrome.debugger.onDetach`: reason `canceled_by_user` → `unshare {reason:'taken-back'}`, else `detached {reason}`. `chrome.tabs.onRemoved` for the shared tab → `unshare {reason:'taken-back'}`.
  - **Keepalive and reconnect:** `ping` every 20 s. If the socket closes while a tab is shared (not a 4401), reconnect with backoff 1 s doubling to 30 s and re-send hello and share. On 4401, forget the key and show "Signed out: connect again".
- [ ] **Step 2: Implement `panel.html`/`panel.js`** (side panel). States:
  - **not connected:** address field (placeholder `https://desk.example.com`) and Connect, with the note `Your DeskAuto must be reachable from this browser.`
  - **connected:** the server address, `Let DeskAuto use this tab` (disabled with the reason on `chrome://`, `chrome-extension://`, `https://chrome.google.com/webstore`, `https://chromewebstore.google.com`), Disconnect.
  - **sharing:** `Sharing: ‹title›` and Stop. When a task is attached, also show `DeskAuto is working in this tab`.
  - **goal box + Run** (shown when connected): shares the current tab if needed, then `mcpCall(..., 'start_task', { task, runs_on: 'browser', browser_id: 'ext:<shareId>' })` (the `ready`/share reply gives the panel its `shareId` via the background). Stores the `session_id`.
  - **running task:** every 2 s `get_session` + `get_steps`: the last steps as one-line items, status, an `Open in DeskAuto` link (`url`), Stop (`stop_session`). A pending question shows its quick replies and a text box (`answer`); an approval shows Allow / Deny (`answer {allow}`); a password request shows only `Answer in DeskAuto` linking to `url`. Polling stops when the status is done, error or stopped.
  - **share request:** the Allow / Deny prompt, mirrored from the notification.
  - **errors:** a failed connect shows `Could not reach <address>.`; for a `localhost`/`127.0.0.1` address it adds `Is DeskAuto running on this computer?`
- [ ] **Step 3: Write `extension/README.md`:** install (chrome://extensions → Developer mode → Load unpacked → `extension/`), connect, share, and this manual checklist:
  1. Connect to `http://localhost:3000` (sign in if asked) → side panel shows connected; Settings → API keys lists `Chrome extension`.
  2. Share a normal tab → New task → Browser lists `Your Chrome: ‹title›`.
  3. Run "read this page's heading" → the debugging banner appears during the task and goes when it ends.
  4. Stop four ways, one run each: side-panel Stop; banner ×; close the tab; revoke the key → task shows `You took your Chrome tab back.` / `Your Chrome went away.`, no hang.
  5. Restart the server while shared → side panel shows Reconnecting…, then the tab is listed again without clicking.
  6. Navigate the shared tab to `chrome://settings` mid-task → task stops with `Your Chrome went away.`
  7. From the side panel: type a goal, Run → the task appears in DeskAuto's session list too; its steps show in the panel.
  8. A task that asks a question → quick reply in the panel answers it; the dashboard shows it answered.
  9. Dashboard `Use my Chrome` → notification; Allow → the tab is selected in the picker. Again with Deny → `Not allowed in Chrome`. Again ignoring it 60 s → same.
- [ ] **Step 4: Verify:** `node --check extension/background.js extension/panel.js extension/router.js extension/mcp.js`; `node -e "JSON.parse(require('fs').readFileSync('extension/manifest.json'))"`; run the manual checklist in a real Chrome and note results in the PR description.
- [ ] **Step 5: Commit** `feat(extension): DeskAuto for Chrome`

---

### Task 7: Whole-branch check

- [ ] **Step 1:** `pnpm vitest run && pnpm lint && pnpm tsc --noEmit -p tsconfig.json && pnpm build` → all pass. The Docker-gated tests may skip, as usual.
- [ ] **Step 2:** Fix anything found; commit `fix: …` as needed. Do not push: ask the user first.
