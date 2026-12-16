# Chrome Panel Chat Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The extension's side panel shows a DeskAuto chat page (`/ext/panel`) in an iframe, signed in with a scoped, short-lived panel token.

**Architecture:** The shell (extension) trades its `dka_` key for a panel token at `POST /api/ext/panel-token` and puts it in the iframe URL fragment. The page keeps it in memory; `api()`, the event stream and screenshots send it as `Authorization: Bearer`. Server-side, a panel token is accepted only on an allow-list of routes and only while its key exists.

**Tech Stack:** Next.js 15 (`page.app.tsx`, `route.app.ts`), existing components (`StepFeed`, `PendingCard`, `SkillChips`, `SlashSuggest`), Chrome MV3, vitest.

**Spec:** `docs/superpowers/specs/2026-12-14-chrome-panel-chat-design.md`

## Global Constraints

- Panel token: `signToken({ u, v, s: 'panel', k: keyId }, secret, now, 12 * 3600)`; bearer only; never accepted as a cookie.
- Allow-list (method path): `GET /api/sessions`, `POST /api/sessions` (only `kind: 'browser'` with `browserId` `ext:*`), `GET|PATCH /api/sessions/[id]`, `POST /api/sessions/[id]/messages`, `GET /api/sessions/[id]/events`, `POST /api/sessions/[id]/stop`, `GET /api/sessions/[id]/screenshots/*`, `POST /api/approvals/*`, `GET /api/skills`, `GET /api/ext/tabs`. Anything else with a panel token: 403 `The Chrome panel cannot do this.`
- `/ext/panel` response header: `Content-Security-Policy: frame-ancestors chrome-extension:`.
- Middleware `PUBLIC` gains `ext/panel` and `api/ext/panel-token`.
- Header copy: `Signed in as <name> · <host>`. Expired/failed token: `Connect again in the extension.`
- No token in any URL except the iframe fragment. Commits: no Claude trailers; do not push.

## Review Focus

1. A panel token on `/api/keys`, `/api/secrets`, `/api/users` → 403. Test in Task 1.
2. A revoked extension key → its existing panel tokens 401 at once. Test in Task 1.
3. A panel token presented as the `desk_session` cookie → rejected. Test in Task 1.
4. The event stream over fetch resumes after a dropped connection without duplicating events. Test in Task 2 (parser + Last-Event-ID).
5. `POST /api/sessions` with a panel token for a desktop session → 403. Test in Task 1.

---

### Task 1: Scoped panel tokens on the server

**Files:** Modify `server/token.mjs` (optional `maxAge` 4th arg), `lib/auth.ts` (`currentUser` reads bearer panel tokens via `lib/panel-auth.ts`), `lib/api-keys.ts` (`keyIdForKey(key)`), `middleware.app.ts`; Create `lib/panel-auth.ts`, `app/api/ext/panel-token/route.app.ts`. Test: `tests/panel-auth.test.ts`, `tests/middleware.test.ts`.

**Interfaces:** `PANEL_ALLOW: [method: string, path: RegExp][]`; `panelAllowed(method: string, path: string, body?: unknown): boolean`; `mintPanelToken(user: { id; tokenVersion }, keyId: string): Promise<{ token: string; expiresAt: string }>`; `panelUser(authHeader: string | null, method: string, path: string): Promise<User | null>` (throws 403 when the token is valid but the route is not allowed).

- [ ] Failing tests: mint with a real key → bearer `GET /api/sessions` accepted (via `currentUser` with mocked `headers()`); `/api/keys`, `/api/secrets` → 403; revoke key → 401; cookie with a panel token → `currentUser` null; expiry 12 h (`expiresAt`); `POST /api/sessions` desktop → 403, browser `ext:x` → allowed; middleware lets `/ext/panel`, `/api/ext/panel-token` and bearer `/api/sessions` through without a cookie, and sets the frame-ancestors header on `/ext/panel`.
- [ ] Implement; `requireUser()` uses the request's method/path (from `headers()`: `x-invoke-path`/the middleware forwards `x-desk-path` and `x-desk-method` headers for bearer requests) for the allow-list.
- [ ] Tests pass → commit `feat: scoped panel tokens for the Chrome side panel`.

### Task 2: Client transport with a token

**Files:** Modify `lib/client.ts` (`setApiToken(token|null)`, `apiToken()`; `api()` adds the header), `components/desk/use-events.ts` (fetch-stream reader when a token is set), `components/desk/steps.tsx` (screenshot `img` via an `AuthImg` that fetches a blob when a token is set). Create `lib/sse.ts` (`parseSse(chunk: string, carry: string): { events: { id?: string; data: string }[]; carry: string }`). Test: `tests/sse.test.ts`.

- [ ] Failing tests for `parseSse` (split frames across chunks, ids, comments/heartbeats ignored) → implement → pass → commit `feat: the app's client can run on a bearer token`.

### Task 3: The panel page

**Files:** Create `app/ext/panel/page.app.tsx` (client), `components/desk/panel-chat.tsx`. Reuse `StepFeed`, `PendingCard`, `SkillChips`, `SlashSuggest`, `api`.

- Reads `share` (query) and `#t=` (fragment, then `history.replaceState`); asks `window.parent` for a token on load/expiry/401 (`postMessage({ type: 'deskauto-token-request' })`, accepts `{ type: 'deskauto-token', token }` only from `window.parent`).
- `GET /api/auth/me` is not on the allow-list: the token response includes `{ user: { name }, host }` from the shell instead (the panel-token route returns the name; the shell passes it along).
- Finds the newest open session with `browserId === 'ext:'+share`; renders header (title, status, Stop, Open in DeskAuto, New chat, `Signed in as …`), `StepFeed`, `PendingCard`, chips, prompt box with `/` suggestions; starts/sends as in the spec.
- [ ] `pnpm tsc`, eslint, build → commit `feat: the Chrome side panel chat page`.

### Task 4: Extension shell

**Files:** Modify `extension/panel.html`, `extension/panel.js`, `extension/background.js` (state includes `shareId`), `extension/README.md`. Remove the goal box, task view, skill buttons and polling; keep connect, share/stop, request, version. Add the iframe (src `address/ext/panel?share=…#t=…`), token handshake (fetch `POST /api/ext/panel-token` with the key from `chrome.storage.local`; answer `deskauto-token-request` messages whose `event.source` is the iframe's window), 404 fallback copy `Update DeskAuto to use the chat.`
- [ ] `node --check`, eslint → commit `feat(extension): the side panel is a DeskAuto chat`.

### Task 5: Verify and ship to desk

- [ ] Full suite, eslint, tsc, app build, site build; `pm2 restart desk`; smoke: `/ext/panel` 200 with the frame-ancestors header; `/api/ext/panel-token` 401 without a key; existing e2e script (headless Chrome 150 + relay) still passes. Do not push.
