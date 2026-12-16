# Chrome side panel as a DeskAuto chat

Date: 2026-12-14 · Branch: `feat/chrome-extension`

## Intent

The extension's side panel is hand-written HTML that shows a task as a short list of step lines. The person wants it
to work like a chat with an agent: their messages, the agent's replies, each step as a trace, the agent's thinking,
quick replies and approvals inline: the shadcn AI Elements patterns (Message, Message Scroller, Trace, Chain of
Thought / Reasoning, Tool, Confirmation, Questionnaire, Prompt Input). DeskAuto's dashboard already renders sessions
this way with the same shadcn components. They also just hit the pain of an unpacked extension that does not update
itself.

Chosen approach (B): the side panel keeps a small shell and shows a page served by the person's own DeskAuto in an
iframe. The chat UI is DeskAuto code, so it updates whenever DeskAuto is rebuilt, with no new extension version.

## Goals

- The panel's main area is a chat for the shared tab: the person's messages, the agent's replies (Markdown), every step
  as a trace (tool calls with input and result, reasoning as a collapsible "thinking" block), questions with quick
  replies, approvals with Allow / Deny, password requests that open the Vault in DeskAuto, presented results (tables,
  cards) — rendered with the same components as the session page.
- A prompt box at the bottom: starts a task in this tab when none is running, sends follow-ups to the same session
  afterwards, answers a pending question; `/` suggests skills; attached skills show as chips (removable).
- The chat shows the latest Your Chrome session of this shared tab; "New chat" starts a fresh one.
- Works with any self-hosted DeskAuto the extension is connected to; no extension update needed for UI changes.

## Non-goals

- Changing how the agent runs, the relay, or sharing. The shell keeps Connect, Let DeskAuto use this tab / Stop,
  the Allow / Deny request prompt and the version footer.
- A full session list or the dashboard's other tabs (Metrics, Notebook, Instructions, Prompt) in the panel: an
  "Open in DeskAuto" link covers those.
- Watching the page (the person is looking at the tab itself).

## Anti-goals

- Weaker auth: the iframe must not be embeddable by other sites, and the extension's API key must never reach the page.
- A second, diverging chat UI: the panel page reuses the session page's components, not copies.

## Constraints

- The iframe is cross-site to its embedder (`chrome-extension://…`), so DeskAuto's `SameSite=Lax` session cookie is
  not sent and third-party cookies cannot be relied on. The page authenticates with a bearer token in memory.
- `EventSource` cannot send an `Authorization` header: the live event stream is read with `fetch` streaming.
- App routes are `page.app.tsx` / `route.app.ts` (the GitHub Pages build skips them).

## Approaches

- A. React panel bundled into the extension: identical look, but a build step in the extension and every UI change
  needs a new extension install.
- **B. Panel page served by DeskAuto in an iframe (chosen):** reuses the dashboard components; updates with DeskAuto;
  costs a token handshake and framing rules.
- C. Plain HTML imitating the look: cheap, drifts, reuses nothing.

## Design

### Auth: a short-lived panel token

- `POST /api/ext/panel-token`, `Authorization: Bearer dka_…` (the extension's key, checked with `userForKey`) →
  `{ token, expiresAt }`. The route is public in the middleware (`PUBLIC`): it does its own key check.
- **The token is scoped (builder's call):** a signed token (`server/token.mjs`, `signToken` gains an optional max
  age) with `{ u, v, s: 'panel', k: <api key id> }`, 12 hours. It is accepted only as `Authorization: Bearer` and
  only on an allow-list: `GET /api/sessions`, `POST /api/sessions` (browser sessions on the person's own shares only),
  `/api/sessions/[id]` (GET, PATCH skills only), `/api/sessions/[id]/messages`, `/events`, `/stop`, `/screenshots/*`,
  `POST /api/approvals/*`, `GET /api/skills`, `GET /api/ext/tabs`. Everything else answers 403 for a panel token
  (keys, Vault, team, models, account). A cookie is never accepted with `s: 'panel'`.
- Ends with: its 12 hours, "Sign out everywhere" (`v`), a disabled person, and **revoking the extension's key**:
  every bearer request checks that key `k` still exists (builder's call: one indexed lookup per request).
- The extension puts it in the iframe URL's fragment: `‹address›/ext/panel?share=‹shareId›#t=‹token›`. Fragments are
  never sent to the server or written to logs. The page reads it, removes it from the address
  (`history.replaceState`), and keeps it in memory. Before it expires (and on a 401) the page asks the shell for a new
  one with `postMessage` (`{ type: 'deskauto-token' }` → the shell fetches a new token and posts it back, checking
  `event.origin` against the connected address on both sides).
- Server: `currentUser()` accepts a panel token as `Authorization: Bearer` on the allow-listed routes; the middleware
  lets bearer requests to those API paths through to the route (which verifies), and treats `/ext/panel` as a public
  page (it holds no data until the shell hands it a token). Bearer requests carry no ambient credentials, so the
  cross-site write check applies only to cookie requests.

### Framing

- `/ext/panel` may be framed only by an extension page: `Content-Security-Policy: frame-ancestors chrome-extension:`
  on that route (the rest of the app is unchanged).
- **Accepted risk (builder's call, flagged to the person):** any installed extension can frame `/ext/panel` (an
  unpacked extension's id differs per install, so it cannot be pinned) and could hand it a token for another account,
  so the person's messages would go there. Mitigation: the page's header always shows who it is signed in as and the
  DeskAuto address ("Signed in as Ana · desk.example.com"). The page accepts token messages only from `window.parent`.
- The extension needs `frame-src` for the DeskAuto origin: its panel page CSP stays the MV3 default, which allows
  framing https and http origins; the iframe is created with the connected address only.

### The panel page (`app/ext/panel/page.app.tsx`, outside the app's nav layout)

- Client components only; `lib/client.ts` `api()` gains a module-level bearer token (`setApiToken`) so every existing
  hook and component works unchanged; `useEvents` switches to a `fetch`-stream SSE reader when a token is set
  (same Last-Event-ID resume behaviour).
- Finds the Your Chrome session for `share`: the newest open session with `browserId === 'ext:<share>'` of this user
  (from `GET /api/sessions`); none → an empty chat with the prompt box.
- Screenshots in the feed are fetched with the bearer token and shown from blob URLs (an `img` loader used by
  `steps.tsx` when a token is set), so the feed is reused unchanged and no token appears in a URL.
- Renders: `StepFeed` (the session page's feed: messages, trace, reasoning, presented results, pending items),
  `PendingCard` for the waiting question/approval, `SkillChips`, `SlashSuggest`, and a prompt box. Composition follows
  the AI Elements patterns: a Message Scroller with Message turns, steps on Trace, thinking as Reasoning, approvals as
  Confirmation, quick replies as Questionnaire. Where the session page's feed already matches, reuse it; where an AI
  Elements pattern is missing from `components/ui` (e.g. Chain of Thought summary, Prompt Input), add it there via
  the shadcn registry so the session page can use it too.
- Starting: no session → `POST /api/sessions { kind: 'browser', browserId: 'ext:<share>', skills }` then
  `POST /messages`; with an open session → `POST /messages` (follow-up) or answer the pending question.
- Header: task title and status, Stop, "Open in DeskAuto", "New chat" (closes the current session's browser hold and
  starts fresh). Sized for a ~360–500 px side panel; light/dark follows the browser.

### The extension shell

- `panel.html` keeps: Connect, share / Stop, the request Allow / Deny, errors, version footer. The goal box, task list,
  polling and `/` suggestions are removed (the iframe does them).
- When connected and the current tab is shared, the shell shows the iframe (`‹address›/ext/panel?share=…#t=…`),
  reloading it when the share changes. Not shared: the shell's "Let DeskAuto use this tab" and a short explanation.
- `mcp.js` is no longer needed by the panel (kept only if something still uses it; otherwise removed).
- Version 0.3.0.

### Errors and edges

- Token expired or revoked: the page asks the shell for a new one; if that fails, it shows "Connect again in the
  extension" (the shell handles sign-in).
- The DeskAuto address is unreachable: the shell shows its existing error; the iframe is not shown.
- An older DeskAuto without `/ext/panel` (404): the shell falls back to a one-line "Update DeskAuto to use the chat".
- The tab is unshared mid-chat: the shell hides the iframe; the session's history stays in DeskAuto.

### Testing

- Server: panel-token route (valid key → token that `currentUser` accepts via bearer on allow-listed routes; 403 on
  `/api/keys`, `/api/secrets`; bad key 401; revoked key → existing tokens rejected; 12 h expiry; a panel token as a
  cookie rejected), middleware accepts bearer tokens and still rejects forged ones, `/ext/panel` sends
  `frame-ancestors chrome-extension:`, the bearer path skips the CSRF check but cookie writes keep it.
- Client: the fetch-based SSE reader parses events and resumes with Last-Event-ID (unit test on the parser).
- Visual: the panel page rendered at 400 px wide in headless Chrome with a seeded session (messages, a tool step,
  reasoning, a question) and checked by screenshot; the real extension e2e (headless Chrome 150 + relay) loads the
  iframe and sends a message.

## Left to the builder

- Exact composition and styling of the chat inside the AI Elements patterns, reusing `components/ui` and
  `components/desk/steps.tsx`.
- Whether `mcp.js` stays (only if still used).
