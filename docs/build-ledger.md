# SDD ledger — plan: /root/cq/docs/superpowers/plans/2026-12-01-computer-use-agent-phase1.md

Spec: https://claude.ai/artifact/R5tmJhvgUvhbar99X3awBJ (Claude Docs; controller-readable only). Branch: feat/phase1. Base: c842f02.

## Pre-flight scan
| Tasks | Shared file/interface | Finding |
|---|---|---|
| T1 self | `git init`, create-next-app in `.` | repo already initialised; dir not empty (docs/, .gitignore) |
| T1 self | AppConfig types "in lib/types.ts" | lib/types.ts not in T1 file list |
| T1↔T4 | lib/types.ts | T4 adds SessionEvent to file T1 creates — consistent once T1 creates it |
| T3↔T4 | DockerDesktopSandbox ctor/info() | consistent |
| T4↔T7,T9 | Session.run, EventBuffer, statuses | T4 statuses incl. waiting_for_user, budget_exhausted; spec's step_limit superseded — consistent |
| T6↔T13 | Preset used by resolveModel (T6) but defined in T13 | forward reference |
| T6↔T7 | resolveModel('agent') | consistent |
| T7 self | lib/prompt-base.ts used but not listed | missing from file list |
| T7↔T8 | memory(), storage(), buildAgent | T8 replaces memory options — consistent |
| T7↔T10,T12 | buildAgent registration, mapChunk | T10/T12 must modify agent.ts/runs.ts though not listed |
| T9↔T11 | waitFor/answer | consistent |
| T2..T14 self | tests vs code | consistent; T5 manual-only by design |
| T14 self | 2-hour soak in eval | too long for an implementer session |

## Rulings
- Ruling: T1 skips `git init`; scaffold create-next-app in a temp dir and move files in (keep docs/, .gitignore entries merged) — repo exists — cost: none.
- Ruling: T1 creates lib/types.ts with AppConfig + placeholder element types — plan text says so — cost: none.
- Ruling: T6 defines minimal `Preset = { id: string; roles?: Partial<Record<Role,string>> }` in lib/types.ts; T13 extends it — avoids forward ref — cost: small type churn.
- Ruling: T7 creates lib/prompt-base.ts — referenced by T7 — cost: none.
- Ruling: T10/T12 may modify lib/agent.ts and lib/runs.ts to register tools/hooks — required to wire them — cost: none.
- Ruling: T14 defines the soak task but runs it only with `--soak`; implementer verifies the 4 short tasks — 2h run is a human step — cost: soak unverified until run.
- Ruling: no Azure credentials in this environment; model-dependent tests stay opt-in and skipped — cost: smoke/model tests unverified until keys provided.

## Tasks
Task 1: dispatched (base c842f02, implementer a0cbc31b18aef792f, sonnet)
Task 1: report DONE_WITH_CONCERNS (870df96) — concerns are observations; review dispatched (ae9c98cd53c0867af).
- Ruling: installed @mastra/core is 1.86 (plan verified APIs against 1.67) — Tasks 3/7/8/10 must confirm SandboxComputer, MastraSandbox, Workspace tool config, processInputStep and observationalMemory against /root/cq/node_modules types, not memlane — cost if wrong: API drift caught at implement time.
Task 1: review — spec ❌ minor, quality Needs fixes (5 Important). Entering fix round 1.
Task 1: minor (deferred): tests lack tampered-ciphertext / short APP_SECRET / failing-fn-chain cases; DATA_DIR leaks in tests/store.test.ts:24; scaffold boilerplate page/layout; --turbopack scripts; pnpm allowBuilds false for ssh2/cpu-features (watch in Docker tasks); middleware runs on Edge runtime.
Task 1: implementer DONE_WITH_CONCERNS (870df96) — concerns observational (pnpm allowBuilds, !.env.example, vitest.config.mts, APP_SECRET>=16)
Task 1: minor (deferred): password compare not timing-safe (middleware.ts:10)
Task 1: minor (deferred): atob Latin-1 decode breaks non-ASCII APP_PASSWORD
Task 1: minor (deferred): no tests for tampered sealed value / plaintext passthrough / chain recovery; store tests don't restore env
Task 1: minor (deferred): unseal returns null when APP_SECRET missing (masks misconfig)
Task 1: minor (deferred): .env.example empty assignments defeat ?? defaults; "32+ chars" vs 16 enforced
Task 1: minor (deferred): `next dev` binds all interfaces; .gitignore redundancies; scaffold boilerplate page/title left
Task 1: fix round 1/5 (4 addressed, 1 open — tmp cleanup on failed write not implemented; unused rm import; commits 870df96..b0acb24)
Task 1: fix round 2/5 (2 addressed, 0 open; commits b0acb24..07db26b)
Task 1: complete (commits c842f02..07db26b, review clean)
Task 2: dispatched (base 07db26b)
Task 1: fix round 1/5 (2 addressed, 1 open — b0acb24 had unused `rm` import + vacuous tmp-cleanup test; commits 870df96..b0acb24)
Note: peer session cq-f0 was also executing the plan (committed b0acb24, 07db26b). User chose cq-1f to continue; cq-f0 asked to stop.
Task 1: minor (deferred): unseal now returns null for unprefixed values; key() errors on bad APP_SECRET are masked as null
Task 1: fix round 2/5 (1 addressed, 0 open; commits b0acb24..07db26b)
Task 1: complete (commits c842f02..07db26b, review clean)
Task 1: minor (deferred): store test rejects.toThrow() has no message match
Mode change: user asked to switch from subagent-driven to native execution (superpowers:executing-plans) from Task 2 on; final whole-branch review still runs at the end.
Task 2: Ruling: Chrome DevTools listens on 9221 inside and socat relays 9222 — current Chrome ignores --remote-debugging-address for headful runs — cost: one extra process
Task 2: Ruling: Chrome runs --no-sandbox — --cap-drop ALL removes what its sandbox needs; the container is the sandbox — cost: weaker in-container isolation of page renderers
Task 2: Ruling: kept peer-written RED test tests/image.docker.test.ts (matches brief exactly); RED observed (build path missing) before Dockerfile existed
Task 2: complete (commits 07db26b..b026664, tests: pnpm vitest run →    Duration  3.86s (tests 95%, import 3%, transform 2%))
Task 3: Ruling: exec via docker CLI (execFile/spawn), dockerode only for container lifecycle — plain stdout/stderr without demuxing — cost: needs the docker CLI on the host
Task 3: Ruling: process ids are 8-char ids; the shell records its in-container pid in /home/user/.agent/proc/<id>.pid so kill() reaches it; kill covers the shell and its direct children only — cost: deeper process trees survive until the container goes
Task 3: Ruling: start.sh waits on Xvfb (not `wait -n`) and removes Chrome Singleton* locks — found when a reused profile killed the container — cost: if Chrome dies, browser tools need Chrome relaunched (Task 10 browser_open must start Chrome when CDP is unreachable)
Task 3: Ruling: handle does not support closeStdin (base default) — Mastra's executeCommand works without it — cost: none seen
Task 3: complete (commits 8c1a493..bfd61cf, tests: pnpm vitest run →    Duration  4.25s (tests 92%, import 7%, transform 1%))
Task 4: Ruling: lib/http.ts adds HttpError + route() wrapper (not in the file list) — routes need one error→status path — cost: none
Task 4: Ruling: next.config serverExternalPackages for dockerode/ssh2/cpu-features/playwright-core/@mastra/* — build failed bundling native deps — cost: none
Task 4: Ruling: instrumentation split into instrumentation.ts + instrumentation-node.ts — Node APIs warned in the edge build — cost: none
Task 4: Ruling: exit cleanup removes every `cua.session` container by label via sync docker CLI on process 'exit' — Next's SIGTERM handler exits before async cleanup and the exiting process isn't the route worker — cost: a second app instance on the same Docker host would lose its desktops
Task 4: Ruling: idle reaper starts from lib/sessions on first createSession, not instrumentation — the parent process never sees sessions — cost: none
Task 4: Ruling: DockerDesktopSandbox.start() waits for noVNC + CDP to answer — streamUrl failed for ~300 ms after create — cost: ~0.3 s slower create
Task 4: manual check done: POST 201 {id, streamUrl}; noVNC 200 right after create; SSE replays from Last-Event-ID; DELETE 204 then 404; SIGTERM leaves 0 containers
Task 4: complete (commits bfd61cf..b2ce93b, tests: pnpm vitest run →    Duration  688ms (import 68%, tests 15%, transform 12%, worker 5%))
Task 5: Ruling: dialog has title + profile only; preset and model pickers join in Tasks 6/13 — those APIs don't exist yet — cost: none
Task 5: Ruling: take-over reloads that one iframe (noVNC reads view_only at load) — resolves the spec's open question — cost: ~1 s reconnect when toggling
Task 5: Ruling: GET /api/sessions sends x-max-sessions header for the cap — keeps the Session[] body shape — cost: none
Task 5: Ruling: Chrome gets --test-type to hide the --no-sandbox infobar — it would clutter every agent screenshot — cost: none
Task 5: manual check via gstack headless browser: 3 sessions created through the dialog, 3 iframes/1 visible, switching keeps iframe nodes+src, take-over changes only the active iframe and drops view_only, close-desktop removes one, console has only noVNC canvas warnings, 0 containers after server stop
Task 5: complete (commits b2ce93b..c52d255, tests: pnpm vitest run →    Duration  496ms (import 71%, tests 17%, transform 7%, worker 5%))
Task 6: Ruling: added GET /api/providers (catalogue for the UI) and desktopControl on each entry — the page needs the catalogue and badges — cost: none
Task 6: Ruling: resolveModel returns LanguageModel | EmbeddingModel; testConfig falls back to a text-only call for non-vision configs — one function serves all roles — cost: callers cast by role
Task 6: Ruling: env fallback credentials read provider-standard env vars (AZURE_OPENAI_*, OPENAI_API_KEY, ANTHROPIC_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY, AWS_*, OLLAMA_API_KEY/OLLAMA_BASE_URL, COMPATIBLE_*) — cost: none
Task 6: note: the GET-route secrets test was written after the route existed (passed first run); the leak property was already pinned RED by viewConfig tests
Task 6: manual check via headless browser: Azure config saved via form, Test connection shows provider error, fake key absent from page, /api/configs and config.json
Task 6: minor (deferred): the new-session dialog does not yet offer a model picker (sessions use resolution order) — add with presets in Task 13
Task 6: complete (commits c52d255..6e73d7a, tests: pnpm vitest run →    Duration  783ms (import 65%, transform 17%, tests 14%, worker 4%))
Task 7: Ruling: smoke test uses a scripted MockLanguageModelV4 instead of Azure (tests/agent.docker.test.ts) — no model credentials here — cost: a real-model smoke run is still owed once Azure keys exist
Task 7: Ruling: startRun builds the agent before returning so config errors surface as HTTP 400 (no model) / 502, not a background error event — cost: none
Task 7: Ruling: mapChunk takes ctx {step, saveImage}; also maps tool-error → tool_result ok:false — Mastra emits tool-error separately — cost: none
Task 7: Ruling: layerOf lives in lib/layers.ts (shared by runs and StepLog) — StepLog is a client component and can't import lib/runs — cost: none
Task 7: note: run_background_command = Mastra execute_command with background:true (+ get_process_output/kill_process); no separate tool needed
Task 7: minor (deferred): screenshots kept in memory only (last 50 per session); lost on restart until Task 9 persists events
Task 7: complete (commits 6e73d7a..daf5d86, tests: pnpm vitest run →              at least ~293ms faster with isolate: false — reuses workers across files instead of one per file)
Task 8: Ruling: Observational Memory without `scope` (deprecated in 1.86, thread default) and with `retrieval` (1.86 name for recall) — follow the installed API — cost: none
Task 8: Ruling: context trimming runs in processLLMRequest on the final prompt, not processInputStep — returned messages were applied to the list but did not change the prompt (proven by the e2e test) — cost: none
Task 8: Ruling: strip providerOptions.mastra.modelOutput from every prompt part — Mastra keeps full outputs and old screenshots there; providers ignore it but it bloats each request — cost: if Mastra ever needs it after processLLMRequest, behaviour could change on upgrade (pinned by tests/memory.docker.test.ts)
Task 8: Ruling: offload files named by toolCallId (/home/user/.agent/out/<callId>.txt), not step number — stable across repeated prompt builds — cost: none
Task 8: Ruling: without an embedding model, semantic recall is off and retrieval runs without vectors (no failure) — cost: weaker cross-session search until an embedder is configured
Task 8: Ruling: Memory page search is a text match over the profile's messages (recall API), not vector search — works with no embedder — cost: no semantic matching on the page
Task 8: Ruling: added @libsql/client as a direct dep and lib/db.ts for our own tables (notebooks) in the same app.db — cost: none
Task 8: minor (deferred): Observational Memory observation/reflection events are not yet mapped to `compaction` rows in the step log
Task 8: complete (commits daf5d86..76b8865, tests: pnpm vitest run →              at least ~446ms faster with isolate: false — reuses workers across files instead of one per file)
Correction (Task 4 rulings): routes and instrumentation run in the SAME process (pid probe, Task 9). The exit hook saw 0 sessions because our SIGTERM handler's shutdownAll() removed sessions from the map before their async container removal finished, then Next exited. Label-based removeAllSync stays the right fix; reaper location in lib/sessions is fine either way. Boot-time resume can run from instrumentation.
Ruling: fonts self-hosted via @fontsource (ibm-plex-sans/mono, space-grotesk) — next/font/google downloads failed twice at build — cost: none
Task 9: Ruling: runs table adds `title` (not in the plan's column list) — needed to recreate the session on resume — cost: none
Task 9: Ruling: startRun takes {goal} so the stored goal stays the user's task, not goal+resume prompt — repeated crashes would otherwise stack the suffix — cost: none
Task 9: Ruling: user close (killSession) records the run as stopped; shutdown (shutdownAll → keepRun) leaves it running for resume — found when a test showed closed desktops would come back — cost: none
Task 9: Ruling: failed resume keeps the recreated desktop, shows an error event + status error — the user sees why — cost: a desktop stays up until reaped/closed
Task 9: Ruling: ask_user reads the call id from ctx.agent.toolCallId (Mastra 1.86) — cost: none
Task 9: manual check: seeded a running row, started prod server → desktop recreated with same id and profile volume, resume attempted (failed only for lack of a model, logged); 0 containers after stop. A real kill -9 mid-run with a model is still owed once Azure keys exist.
Task 9: Ruling: app.db in WAL mode with busy_timeout 5000 — SQLITE_BUSY seen with two connections to one file — cost: -wal/-shm files beside app.db
Task 9: complete (commits 76b8865..ecc57f0, tests: pnpm vitest run →              at least ~572ms faster with isolate: false — reuses workers across files instead of one per file)
Task 10: Ruling: browser_read returns `elements` as formatElements() text lines, not an array — one line per element is far cheaper in tokens — cost: callers parse text if they ever need structure
Task 10: Ruling: browser tools relaunch Chrome (rm Singleton locks, same flags as start.sh) when CDP is unreachable — carries out the Task 3 ruling — cost: none
Task 10: Ruling: "same Chrome as the live view" proven by the desktop's active window title, not by decoding screenshot pixels — cost: none
Task 10: complete (commits ecc57f0..2e80bdc, tests: pnpm vitest run →              at least ~795ms faster with isolate: false — reuses workers across files instead of one per file)
Task 11: Ruling: readWebpage strips tags to text instead of memlane's Markdown/PDF conversion — that needed memlane's ingestion package; the browser tools read pages properly — cost: no PDF reading via read_webpage (agent can download with run_command)
Task 11: Ruling: HTTP integration tool is gated when any non-GET method is allowed — one tool covers all methods — cost: GET calls on a read-write API also ask unless set to auto
Task 11: Ruling: MCP clients cached per integration (global), rebuilt on config change — cost: none
Task 11: Ruling: session integration choice is not stored in the runs table; a resumed run uses all enabled integrations — cost: a resumed session may see more tools than first chosen
Task 11: minor (deferred): Integrations page header wraps awkwardly at desktop width (description beside the back link)
Task 11: complete (commits 2e80bdc..e839202, tests: pnpm vitest run →              at least ~835ms faster with isolate: false — reuses workers across files instead of one per file)
Ruling (between Task 11 and 12): live view proxied through the app port via a custom server (server.mjs + server/vnc-proxy.mjs) — the user views the app remotely over one SSH tunnel and the per-desktop noVNC ports were unreachable that way; the spec's original design had this proxy — cost: `next start` replaced by `node server.mjs`; WebSocket upgrades rely on the per-desktop VNC password rather than basic auth
Proxy check: built + started server.mjs, created a desktop, noVNC page 200 via /vnc/<id>/ and noVNC status "Connected" in the workspace iframe; 0 containers after SIGTERM
Task 12: Ruling: the withheld screenshot is the first image result after type_secret (tracked by call id), not literally the next tool's — type_secret itself returns text — cost: none
Task 12: Ruling: Mastra's own message store still holds that screenshot in local app.db (it persists tool results before our hooks see them); the step log, our events table and every prompt are clean (tests/secret.docker.test.ts) — cost: the image stays in the local database until the profile is forgotten
Task 12: complete (commits 06615e8..4bd4215, tests: pnpm vitest run →              learn more: https://vitest.dev/guide/improving-performance#test-isolation)
Task 13: Ruling: step budgets are enforced in the run loop as well as via maxSteps — a stub that ignored maxSteps overran; belt and braces — cost: none
Task 13: Ruling: toolOverrides.requireApproval applies to our own and integration tools; Mastra's desktop/shell tools can only be turned off (their own requireApproval uses Mastra's suspend flow, which runs do not handle) — cost: no approval gate on clicks/commands
Task 13: Ruling: preset.resolution (screen size) not implemented — 1280x800 is fixed by design for coordinate accuracy — cost: none until someone needs another size
Task 13: Ruling: template helpers live in lib/templates.ts (pure) so the composer uses the same rules in the browser — cost: none
Task 13: Ruling: one /api/prompts route serves presets and templates — matches the plan's path — cost: none
Task 13: Ruling: MAX_STEPS env still applies when no preset budget is set — cost: none
Task 13: live check: preset + template created via API, session on that preset, instructions PATCHed, /prompt shows preset → session instructions → notebook in order; 0 containers after stop
Task 13: complete (commits 4bd4215..402bd17, tests: pnpm vitest run →              learn more: https://vitest.dev/guide/improving-performance#test-isolation)
Task 14: Ruling: provider desktopControl ratings left as the spec's starting assumption — no real-model eval could run without API keys — cost: ratings unconfirmed until `pnpm eval` runs with keys
Task 14: Ruling: eval script is scripts/eval.mts (ESM) — top-level await not allowed in the CJS package — cost: none
Task 14: Ruling: pnpm-workspace allowBuilds esbuild: true (tsx needs it) — cost: none
Task 14: Ruling: success criteria recorded honestly in README: 2 and 4 verified, 1 partly (needs a key), 3 pending keys — cost: none
Task 14: note: eval checks proven by tests/eval-checks.docker.test.ts (each fails before, passes after the outcome); it caught a broken web-form setup (%%27 quoting)
Task 14: complete (commits 402bd17..7c29711, tests: pnpm vitest run →              learn more: https://vitest.dev/guide/improving-performance#test-isolation)
Final review: opus whole-branch review, 3 Critical / 6 Important / 10 Minor; verdict "with fixes"
Final: fixed C1 IPv6-mapped SSRF bypass — tests/address-guard.test.ts "IPv6 forms…" RED→GREEN
Final: fixed C2 withheld screenshot → OM observer and resumed prompt — tests/memory.test.ts observeAttachments + tests/durable.test.ts restore RED→GREEN
Final: fixed C3 CSRF / DNS-rebinding → host RCE via MCP stdio — tests/middleware.test.ts host + CSRF RED→GREEN; live 403s on server.mjs
Final: fixed I4 closed desktop resurrected — tests/runs.test.ts RED→GREEN
Final: fixed I5 session wedged in 409 after failed saveRun — tests/runs.test.ts RED→GREEN
Final: fixed I6 secret in xdotool argv — tests/xdo.test.ts typeArgs RED→GREEN; tests/browser.docker.test.ts stdin typing
Final: fixed I7 secret values in browser_read/tool results — tests/secrets.test.ts redact RED→GREEN (prompt + step log)
Final: fixed I8 WS upgrade skipped password gate — server.mjs guard; live 403 on cross-site upgrade
Final: fixed I9 resume vs user message race — tests/durable.test.ts RED→GREEN (also createSession keeps a started run's status)
Final: re-graded Important and fixed: one live desktop per profile; shell-safe offload ids + write failures reported; listener errors isolated; resumed runs keep integrations + instructions (reviewer disagreed with the Task 11 ruling — reversed)
Final: Ruling: reversed "WebSocket upgrades rely on the VNC password" — VNC auth is effectively 32 bits; upgrades now checked like pages
Final: suite 170/170 with DOCKER_TESTS=1, build OK
Final: minor (deferred): SSRF guard checks DNS then fetches separately (DNS-rebinding window for read_webpage/http tools); pin the resolved address via an undici dispatcher
Final: minor (deferred): content-typed tool outputs without images are not offloaded (no current tool produces them)
Final: minor (deferred): http/web tools read whole response bodies before truncating when no content-length is sent
Final: minor (deferred): DockerProcessManager _tracked map grows per spawn for the session's life
Final: minor (deferred): restore writes 'idle' to the run row before startRun writes 'running' (crash in that window drops the resume)
Final: minor (deferred): final status write is fire-and-forget; a SIGTERM right after a run ends can leave the row running and re-run the goal on boot
Final: minor (deferred): middleware decodes Basic auth as Latin-1, server.mjs as UTF-8 (non-ASCII APP_PASSWORD)
Final: minor (deferred): Mastra's own message store keeps the withheld screenshot locally (never sent anywhere now)
Final: Declined-to-judge rulings: 500 ms screenshot delay is Mastra's default (DEFAULT_SCREENSHOT_DELAY_MS = 500, seen in computer-helpers.d.ts) — stands; UI pages and eval not reviewed — covered by browser checks and eval-checks tests; real-model behaviour — owed once keys exist
