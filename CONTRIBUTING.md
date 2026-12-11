# Contributing to DeskAuto

Thanks for helping. DeskAuto is a self-hosted app that gives AI agents their own computers; contributions of every size are welcome: bug reports, docs, fixes, new providers.

## Ground rules

- Be kind and specific. Describe what you saw, not what you think the code does.
- **Never paste API keys, `.env` contents, Vault values or screenshots that show secrets** in issues, pull requests or logs.
- Security problems go through [private reporting](SECURITY.md), not public issues.
- Keep changes small and focused. One pull request, one idea.

## Set up a development environment

You need Linux (or WSL2) with Docker, Node 22, pnpm and PostgreSQL 16 with [pgvector](https://github.com/pgvector/pgvector).

```bash
git clone https://github.com/hny287/deskAuto.git deskauto && cd deskauto
cp .env.example .env      # APP_SECRET, APP_PASSWORD, DATABASE_URL, TEST_DATABASE_URL
pnpm install
pnpm image                # the desktop image, about 4 minutes the first time
pnpm dev                  # http://127.0.0.1:3000; open /setup and use APP_PASSWORD as the setup code
```

Create two databases (for example `deskauto` and `deskauto_test`) with `CREATE EXTENSION vector;` in each. Tests create and drop their own schema per file.

## Before you open a pull request

```bash
npx tsc --noEmit -p .     # types
pnpm lint                 # eslint
pnpm test                 # unit tests (needs TEST_DATABASE_URL)
DOCKER_TESTS=1 pnpm test  # plus real-desktop tests with a scripted model (needs Docker and the image; no API keys)
pnpm build
```

If you changed how the agent behaves, also try a real task with a model of your own, and say which one in the pull request.

## Where things live

| Path | What |
|---|---|
| `app/(app)/` | The app's pages (Mission control, sessions, settings) |
| `app/(site)/`, `components/site/` | The public website and docs (`components/site/docs-content.tsx` holds the docs) |
| `app/api/` | API routes; `pages/api/mcp.ts` is the MCP server |
| `lib/agent.ts`, `lib/runs.ts`, `lib/sessions.ts` | Building the agent, running it, sessions and their lifecycle |
| `lib/sandbox/` | Where tasks run: Docker desktops, E2B desktops, browser providers, the Playwright server |
| `lib/tools/` | The agent's own tools (browser, ask_user, type_secret, present) |
| `lib/integrations/` | MCP servers, web search, HTTP APIs, browser and desktop integrations |
| `lib/providers/` | The model catalogue and configurations |
| `lib/db.ts` | The schema (Kysely) and its additive migrations |
| `server.mjs`, `server/` | The app server (Next.js + the live-view proxy), host and cross-site checks |
| `docker/desktop/` | The Ubuntu GNOME desktop image |
| `tests/` | Vitest; `*.docker.test.ts` need Docker |

### Route files: `.app.tsx` and the website

The app's pages, layouts and API routes are named `page.app.tsx`, `layout.app.tsx` and `route.app.ts` (also `middleware.app.ts`, `instrumentation.app.ts`). That lets `SITE_ONLY=1` build the public website and docs on their own for [GitHub Pages](https://hny287.github.io/deskAuto/) (`.github/workflows/pages.yml`). **A new app route must use the `.app` name**; website pages under `app/(site)/` use plain `page.tsx`. The website must not call the app's API.

### Adding a browser or desktop provider

Browser providers live in `lib/sandbox/cloud-browser.ts` (one `case` in `acquire()`: create the browser, connect Playwright, end it), with their fields in `lib/integrations/index.ts` and `app/(app)/integrations/page.tsx`. Desktop providers implement Mastra's `SandboxComputer` like `lib/sandbox/e2b.ts`. Add tests with the provider's API mocked, and the docs page in `components/site/docs-content.tsx`.

### Changing the database

Migrations are additive and run on start (`lib/db.ts`): add tables with `createTable(...).ifNotExists()` and columns to the `ADD COLUMN IF NOT EXISTS` list. Never drop or rename in place.

## Pull requests

- Describe what changed and why, and how you tested it.
- Update the docs (`components/site/docs-content.tsx`) and the README when behaviour or configuration changes.
- Nothing new may be sent off the user's server except to services they connect with their own keys.
- By contributing you agree that your contribution is licensed under the project's [GPL-3.0](LICENSE).

## Reporting security issues

See [SECURITY.md](SECURITY.md).
