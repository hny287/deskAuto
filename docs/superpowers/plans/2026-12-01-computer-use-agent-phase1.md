# Computer-Use Agent — Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A single-user Next.js app that runs several Ubuntu desktop containers at once, each driven by a Mastra agent (any of 7 provider types) that mixes shell, browser-DOM and screen tools, runs without limits, compacts its context continuously, and survives restarts.

**Architecture:** One Next.js (App Router) Node process on `127.0.0.1`. `DockerDesktopSandbox extends MastraSandbox` gives Mastra its built-in computer and shell tools over `docker exec`; our own tools add browser DOM control (CDP), notebook, `ask_user`, `type_secret` and `click_element`. Runs are detached from requests and stream `SessionEvent`s over SSE from a per-session buffer.

**Tech Stack:** Node 22, Next.js 15, React 19, Tailwind 4, `@mastra/core` 1.67, `@mastra/memory`, `@mastra/libsql`, `@mastra/mcp`, `ai` 7 + `@ai-sdk/*`, `dockerode`, `playwright-core`, `zod` 3, Vitest 3, pnpm.

**Spec:** https://claude.ai/artifact/R5tmJhvgUvhbar99X3awBJ ("Computer-Use Agent — PoC Spec"). Reference code: `/root/memlane` (`packages/ai/src/catalog.ts`, `packages/agents/src/ai-settings.ts`, `connectors.ts`, `web.ts`).

## Execution Notes (updated during the build)

- Execution: Task 1 ran subagent-driven; from Task 2 on the plan runs natively (one executor, TDD per task, one whole-branch review at the end). Progress and rulings live in the ledger at `.superpowers/sdd/2026-12-01-computer-use-agent-phase1/progress.md`.
- Task 1 done (`c842f02..07db26b`). Deviations kept: `vitest.config.mts` (avoids CJS/ESM warning); `!.env.example` in `.gitignore`; `pnpm-workspace.yaml` disables native builds for `cpu-features`, `protobufjs`, `ssh2`; `APP_SECRET` must be ≥ 16 chars; `unseal` returns `null` for unprefixed values; middleware uses a timing-safe compare and rejects malformed or colon-less Basic credentials with 401.
- Rulings from the pre-flight scan: `lib/types.ts` holds shared types (Task 1 creates it, Task 4 adds `SessionEvent`, Task 6 adds a minimal `Preset` that Task 13 extends); Task 7 creates `lib/prompt-base.ts`; Tasks 10 and 12 may edit `lib/agent.ts` and `lib/runs.ts` to register tools; the eval's 2-hour soak runs only with `--soak`.
- No model credentials are available in the build environment, so model-dependent tests stay opt-in until Azure keys are set.

## Global Constraints

- Listen on `127.0.0.1` only (`next start -H 127.0.0.1`); every route file exports `runtime = 'nodejs'`.
- Secrets sealed with AES-256-GCM, key = `sha256('cua/' + APP_SECRET)`, prefix `enc:v1:`; never returned to the browser.
- Env defaults: `DESKTOP_IMAGE=cua-desktop:latest`, `SESSION_IDLE_MINUTES=15`, `MAX_SESSIONS=3`, `MAX_STEPS` unset (= no limit), `DATA_DIR=./data`.
- Container flags: `--security-opt no-new-privileges`, `--cap-drop ALL`, `--memory 1536m`, `--cpus 2`, `--pids-limit 512`, `--shm-size 1g`, label `cua.session=<id>`, ports 6080 + 9222 published to `127.0.0.1:<random>`. Never mount the Docker socket.
- Screen 1280×800; screenshot after each action with 500 ms delay.
- Provider types exactly: `anthropic`, `openai`, `azure`, `google`, `bedrock`, `ollama` (Ollama Cloud only, `https://ollama.com/api` + API key), `compatible`. No local models: nothing in Phase 1 needs a GPU or a local inference server.
- No default run limits.
- Memory is Mastra `Memory` on LibSQL + `LibSQLVector`: thread = session id, resource = profile name (or `default`). Observational Memory (thread scope) is the compaction: observation at 30% of the model's context window, reflection at 20%, `recall: { vector: true, scope: 'resource' }`. Working memory scope `resource` = long-term memory. Our own code only prunes screenshots (last 3 as images) and offloads tool results > 4 KB to `/home/user/.agent/out/<step>.txt` with a 1 KB preview.
- Default models are Azure OpenAI deployments: `agent` = `gpt-4.1`, `observer` = `gpt-4.1-mini`, `embedder` = `text-embedding-3-small`. Env fallback: `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_API_VERSION`, `AGENT_MODEL=azure:gpt-4.1`, `OBSERVER_MODEL=azure:gpt-4.1-mini`, `EMBED_MODEL=azure:text-embedding-3-small` (all in `.env.example`).
- Mastra shell tools renamed: `mastra_workspace_execute_command` → `run_command`, plus `get_process_output`, `kill_process`.
- Single-model mode only. Decoupled mode (planner + grounder) is Phase 2 and not in this plan; do not add `click_element`, grounder roles or coordinate adapters.
- Tests: Vitest in `tests/`; Docker-dependent tests run only when `DOCKER_TESTS=1`; model-dependent tests only when a model key is set.

## Review Focus

1. Server restart mid-run: the run must resume (status `running` in DB → desktop restarted on the same profile → agent continues from notebook). Test in Task 9.
2. Two runs started on one session at once: second `POST /messages` gets `409`, never two agents on one desktop. Test in Task 7.
3. A tool result containing a 5 MB page dump must not reach the model whole (offload) and must not blow the SSE buffer. Test in Task 8.
4. App crash leaves containers running: next boot removes every `cua.session` container not in the DB as active. Test in Task 4.
5. A secret typed with `type_secret` must never appear in stored events, screenshots history, or model messages. Test in Task 12.

---

### Task 1: Foundation — scaffold, config store, password gate

**Files:**
- Create: `package.json`, `next.config.ts`, `tsconfig.json`, `vitest.config.ts`, `.env.example`, `.gitignore`, `app/layout.tsx`, `app/page.tsx`, `app/globals.css`, `lib/store.ts`, `middleware.ts`
- Test: `tests/store.test.ts`, `tests/middleware.test.ts`

**Interfaces:**
- Produces:
  - `seal(plain: string): string`, `unseal(sealed: string): string | null` (null when `APP_SECRET` changed)
  - `type AppConfig = { models: ModelConfig[]; integrations: IntegrationConfig[]; presets: Preset[]; templates: Template[]; secrets: Record<string, string>; profiles: string[] }` (element types are declared in their owning tasks; start with `unknown[]` placeholders typed in `lib/types.ts`)
  - `readConfig(): Promise<AppConfig>`, `updateConfig(fn: (c: AppConfig) => AppConfig): Promise<AppConfig>` — file `${DATA_DIR}/config.json`, written atomically (tmp + rename), serialized through one in-process promise chain
  - `middleware.ts`: when `APP_PASSWORD` set, every request without `Authorization: Basic base64(any:APP_PASSWORD)` gets `401` + `WWW-Authenticate: Basic realm="cua"`

- [ ] **Step 1:** `git init`; `pnpm create next-app@15 . --ts --app --tailwind --no-src-dir --import-alias '@/*'`; add deps `@mastra/core@^1.67 @mastra/memory @mastra/libsql @mastra/mcp ai@^7 zod@^3 dockerode playwright-core` and dev deps `vitest @types/dockerode`. Script `"start": "next start -H 127.0.0.1"`, `"test": "vitest run"`.
- [ ] **Step 2: Write failing tests**

```ts
// tests/store.test.ts
test('seal round-trips and hides plaintext', () => {
  process.env.APP_SECRET = 'x'.repeat(32);
  const s = seal('sk-123'); expect(s.startsWith('enc:v1:')).toBe(true);
  expect(s).not.toContain('sk-123'); expect(unseal(s)).toBe('sk-123');
});
test('unseal returns null when APP_SECRET changed', () => {
  process.env.APP_SECRET = 'a'.repeat(32); const s = seal('v');
  process.env.APP_SECRET = 'b'.repeat(32); expect(unseal(s)).toBeNull();
});
test('updateConfig serializes concurrent writers', async () => {
  process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'cua-'));
  await Promise.all(Array.from({ length: 20 }, (_, i) =>
    updateConfig(c => ({ ...c, profiles: [...c.profiles, `p${i}`] }))));
  expect((await readConfig()).profiles).toHaveLength(20);
});
// tests/middleware.test.ts
test('401 without basic auth when APP_PASSWORD set', ...);   // expect status 401
test('passes with correct password', ...);                    // expect NextResponse.next()
test('passes everything when APP_PASSWORD unset', ...);
```

- [ ] **Step 3:** `pnpm test` → FAIL (modules missing).
- [ ] **Step 4:** Implement `lib/store.ts` (port memlane `ai-settings.ts` seal/unseal, rename key derivation per Global Constraints) and `middleware.ts`. `.env.example` lists every variable from the spec's Environment table.
- [ ] **Step 5:** `pnpm test` → PASS; `pnpm build` → succeeds.
- [ ] **Step 6:** Commit `feat: scaffold, sealed config store, password gate`.

---

### Task 2: Desktop image `cua-desktop`

**Files:**
- Create: `docker/desktop/Dockerfile`, `docker/desktop/start.sh`, `docker/desktop/chrome-policies.json`
- Test: `tests/image.docker.test.ts`

**Interfaces:**
- Produces: image `cua-desktop:latest`; inside: user `user` (uid 1000, no sudo), `DISPLAY=:1`, env `WIDTH`/`HEIGHT` (default 1280/800) and `VNC_PASSWORD`; noVNC on 6080 (`/vnc.html`), Chrome DevTools on 9222 (bound `0.0.0.0` inside the container), `/home/user` is the profile volume mount point; `/home/user/.agent/out/` exists.
- Package list from `e2b-dev/desktop/template/template.py`, trimmed: `xvfb xfce4 xfce4-terminal xdotool scrot x11vnc novnc websockify firefox-esr xterm dbus-x11 fonts-dejavu` + `google-chrome-stable` (Google apt repo).

- [ ] **Step 1: Write failing test** (skipped unless `DOCKER_TESTS=1`): build image; run with `-e VNC_PASSWORD=t -p 127.0.0.1::6080 -p 127.0.0.1::9222`; within 20 s expect `GET /vnc.html` → 200, `GET :9222/json/version` → JSON with `Browser` containing `Chrome`, and `docker exec -u user <c> xdotool getdisplaygeometry` → `1280 800`.
- [ ] **Step 2:** `DOCKER_TESTS=1 pnpm vitest run tests/image.docker.test.ts` → FAIL.
- [ ] **Step 3:** Write Dockerfile (`FROM ubuntu:22.04`, non-root `user`, `pnpm image` script = `docker build -t cua-desktop:latest docker/desktop`). `start.sh` order: `Xvfb :1 -screen 0 ${WIDTH}x${HEIGHT}x24` → wait for `/tmp/.X11-unix/X1` → `startxfce4 &` → `x11vnc -display :1 -forever -shared -rfbport 5900 -passwd "$VNC_PASSWORD"` → `websockify --web /usr/share/novnc 6080 localhost:5900 &` → `google-chrome --remote-debugging-address=0.0.0.0 --remote-debugging-port=9222 --user-data-dir=/home/user/.chrome --no-first-run about:blank &` → `wait`.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** Commit `feat: cua-desktop image`.

---

### Task 3: `DockerDesktopSandbox`

**Files:**
- Create: `lib/sandbox/exec.ts`, `lib/sandbox/xdo.ts`, `lib/sandbox/docker.ts`
- Test: `tests/xdo.test.ts`, `tests/sandbox.docker.test.ts`

**Interfaces:**
- Consumes: image from Task 2.
- Produces:
  - `dockerExec(containerId: string, argv: string[], o?: { user?: string; timeoutMs?: number; env?: Record<string,string> }): Promise<{ exitCode: number; stdout: Buffer; stderr: string }>`
  - `xdoArgs` helpers (pure): `keyName(k: string): string` (`Enter→Return`, `Esc→Escape`, `ctrl→ctrl`, `cmd|meta→super`, `PageDown→Next`…), `pressArgs(key: string | string[]): string[]`, `scrollArgs(dir: 'up'|'down', amount: number): string[]` (`click --repeat amount 4|5`), `dragArgs(from, to): string[]`
  - `class DockerDesktopSandbox extends MastraSandbox` — `constructor(o: { sessionId: string; profile?: string; width?: number; height?: number })`; `id = 'docker-' + sessionId`, `provider = 'docker'`; `start()` creates+starts container per Global Constraints (profile → named volume `cua-profile-<name>` at `/home/user`, else anonymous); `stop()`; `destroy()` removes container; `computer: SandboxComputer` (every method → one `dockerExec(['xdotool', ...])`, `screenshot()` → `scrot -o -p /tmp/s.png && cat /tmp/s.png`); `executeCommand(command, args?, opts?)` → `bash -lc` as `user`, cwd `/home/user`, stdout/stderr each truncated to last 10 KB; `processes` via a `SandboxProcessManager` subclass backed by `docker exec -d` + log files in `/home/user/.agent/proc/<pid>.log`; `streamUrl(viewOnly = true): Promise<string>` → `http://127.0.0.1:<port>/vnc.html?autoconnect=1&resize=scale&password=<pw>` + `&view_only=1` when viewOnly; `info(): { containerId: string; novncPort: number; cdpPort: number }`.

- [ ] **Step 1: Write failing unit tests** (`tests/xdo.test.ts`):

```ts
expect(pressArgs('Enter')).toEqual(['key', '--clearmodifiers', 'Return']);
expect(pressArgs(['ctrl', 's'])).toEqual(['key', '--clearmodifiers', 'ctrl+s']);
expect(scrollArgs('down', 3)).toEqual(['click', '--repeat', '3', '5']);
expect(scrollArgs('up', 1)).toEqual(['click', '--repeat', '1', '4']);
expect(dragArgs({x:1,y:2},{x:3,y:4})).toEqual(['mousemove','1','2','mousedown','1','mousemove','3','4','mouseup','1']);
```

- [ ] **Step 2: Write failing Docker test** (`DOCKER_TESTS=1`): start sandbox; `supportsComputer(sb)` true; `(await sb.computer.screenshot()).data` starts with PNG magic `89 50 4E 47`; `await sb.computer.getScreenSize()` → `{width:1280,height:800}`; `executeCommand('echo', ['hi'])` → stdout `hi\n`, exitCode 0; `new Workspace({ sandbox: sb })` tool list contains `mastra_workspace_computer_click` and `mastra_workspace_execute_command` (**this is the runtime proof from the spec's open questions**); profile test: write `/home/user/x` in one sandbox with `profile:'t'`, destroy, new sandbox same profile reads it.
- [ ] **Step 3:** Run → FAIL.
- [ ] **Step 4:** Implement `exec.ts` (dockerode `exec` + `modem.demuxStream`, timeout kills via `AbortSignal`), `xdo.ts`, `docker.ts`.
- [ ] **Step 5:** `pnpm test && DOCKER_TESTS=1 pnpm vitest run tests/sandbox.docker.test.ts` → PASS.
- [ ] **Step 6:** Commit `feat: DockerDesktopSandbox with Mastra computer and shell`.

---

### Task 4: Sessions, event buffer, reaper, routes

**Files:**
- Create: `lib/types.ts` (add `SessionEvent`), `lib/events.ts`, `lib/sessions.ts`, `instrumentation.ts`, `app/api/sessions/route.ts`, `app/api/sessions/[id]/route.ts`, `app/api/sessions/[id]/events/route.ts`, `app/api/sessions/[id]/screenshots/[sid]/route.ts`
- Test: `tests/events.test.ts`, `tests/sessions.test.ts`

**Interfaces:**
- Consumes: `DockerDesktopSandbox` (Task 3).
- Produces:
  - `SessionEvent` exactly as the spec's schema, plus `{type:'compaction'; before:number; after:number; folded:number}`, `{type:'notebook'; markdown:string}`, `{type:'ask_user'; callId:string; question:string; choices?:string[]}`, statuses add `'waiting_for_user'|'budget_exhausted'`.
  - `class EventBuffer { push(e: DistributiveOmit<SessionEvent,'seq'|'at'>): SessionEvent; since(seq: number): SessionEvent[]; subscribe(fn: (e: SessionEvent) => void): () => void }` — keeps last 2,000 events in memory (older are in LibSQL from Task 9).
  - `type Session = { id: string; title: string; status: SessionStatus; profile?: string; presetId?: string; modelConfigId?: string; sandbox: DockerDesktopSandbox; events: EventBuffer; screenshots: Map<string, Buffer>; lastActiveAt: number; run?: { abort: AbortController; startedAt: number } }`
  - `createSession(i: { title?: string; profile?: string; presetId?: string; modelConfigId?: string }): Promise<Session>` (throws `HttpError(429)` at `MAX_SESSIONS`), `getSession(id)`, `listSessions()`, `killSession(id)`, `reapIdle(now: number): string[]` (skips sessions with `run` or status `waiting_for_user`), `cleanupOrphans(activeIds: string[]): Promise<number>`, `shutdownAll()`.
  - Session map lives on `globalThis.__cua` (survives dev hot reload).
  - SSE route: honours `Last-Event-ID`, sends `id: <seq>` per event, heartbeat comment every 15 s.

- [ ] **Step 1: Write failing tests**

```ts
test('since() replays after a seq', () => { const b = new EventBuffer();
  b.push({type:'text',delta:'a'}); b.push({type:'text',delta:'b'});
  expect(b.since(1).map(e => e.seq)).toEqual([2]); });
test('reapIdle skips running and waiting sessions', () => { /* 3 fake sessions, idle 16 min: one plain, one with run, one waiting_for_user → returns only the plain id */ });
test('createSession throws 429 above MAX_SESSIONS', async () => { /* sandbox factory stubbed via vi.mock('../lib/sandbox/docker') */ });
test('cleanupOrphans removes labelled containers not in activeIds', async () => { /* stub dockerode listContainers({filters:{label:['cua.session']}}) */ });
```

- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement; `instrumentation.ts` calls `cleanupOrphans([])` on boot (Task 9 passes resumable ids), `setInterval(reapIdle, 60_000)`, `process.on('SIGTERM', shutdownAll)`. **Step 4:** Run → PASS.
- [ ] **Step 5:** Manual: `pnpm dev`, `curl -XPOST localhost:3000/api/sessions` → `201 {id, streamUrl}`; open `streamUrl` → desktop visible.
- [ ] **Step 6:** Commit `feat: sessions, SSE event buffer, reaper, orphan cleanup`.

---

### Task 5: Session UI

**Files:**
- Create: `components/SessionSidebar.tsx`, `components/DesktopView.tsx`, `components/useSessionEvents.ts`, `components/NewSessionDialog.tsx`; Modify: `app/page.tsx`

**Interfaces:**
- Consumes: routes from Task 4.
- Produces: `useSessionEvents(sessionId: string): { events: SessionEvent[]; status: SessionStatus }` (EventSource, reconnect is native); `DesktopView({ session, takeOver })` keeps one iframe per session mounted (hidden when not selected); take-over toggles `view_only` in the iframe `src`.

- [ ] **Step 1:** Build layout from the spec's Part 2 wireframe: sidebar | desktop | step log | composer. Dialog fields: title, profile (select + "new"), preset, model configuration.
- [ ] **Step 2:** Manual check: create 3 sessions, switch between them without VNC reconnect (Network tab shows no new websocket), kill one, take-over toggle lets mouse input through. Resolve the spec's open question on `view_only`: if toggling needs a reconnect, reload the iframe on toggle.
- [ ] **Step 3:** Commit `feat: session sidebar and live desktop view`.

---

### Task 6: Provider catalogue, configurations, Providers page

**Files:**
- Create: `lib/providers/catalog.ts`, `lib/providers/configs.ts`, `app/api/configs/route.ts`, `app/api/configs/[id]/route.ts`, `app/api/configs/[id]/test/route.ts`, `app/providers/page.tsx`
- Test: `tests/catalog.test.ts`, `tests/configs.test.ts`

**Interfaces:**
- Produces:
  - `PROVIDERS: ProviderMeta[]` — memlane's `IntegrationMeta` shape trimmed to chat, for the 7 ids in Global Constraints, plus `contextWindow: Record<string, number>` per suggested model and `defaultContextWindow: number`. `ollama` (Ollama Cloud) fields: `baseURL` (default `https://ollama.com/api`), required `apiKey` (sent as `Authorization: Bearer`). Catalogue entries carry `capabilities: ('chat'|'vision'|'embed')[]`; `buildEmbeddingModel(providerId, modelId, creds)` ported from memlane for the `embedder` role.
  - `buildLanguageModel(providerId, modelId, creds): LanguageModel`, `missingFields(providerId, creds): string[]` (port from memlane).
  - `type ModelConfig = { id; name; provider; model; credentials: Record<string,string> /*sealed*/; params: { temperature?; maxOutputTokens?; timeoutMs?; maxRetries? }; priority: number; enabled: boolean; vision: boolean; contextWindow: number }`
  - `type Role = 'agent'|'observer'|'embedder'` (`embedder` resolves to an embedding model and requires the `embed` capability)
  - `resolveModel(role: Role, o: { configId?: string; preset?: Preset }): Promise<{ config: ModelConfig; model: LanguageModel }>` — order: explicit configId → preset role assignment → highest-priority enabled config (vision required for `agent`) → env (`AGENT_MODEL` / `OBSERVER_MODEL` / `EMBED_MODEL` as `provider:model` + that provider's credentials) → throw `HttpError(400, 'no model configured for <role>')`.
  - `testConfig(id): Promise<{ ok: boolean; ms: number; error?: string }>` — one call with a 64×64 PNG asking "what colour is this?" (proves vision + key).
  - GET never returns credential values, only `credentialsSet: string[]`.

- [ ] **Step 1: Failing tests:** `missingFields('anthropic', {})` → `['API key']`; `missingFields('ollama', {})` → `['API key']`; `resolveModel('embedder', …)` rejects a config whose provider lacks `embed`; resolution order (4 cases incl. env fallback and the vision gate rejecting a non-vision config for `agent`); GET response JSON contains no `enc:v1:` and no raw key.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement; Providers page: catalogue grid → config form → Test connection. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: provider catalogue and model configurations`.

---

### Task 7: Agent and runs (single-model mode)

**Files:**
- Create: `lib/agent.ts`, `lib/runs.ts`, `lib/storage.ts`, `app/api/sessions/[id]/messages/route.ts`, `app/api/sessions/[id]/stop/route.ts`, `components/StepLog.tsx`, `components/Composer.tsx`
- Test: `tests/map-chunk.test.ts`, `tests/runs.test.ts`, `tests/smoke.model.test.ts`

**Interfaces:**
- Consumes: `Session`, `EventBuffer` (Task 4), `resolveModel` (Task 6), `DockerDesktopSandbox` (Task 3).
- Produces:
  - `storage(): LibSQLStore` at `file:${DATA_DIR}/app.db`; `vector(): LibSQLVector` on the same file; `memory(): Memory` — basic message history only in this task (`lastMessages: 40`); Task 8 replaces the options with the full memory config.
  - Every `agent.stream` call passes `memory: { thread: session.id, resource: session.profile ?? 'default' }`.
  - `buildAgent(session: Session, preset?: Preset): Promise<Agent>` — `new Agent({ id: 'cua-'+session.id, instructions: assemblePrompt(...) /* stub returning BASE_PROMPT until Task 13 */, model, workspace: new Workspace({ sandbox: session.sandbox, tools: { mastra_workspace_execute_command: { name: 'run_command' }, mastra_workspace_computer_screenshot: {} /* defaults: screenshotAfterAction true, screenshotDelayMs 500 */ } }), tools: {/* later tasks add */}, memory: memory() })`.
  - `BASE_PROMPT` (in `lib/prompt-base.ts`): tool-layer rule (shell first for non-visual, browser tools for web pages, screen when the others fail or the task is visual), "take a screenshot first", "verify after acting", "keep the notebook current", "use ask_user for CAPTCHAs, 2FA codes and bulk irreversible actions not pre-approved", "reply without a tool call only when the goal is met".
  - `mapChunk(chunk: { type: string; payload?: Record<string, unknown> }): DistributiveOmit<SessionEvent,'seq'|'at'> | null` — `text-delta→text`, `tool-call→tool`, `tool-result→tool_result` (image parts → stored in `session.screenshots`, event carries `screenshotId`), `step-finish→usage`, `error→error`; unknown types → `null`.
  - `startRun(sessionId: string, text: string): Promise<void>` — throws `HttpError(409)` if `session.run` set; sets `run`, status `running`, calls `agent.stream(text, { memory: { thread: sessionId, resource: session.profile ?? 'default' }, maxSteps: Number(process.env.MAX_STEPS) || Number.MAX_SAFE_INTEGER, abortSignal })`, pipes `fullStream` through `mapChunk` into the buffer; ends with status `idle` (model replied without tool call), `stopped`, `error`, or `budget_exhausted`.
  - `stopRun(sessionId): void` — aborts; status `stopped`.

- [ ] **Step 1: Failing tests:** `mapChunk` for each chunk type (use the exact chunk shapes from memlane `apps/web/app/api/chat/route.ts:577-615`); `startRun` twice concurrently → second rejects with status 409 (agent stubbed with a never-resolving stream); `stopRun` → status `stopped` within one tick.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement; `StepLog` renders rows by event type with layer tag (`shell|browser|screen|other` derived from tool name) and screenshot thumbnails; `Composer` posts messages, Stop button. **Step 4:** Run → PASS.
- [ ] **Step 5:** Smoke (`DOCKER_TESTS=1` + the Azure env vars): task "open the terminal and run `echo ok`" → final status `idle`, at least one `tool` event.
- [ ] **Step 6:** Commit `feat: Mastra agent runs with live step log`.

---

### Task 8: Agent memory — Observational Memory, long-term memory, recall, notebook, offload

**Files:**
- Create: `lib/memory.ts`, `lib/screenshots.ts`, `lib/offload.ts`, `lib/tools/notebook.ts`, `app/api/memory/[profile]/route.ts`, `app/memory/page.tsx`, `components/NotebookPanel.tsx`; Modify: `lib/storage.ts`, `lib/agent.ts`
- Test: `tests/memory.test.ts`, `tests/screenshots.test.ts`, `tests/offload.test.ts`, `tests/memory.model.test.ts`

**Interfaces:**
- Consumes: `resolveModel('observer' | 'embedder', …)` (Task 6), `storage()`/`vector()` (Task 7).
- Produces:
  - `memoryOptions(o: { contextWindow: number; observer: LanguageModel }): MemoryConfig` (pure) → `{ lastMessages: false, observationalMemory: { scope: 'thread', model: o.observer, observation: { messageTokens: Math.round(0.3 * o.contextWindow) }, reflection: { observationTokens: Math.round(0.2 * o.contextWindow) }, recall: { vector: true, scope: 'resource' } }, workingMemory: { enabled: true, scope: 'resource', template: LONG_TERM_TEMPLATE }, semanticRecall: { topK: 5, messageRange: 2, scope: 'resource' } }`. If Mastra rejects `lastMessages: false` alongside Observational Memory, use its documented default instead and note it in `DEVIATIONS.md`.
  - `LONG_TERM_TEMPLATE` = `# About the user\n# Preferences\n# Sites and logins (names only, never secrets)\n# Reusable know-how\n`
  - `buildMemory(session, preset): Promise<Memory>` — `new Memory({ storage: storage(), vector: vector(), embedder, options: memoryOptions(...) })`; `buildAgent` uses it instead of Task 7's basic memory.
  - `ScreenshotPruner` processor (`processInputStep`): pure core `pruneScreenshots(msgs, keep = 3)` — older image parts → text `[screenshot <id>: <first caption line or 'not shown'>]`.
  - `offload(text: string, step: number): { path: string; preview: string } | null` (null when ≤ 4096 bytes); applied to every tool result via an output-processor or tool wrapper; written with `session.sandbox.executeCommand`.
  - `notebook_update({ markdown })` → stored in LibSQL table `notebooks(session_id PK, markdown, updated_at)`, emits `notebook` event; `notebook_read()`; the current notebook is injected into the system prompt each step (never compacted).
  - `GET/PUT/DELETE /api/memory/:profile` — read/edit working memory, list observations, `?q=` recall search, DELETE = forget the profile's memory (threads, observations, vectors).
  - Step log shows `{type:'compaction'}` when Observational Memory emits observation/reflection (map its stream chunks in `mapChunk`).

- [ ] **Step 1: Failing tests:**

```ts
test('memoryOptions scales thresholds to the window', () => {
  const m = memoryOptions({ contextWindow: 200_000, observer: fakeModel });
  expect(m.observationalMemory.observation.messageTokens).toBe(60_000);
  expect(m.observationalMemory.reflection.observationTokens).toBe(40_000);
  expect(m.workingMemory.scope).toBe('resource');
});
test('pruneScreenshots keeps only the last 3 images', ...);   // 5 image msgs in → 3 image parts out, 2 captions
test('offload: null for 4 KB, path + 1 KB preview for 5 MB', ...);
test('5 MB tool result never reaches model messages or SSE whole', ...);   // Review Focus 3
test('notebook survives compaction', ...);   // notebook text present in system prompt after 100 stubbed steps
// tests/memory.model.test.ts (needs the Azure env vars):
test('long-term memory crosses sessions on the same profile', ...);  // session A: "remember my ICP is fintech CFOs"; session B same profile: answer contains "fintech"
test('recall finds a past session', ...);
```

- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Install `@mastra/libsql` vector support if separate. Memory page: profile picker, working-memory editor, observations list, recall search, Forget (confirm dialog).
- [ ] **Step 4:** Run → PASS (model tests only with the key).
- [ ] **Step 5:** Commit `feat: Mastra memory — observational, long-term, recall, notebook`.

---

### Task 9: Durable runs, resume, `ask_user`, approvals

**Files:**
- Create: `lib/tools/ask-user.ts`, `lib/approvals.ts`, `app/api/approvals/[id]/route.ts`; Modify: `lib/runs.ts`, `lib/storage.ts`, `instrumentation.ts`, `components/StepLog.tsx`
- Test: `tests/durable.test.ts`, `tests/ask-user.test.ts`

**Interfaces:**
- Produces:
  - LibSQL table `runs(session_id PK, status, profile, preset_id, model_config_id, goal, steps, updated_at)` and `events(session_id, seq, json)`; written every step.
  - `resumeRuns(): Promise<string[]>` — on boot, for each `status IN ('running','waiting_for_user')`: recreate session on same profile, restart run with `goal + "\n\nResume. Read the notebook, take a screenshot, continue."`; returns ids (passed to `cleanupOrphans`).
  - `waitFor(callId: string): Promise<unknown>` / `answer(callId: string, value: unknown): void` in `approvals.ts` — shared by `ask_user` and write-tool approvals.
  - `ask_user({ question: string; choices?: string[] }) → { answer: string }` — emits `ask_user`, status `waiting_for_user`, awaits `waitFor`.
  - `POST /api/approvals/:id` body `{ allow?: boolean; answer?: string }`.

- [ ] **Step 1: Failing tests:** kill-and-resume (Review Focus 1): write a `running` row, call `resumeRuns()` with sandbox + agent stubbed → `startRun` called once with the resume prompt; `ask_user` pauses until `answer()` and returns it; reaper skips `waiting_for_user`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement; StepLog renders `ask_user` and approval cards with inputs; browser `Notification` on `ask_user`. **Step 4:** Run → PASS.
- [ ] **Step 5:** Manual: start a long task, `kill -9` the server, restart → run resumes on the same desktop profile.
- [ ] **Step 6:** Commit `feat: durable runs, resume, ask_user`.

---

### Task 10: Browser (DOM) tools over CDP

**Files:**
- Create: `lib/tools/browser.ts`
- Test: `tests/browser.docker.test.ts`, `tests/browser-snapshot.test.ts`

**Interfaces:**
- Consumes: `sandbox.info().cdpPort` (Task 3).
- Produces: five Mastra tools, each connecting with `chromium.connectOverCDP('http://127.0.0.1:<cdpPort>')` (connection cached per session):
  - `browser_open({ url, newTab? })` → `{ title, url }`
  - `browser_read({ maxChars = 8000 })` → `{ url, title, text, elements: { ref: string; role: string; name: string }[] }` — refs `e1…eN` assigned to interactive elements (links, buttons, inputs, selects) and stored as `data-cua-ref` attributes
  - `browser_click({ ref })`, `browser_fill({ ref, text, submit? })` → `{ ok, url }`
  - `browser_tabs({ switchTo? })` → `{ tabs: { index, title, url, active }[] }`
- Pure helper `formatElements(els): string` tested without Docker.

- [ ] **Step 1: Failing tests:** `formatElements` output format; Docker test: `browser_open('data:text/html,<button>Go</button><input>')`, `browser_read` returns 2 elements, `browser_fill` then `browser_read` shows the value; screenshot after `browser_open` shows the page (same Chrome as the live view).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement; register in `buildAgent`. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: browser DOM tools on the desktop's Chrome`.

---

### Task 11: Integrations — MCP, web search, HTTP, write approvals

**Files:**
- Create: `lib/integrations/mcp.ts`, `lib/integrations/web.ts`, `lib/integrations/http.ts`, `lib/integrations/write-tools.ts`, `app/api/integrations/route.ts`, `app/api/integrations/[id]/route.ts`, `app/api/integrations/[id]/test/route.ts`, `app/integrations/page.tsx`
- Test: `tests/write-tools.test.ts`, `tests/address-guard.test.ts`, `tests/integrations.test.ts`

**Interfaces:**
- Produces:
  - `type IntegrationConfig = { id; kind: 'mcp'|'search'|'http'; name; slug; enabled; config; secrets /*sealed*/; disabledTools: string[]; approval: Record<string,'ask'|'auto'> }`
  - `isWriteTool(name, annotations?)` (port memlane `connectors.ts` verbatim with its word lists), `assertPublicUrl(raw): Promise<URL>` (port memlane `web.ts`; bypass with `ALLOW_PRIVATE_NETWORK=true`)
  - `integrationTools(ids: string[]): Promise<Record<string, Tool>>` — MCP tools namespaced `mcp_<slug>_<tool>` (HTTP via `MCPClient`; stdio via `{ command, args }`), `web_search` / `read_webpage`, `http_<slug>_request`; write tools wrapped so `approval[tool] !== 'auto'` emits `approval` and awaits `waitFor` (Task 9).
  - `probe(id): Promise<{ ok; tools: { name; description; write }[]; error? }>`

- [ ] **Step 1: Failing tests:** port memlane's `isWriteTool` and private-address cases; wrapped write tool with `approval:'ask'` waits until `answer(callId, {allow:true})`, and returns `{ ok:false, error:'denied by user' }` on deny.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement; sessions choose enabled integrations at creation. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: MCP, web and HTTP integrations with approvals`.

---

### Task 12: Secrets vault, `type_secret`, profiles

**Files:**
- Create: `lib/tools/type-secret.ts`, `app/api/secrets/route.ts`, `app/api/profiles/route.ts`, `app/settings/page.tsx`
- Test: `tests/type-secret.test.ts`

**Interfaces:**
- Produces:
  - Secrets: `config.secrets[name] = seal(value)`; API lists names only; `PUT /api/secrets {name, value}`, `DELETE /api/secrets/:name`.
  - `type_secret({ name })` → `{ ok: true, typed: name }`; types via `sandbox.computer.type(unseal(...))`; marks the session so the next screenshot result is dropped from storage and history (`[screenshot withheld after type_secret]`).
  - Profiles: list/create/delete named volumes `cua-profile-<name>`; delete refuses while a session uses it.

- [ ] **Step 1: Failing test (Review Focus 5):** after `type_secret({name:'pw'})` with value `hunter2`, the stringified event buffer, stored LibSQL events, and the agent's message list contain no `hunter2`, and the next screenshot is withheld.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: secrets vault, type_secret, profiles`.

---

### Task 13: Prompting space

**Files:**
- Create: `lib/prompts.ts`, `app/api/prompts/route.ts`, `app/api/prompts/[id]/route.ts`, `app/prompts/page.tsx`, `components/PromptPreview.tsx`
- Test: `tests/prompts.test.ts`

**Interfaces:**
- Produces:
  - `type Preset = { id; name; isDefault?; instructions: string; roles: Partial<Record<Role, string /*ModelConfig id*/>>; integrations: string[]; toolOverrides: Record<string, { enabled?: boolean; requireApproval?: boolean }>; budgets?: { steps?: number; minutes?: number; tokens?: number }; resolution?: [number, number] }`
  - `type Template = { id; name; body: string }` with `{{var}}` placeholders.
  - `assemblePrompt({ preset?, sessionInstructions? }): string` = `BASE_PROMPT` → preset.instructions → session instructions (sections separated by `\n\n## `).
  - `renderTemplate(body, vars): string` — throws on missing var; `templateVars(body): string[]`.
  - Budgets enforced in `runs.ts`: on exceed → status `budget_exhausted` (only when set).
  - `GET /api/sessions/:id/prompt` → `{ system: string; tools: string[] }` for the preview drawer.

- [ ] **Step 1: Failing tests:** assembly order; `renderTemplate('Hi {{name}}', {name:'A'})` → `'Hi A'`; missing var throws `missing variable: name`; budget `{steps: 2}` ends a stubbed run with `budget_exhausted` after step 2; no budgets → run is not capped.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement; replace Task 7's prompt stub. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: prompting space with presets, templates, budgets`.

---

### Task 14: Eval and polish

**Files:**
- Create: `scripts/eval.ts`, `eval/tasks.json`, `README.md`; Modify: `lib/providers/catalog.ts` (Desktop-control ratings)

**Interfaces:**
- Produces: `pnpm eval [--configs a,b]` → `eval/results-<date>.json` with per task × config: `{ passed, steps, seconds, tokens }`. Tasks (each with a shell check run in the container): create a file via terminal; download a page title into a file via browser; fill a local HTML form; open a desktop app and save a file; a 2-hour soak task that loops (counts compactions, asserts context never exceeds the window).

- [ ] **Step 1:** Write `eval/tasks.json` with the five tasks and their `check` commands; run against the Azure default and any other configured provider.
- [ ] **Step 2:** Update catalogue `desktopControl` ratings from results; README: 5-minute setup (`cp .env.example .env`, `pnpm image`, add a key, `pnpm dev`).
- [ ] **Step 3:** Verify the spec's success criteria 1–4 by hand; record results in README.
- [ ] **Step 4:** Commit `chore: eval harness, ratings, README`.
