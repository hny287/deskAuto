# Desk auto — a computer-use agent

A web app that gives AI agents real Linux computers: full Ubuntu 24.04 desktops (GNOME) at 1920x1080. You type a task, the agent works on an Ubuntu desktop in a Docker container, and you watch every step live and can stop it, answer its questions, or take over the mouse and keyboard.

Built on Next.js and [Mastra](https://mastra.ai). Spec: [Computer-Use Agent — PoC Spec](https://claude.ai/artifact/R5tmJhvgUvhbar99X3awBJ) · visual spec: [`docs/visual-spec.html`](docs/visual-spec.html) · plan: [`docs/superpowers/plans/2026-12-01-computer-use-agent-phase1.md`](docs/superpowers/plans/2026-12-01-computer-use-agent-phase1.md).

![Workspace](docs/screens/workspace.png)

## Setup (about 5 minutes)

Needs Linux with Docker, Node 22, pnpm and Postgres 16 with the pgvector extension.

```bash
cp .env.example .env     # set APP_SECRET (16+ random characters), DATABASE_URL and your Azure OpenAI values
pnpm install
pnpm image               # builds the cua-desktop image (Ubuntu 24.04 GNOME, Chrome, LibreOffice, noVNC); first time ~4 minutes
pnpm build && pnpm start # http://127.0.0.1:3000 (PORT=3100 pnpm start for another port; pnpm dev for development)
```

The app listens on `127.0.0.1` only. To use it from another computer, tunnel one port — the live desktops come through the same port:

```bash
ssh -L 3000:127.0.0.1:3000 you@server   # then open http://localhost:3000
```

Set `APP_PASSWORD` in `.env` to require a password as well. The app refuses requests whose `Host` isn't `127.0.0.1`/`localhost` (add others with `ALLOWED_HOSTS`) and refuses cross-site writes, so other websites you visit can't drive it.

Run one copy of the app per Docker host: on shutdown and on start it removes every desktop container it labelled (`cua.session`), including ones started by another copy or by `pnpm eval`.

**Models.** Defaults are Azure OpenAI deployments: `AGENT_MODEL=azure:gpt-4.1`, `OBSERVER_MODEL=azure:gpt-4.1-mini`, `EMBED_MODEL=azure:text-embedding-3-small`, with `AZURE_OPENAI_ENDPOINT` and `AZURE_OPENAI_API_KEY`. Or add configurations on the **Model providers** page (Anthropic, OpenAI, Azure OpenAI, Gemini, Bedrock, Ollama Cloud, any OpenAI-compatible server). The agent's model must be able to see images.

## Using it

| Screen | What it's for |
|---|---|
| **Workspace** (`/`) | Start desktops (up to `MAX_SESSIONS`, default 3), give tasks, watch the live desktop and the step log, Stop, take over, answer the agent's questions, approve actions. Session instructions and a preview of exactly what the agent gets. |
| **Prompts** | Presets (instructions, model per role, integrations, tools to turn off, optional budgets) and task templates with `{{variables}}`. |
| **Model providers** | Model configurations with encrypted keys and a Test connection button. |
| **Integrations** | MCP servers (remote or local command), web search, HTTP APIs. Tools that change something ask before running unless you allow them. |
| **Memory** | Per profile: long-term memory (editable), past sessions, search, forget. |
| **Secrets and profiles** | Passwords the agent can type with `type_secret` without seeing them; profiles keep a desktop's logins and files between sessions. |

How the agent works:

- **Three tool layers on one desktop:** the shell (`run_command`, background processes) for files and scripts; browser tools that read and click page elements in the desktop's Chrome; and screen tools (screenshot, click, type, keys) for anything visual.
- **No step limit by default.** Runs go until the goal is met or you press Stop; presets can set step, time or token budgets.
- **Memory that lasts:** Mastra Observational Memory compacts the session continuously; the task notebook is never compacted; long-term memory and recall work across sessions on the same profile. Only the last 3 screenshots go to the model as images, and outputs over 4 KB are saved to files with a preview.
- **Survives restarts:** runs that were going resume on a fresh desktop with the same profile and memory.
- **Asks when it should:** `ask_user` for CAPTCHAs, 2FA codes and approval of bulk or irreversible actions; you can also take over the desktop at any time.

## Data

Everything lives in Postgres (`DATABASE_URL`, schema `PG_SCHEMA`, default `public`), accessed through Kysely; Mastra's memory uses `@mastra/pg` with pgvector in the same database.

| Table | Holds |
|---|---|
| `settings` | Model configurations, integrations, presets, templates and the secrets vault (secrets encrypted with `APP_SECRET`) |
| `runs`, `events`, `notebooks` | Each run's goal and status (for resume), every step-log event, each session's notebook |
| `mastra_*` | Mastra memory: threads, messages, observations, long-term memory, vectors |

Desktop profiles (logins, files) are Docker volumes named `cua-profile-<name>`. Keep `APP_SECRET` unchanged, or stored keys can no longer be decrypted.

## Development

```bash
pnpm test                          # unit tests
DOCKER_TESTS=1 pnpm test           # plus real-desktop tests (needs the image)
pnpm eval [--configs a,b] [--tasks id,…] [--soak]   # task eval on real models, results in eval/
```

The real-desktop tests drive a scripted model through Mastra, so they need no API keys. The eval (`eval/tasks.json`) runs five tasks — terminal, browser, web form, screen-only, and an optional 2-hour soak — against each configured model and checks each result inside the desktop.

Layout: `app/` pages and API routes · `components/` UI · `lib/` sessions, runs, agent, memory, tools, integrations, providers · `server.mjs` app server (Next.js + live-view proxy) · `docker/desktop/` the desktop image · `tests/`.

## Status (Phase 1, 1 Dec 2026)

All 14 plan tasks are built and tested (unit tests plus real-desktop tests with a scripted model). Against the spec's success criteria:

| Criterion | Status |
|---|---|
| 1. Fresh clone to a running task in under 5 minutes | Setup steps verified; the first real task needs your model key |
| 2. Three desktops at once, each with its own live view | Verified in the browser |
| 3. The same task on two providers without code changes | Not yet run: needs real API keys |
| 4. Stop within one step; nothing outlives the idle timeout | Verified by tests (Stop, idle reaper, cleanup on shutdown and after a crash) |

Still owed once keys are available: a real-model run of `pnpm eval` (which also confirms the providers' "recommended for desktops" ratings), and a real crash-and-resume during a live run.
