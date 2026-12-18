<div align="center">

<img src=".github/assets/icon.svg" alt="DeskAuto" width="96" height="96">

# DeskAuto

### Agents with their own computers

**Give the agent a computer. Get the work done.**<br>
DeskAuto gives every task its own Linux desktop or browser. The agent works until it is done; you watch it live, answer its questions with a tap, and see every step it took.

<a href="LICENSE"><img alt="License: GPL-3.0" src="https://img.shields.io/badge/license-GPL--3.0-ff8a4c"></a> <a href="#quick-start"><img alt="Self-hosted" src="https://img.shields.io/badge/self--hosted-Docker-2496ED?logo=docker&logoColor=white"></a> <a href="https://nextjs.org"><img alt="Next.js 15" src="https://img.shields.io/badge/Next.js-15-000000?logo=nextdotjs&logoColor=white"></a> <a href="https://mastra.ai"><img alt="Mastra" src="https://img.shields.io/badge/agents-Mastra-1f1f1f"></a> <a href="https://www.postgresql.org"><img alt="PostgreSQL 16" src="https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white"></a> <a href="#connect-over-mcp"><img alt="MCP server" src="https://img.shields.io/badge/MCP-server-ff8a4c"></a> <a href="#contributing"><img alt="PRs welcome" src="https://img.shields.io/badge/PRs-welcome-00a888"></a>

[Website and docs](https://hny287.github.io/deskAuto/) · [Quick start](#quick-start) · [Features](#features) · [Where tasks run](#where-tasks-run) · [MCP](#connect-over-mcp) · [Configuration](#configuration) · [Security](#privacy-and-security) · [Contributing](#contributing)

<img src=".github/assets/banner.png" alt="DeskAuto: give the agent a computer, get the work done" width="820">

</div>

## Contents

- [Why DeskAuto](#why-deskauto)
- [How it works](#how-it-works)
- [Features](#features)
- [Where tasks run](#where-tasks-run)
- [DeskAuto for Mac](#deskauto-for-mac)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Connect over MCP](#connect-over-mcp)
- [Documentation](#documentation)
- [Privacy and security](#privacy-and-security)
- [Contributing](#contributing)
- [Known limitations](#known-limitations)
- [License](#license)

## Why DeskAuto

Most "computer-use" demos hand the agent a single browser tab and hope for the best. Real work needs more: apps, files, a shell, logins that last, and a way to ask a person when it is truly stuck, without that person having to babysit it.

DeskAuto is a self-hosted web app that gives each task its own computer, runs the agent until the goal is met, keeps you in the loop only where you are needed, and records everything it did: every thought, action, screenshot and cent.

## How it works

1. **Describe the task.** In plain words, or from a template with blanks. Pick where it runs, the model, and how often it may ask you.
2. **It works on its own computer.** The agent ([Mastra](https://mastra.ai)) uses the desktop the way a person would: apps, files, Chrome and the shell, or just a browser. You watch it live and can take over.
3. **It asks when it must.** A code it received, a choice only you can make, a password. Questions come with quick replies; passwords go straight into the Vault, never the chat.
4. **It shows the result.** Tables, charts, cards or the file it made, right in the chat. The trace keeps every step, its reasoning, timing and cost.

## Features

- **Full desktops**: Ubuntu 24.04 with GNOME at 1920×1080 in a Docker container per task, with Chrome, LibreOffice, Files and a terminal. Profiles keep logins and files between tasks.
- **Browser-only runs** in the cloud (Cloudflare Browser Run, Browserbase, Browser Use) or on your own server: Playwright, or [browser-use](https://github.com/browser-use/browser-use), which the agent can hand whole web tasks to.
- **Three tool layers**: screen (screenshot, click, type, keys, scroll), browser (read, click and fill page elements by reference) and shell.
- **Human in the loop**: three autonomy levels; questions with quick replies and "Decide yourself"; approvals for tools that change things.
- **Vault**: secrets sealed with AES-256-GCM; the agent types them by name and never sees them; password fields are never typed by hand; leaked values are blanked from logs.
- **Memory**: a task notebook that is never compacted, Mastra Observational Memory for long runs, long-term memory per profile, and recall across sessions.
- **Generative UI**: the agent can present stats, tables, charts, cards, checklists and files, from a fixed, validated set of components.
- **Observability**: a trace per run (Mastra tracing) with each step's thinking, tool input and output, timings and cost; session metrics; a dashboard across sessions. Prompt caching keeps long runs cheap.
- **Integrations**: MCP servers, web search (DuckDuckGo, Tavily, Brave, Serper, Exa) and HTTP APIs; each tool set to Auto, Ask or Off.
- **Teams**: owner, admins and members, invited by link; models and integrations are shared, sessions, memory and the Vault are private.
- **An MCP server**: other platforms (Claude, Cursor, your own agent) can start and drive tasks with an API key.
- **Your own Chrome**: the [DeskAuto extension](extension/README.md) lets a task work in a tab you share, with your logins. Start, follow and answer tasks from its side panel or the dashboard; take the tab back at any time.
- **Survives restarts**: runs in progress resume with the same notebook and memory.
- **Any model that sees images**: Anthropic, OpenAI, Azure OpenAI, Google Gemini, Amazon Bedrock, Ollama Cloud, or any OpenAI-compatible server.

## Where tasks run

| | Desktop: this server (Docker) | Desktop: E2B | Browser only | Your Chrome |
|---|---|---|---|---|
| What it is | Ubuntu 24.04 GNOME, 1920×1080 | E2B's Ubuntu 22.04 XFCE, 1280×720 | Cloud: Cloudflare, Browserbase, Browser Use. Local: Playwright, Browser Use | one tab you share, in your own Chrome |
| Agent tools | screen, shell, browser | screen, shell | browser + page screenshots, keys, scroll (local Browser Use: + `browser_use`) | the same browser tools, in that tab only |
| Watching | live desktop, take over | live desktop, take over | live view (Browserbase, Browser Use) or the page, refreshed | your own tab; you can always use it too |
| When the task ends | stays open for follow-ups | stays open for follow-ups | the browser closes | the tab stays, the agent lets go |
| Needs | Docker + the desktop image | an E2B API key | the provider's key (local ones: nothing) | the [extension](extension/README.md) (Account → Chrome extension), Chrome 125+ |

## DeskAuto for Mac

A native app (Apple silicon, macOS 14 or later) that works your own Mac: hold ⌥Space and say what you need, and it
reads your apps, clicks and types, showing each step on screen; sending, deleting and paying always ask first. It calls
the AI you choose directly (or a model on your Mac), so it needs no server; linking it to your DeskAuto server adds
replay on the web and tasks from your phone. Download it from the [releases](https://github.com/hny287/deskAuto/releases)
(tags `mac-v…`), or build it from [`mac/`](mac/README.md).

## Quick start

Needs Linux with Docker, Node 22, pnpm and PostgreSQL 16 with the [pgvector](https://github.com/pgvector/pgvector) extension.

```bash
git clone https://github.com/hny287/deskAuto.git deskauto && cd deskauto
cp .env.example .env     # set APP_SECRET (32+ random characters), APP_PASSWORD and DATABASE_URL
pnpm install
pnpm image               # builds the desktop image (Ubuntu 24.04 GNOME, Chrome, LibreOffice, noVNC); about 4 minutes
pnpm build && pnpm start # http://127.0.0.1:3000 (PORT=3100 pnpm start for another port)
```

Then:

1. Open `/setup` and enter `APP_PASSWORD` as the setup code to create the owner account.
2. On **Models**, add a model that can see images and press **Test**.
3. Optional: on **Integrations**, add a browser provider or an E2B desktop.
4. Press **New task**.

To reach it from other machines, set `HOST=0.0.0.0`, add your domain or IP to `ALLOWED_HOSTS`, and put it behind a TLS proxy (DeskAuto does not terminate HTTPS itself). The live desktops come through the same port.

Development: `pnpm dev`. Tests: `pnpm test` (unit tests, need `TEST_DATABASE_URL`), `DOCKER_TESTS=1 pnpm test` (plus real-desktop tests with a scripted model; no API keys needed).

## Configuration

Everything is in `.env` (see [`.env.example`](.env.example)):

| Variable | What it does |
|---|---|
| `APP_SECRET` | Seals stored secrets (AES-256-GCM, key derived with scrypt). Keep it unchanged, or stored keys can't be decrypted. |
| `APP_PASSWORD` | The setup code for the owner account; required before listening beyond localhost. |
| `DATABASE_URL` / `TEST_DATABASE_URL` | Postgres with pgvector, for the app and for tests. |
| `HOST`, `PORT`, `ALLOWED_HOSTS`, `PUBLIC_URL` | Where it listens, which host names it answers to, and its public address for links. |
| `DESKTOP_IMAGE`, `DESKTOP_MEMORY_MB`, `DESKTOP_CPUS` | The desktop image and each desktop's limits. |
| `MAX_SESSIONS`, `MAX_BROWSER_SESSIONS` | How many desktops (default 3) and browser-only sessions (default 30) can be open at once, counted separately. |
| `SESSION_IDLE_MINUTES`, `MAX_STEPS` | When idle desktops close, an optional step budget. |
| `AGENT_MODEL`, `OBSERVER_MODEL`, `EMBED_MODEL` (+ Azure OpenAI keys) | Optional fallback models; normally you add models on the Models page. |

Provider keys (models, browsers, E2B, integrations) are added in the app, sealed in Postgres, and never sent back to the browser.

## Connect over MCP

DeskAuto is an MCP server at `/api/mcp` (Streamable HTTP; clients on the 2025 protocol are served statelessly). Create an API key under **Account → Connect over MCP**, then:

```json
{
  "mcpServers": {
    "deskauto": {
      "type": "http",
      "url": "https://your-deskauto/api/mcp",
      "headers": { "Authorization": "Bearer dka_…" }
    }
  }
}
```

Tools: `list_options`, `start_task`, `list_sessions`, `get_session`, `get_steps`, `send_message`, `answer` (questions, approvals, or a password straight into your Vault), `stop_session`, `close_session`, `reopen_session`. A key acts as its owner, on their sessions only; keys are stored as SHA-256 and can be revoked at any time.

## Documentation

The website and docs are at **[hny287.github.io/deskAuto](https://hny287.github.io/deskAuto/)**, and every install serves them too: open `/docs`, or `/` while signed out. Topics: quickstart, configuration, desktops, browser-only runs, models, integrations, asking and autonomy, the Vault, memory, observability, teams, MCP, architecture and troubleshooting.

## Privacy and security

- **Self-hosted**: sessions, steps, memory, traces and settings live in your Postgres. DeskAuto sends nothing anywhere except to the services you connect with your own keys (models, browser and desktop providers, integrations). No telemetry.
- **Secrets**: sealed with AES-256-GCM; typed by name and never shown to the model; blanked from the step log, stored events and traces; screenshots taken right after typing one are withheld from the model.
- **Screenshots** are never stored: they live in memory while a desktop is open.
- **Traces** are filtered before writing: no prompts, images, streaming chunks or Vault values.
- **Access**: accounts with roles, scrypt password hashes, HMAC-signed session cookies, a host allow-list and cross-site write protection; the live view checks ownership.
- **Agent limits**: the agent's shell refuses installs and home-made browsers (a pattern list, not a sandbox). Agents read untrusted web pages: keep tools that change things on Ask for sensitive work.
- No HTTPS of its own: run it behind a TLS proxy.

Found a vulnerability? Please report it privately: see [SECURITY.md](SECURITY.md).

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for the setup, the checks to run and where things live.

Project layout: `app/` pages and API routes (`app/(site)` is the public website and docs) · `components/` UI · `lib/` sessions, runs, agent, memory, tools, integrations, providers, sandboxes · `pages/api/mcp.ts` the MCP server · `server.mjs` the app server (Next.js + live-view proxy) · `docker/desktop/` the desktop image · `tests/`.

## Known limitations

- E2B, Browserbase and Browser Use are tested against their documented APIs with mocks, not yet against real accounts.
- E2B desktops have no browser tools (E2B's default image has no Chrome debugging port); the agent browses through the screen there.
- Browser-only sessions don't keep logins between runs; profiles are for Docker desktops.
- The website background (AeroShards) needs WebGPU; browsers without it get a simpler background.
- One DeskAuto per Docker host: on start it removes desktop containers it labelled, including ones from another copy.

## License

DeskAuto is licensed under the [GNU General Public License v3.0](LICENSE).
