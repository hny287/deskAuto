# Agent skills: know-how the agent loads when it needs it

Date: 2026-12-14 · Branch: `feat/chrome-extension` (on top of the Chrome extension work)

## Intent

The agent's know-how for doing work (driving a desktop, a cloud browser, the person's own Chrome, and techniques like
searching a site, signing in with the Vault or comparing results) lives today in long, fixed instruction strings
(`lib/prompt-base.ts`). It cannot grow with a team's work and it is all-or-nothing per session type. A real failure:
in the person's own Chrome, on LinkedIn, asked to "find some FDE jobs", the agent opened Bing, because nothing told
it to work on the site in front of it.

Skills fix this the way they work in Claude: a list of skills (name + when to use it) the agent always sees, whose
full instructions it loads when one applies, and which a person can attach by name when asking. Teams write their
own (e.g. "LinkedIn job search") on a Skills page.

## Goals

- Built-in skills for computer use, browser use and Chrome use, shipped in code, sensible by default.
- Team skills stored in the database, added and edited on a Skills page, shared with the whole team.
- The agent discovers skills on its own (sees the list, loads what fits) in every session type: Docker desktop,
  E2B desktop, cloud/local browser, Your Chrome.
- A person can attach skills when asking, the same way everywhere: `/skill-name` at the start of a message (chat box,
  New task, Chrome's side panel, MCP `start_task` / `send_message`), plus a picker in New task and the side panel.
- Which skills were attached or loaded is visible in the session's steps and trace.

## Non-goals

- Dropping the base prompts. They stay, slimmed to the ground rules per session type (the user, secrets, results);
  their how-to moves into skills (see "Base prompts and built-ins").
- Replacing presets or templates. Presets stay always-on instructions + tool settings; templates stay task text with
  blanks. Skills are know-how loaded on demand.
- Skills that run code or bring their own tools. A skill is instructions and reference notes only.
- Per-person private skills (team-shared only, like presets), versioning/history, a marketplace.
- SKILL.md import/export (a later addition; the stored shape is compatible: name, description, body, files).

## Anti-goals

- A skill that silently never applies. If a person attaches one, it is in force from the first step.
- Bloat in every run: only names and descriptions are always in context; bodies load on demand.
- Breaking the prompt cache: the skills list for a run is fixed for that run (as the instructions are today).

## Constraints

- Mastra 1.86: `createSkill({ name, description, instructions, references })` from `@mastra/core/skills`; the
  `Agent` takes `skills` (array or a resolver function); the agent gets `skill`, `skill_read`, `skill_search` tools.
  Agent-level skills need no Workspace, so browser and Chrome sessions get them too.
- Skill names: 1–64 chars, lowercase letters, numbers, hyphens (Mastra's rule). Description 1–1024 chars.
- Self-hosted, Postgres via Kysely (`lib/db.ts` creates tables with `ifNotExists`, adds columns by list).
- Same auth model as presets: signed-in team members; API routes named `route.app.ts`, pages `page.app.tsx`.

## Approaches

- **A. Mastra's own skills (chosen).** Built-ins via `createSkill` in code; database skills turned into
  `createSkill` objects when each run starts (the Agent's `skills` option); Mastra's `skill` / `skill_read` /
  `skill_search` tools do discovery and loading. Attached skills are loaded into that run's instructions from the
  start. Least new code; works in every session type; skill use shows in traces. Cost: Mastra's skills API is new,
  so we follow its changes.
- B. Our own `list_skills` / `load_skill` tools over the database. Full control, but rebuilds what Mastra ships.
- C. SKILL.md folders on disk (Mastra workspace skills). Portable files, but browser and Chrome sessions have no
  filesystem, so it needs a sync layer and splits storage between disk and database.

The person picked A.

## Design

### Data

New table `skills`: `id` (text pk), `name` (unique, Mastra's name rule), `description`, `body` (Markdown
instructions), `files` (jsonb: `{ "<path>": "<markdown>" }`, the reference notes), `created_by` (user id),
`created_at`, `updated_at`. Team-shared: every signed-in member sees all skills.

Who can change what: anyone can create; the author or an owner/admin can edit or delete. A database skill may not
reuse a built-in skill's name (400 with a clear message).

### Built-in skills (in code, `lib/skills/`)

Written from what the base prompts and the Chrome work taught. Initial set; each is a `createSkill` with a precise
"when to use" description:

| Skill | When to use | What it teaches |
|---|---|---|
| `chrome-use` | Working in the person's own Chrome tab | Start with `browser_read` on the current tab; the page was chosen on purpose; do the task on that site with its own search/filters, signed in as them; leave only when it cannot; never sign out, post, apply, buy or delete without a clear ask. (Moves the how-to part of today's `chromePrompt` here; the prompt keeps the facts: which tab, signed in, one tab only.) |
| `site-search` | Finding things on a website | Use the site's own search, filters and sort before any search engine; read result lists, open items one by one, paginate deliberately. |
| `research-and-compare` | Collecting and comparing results across pages | Open each candidate, extract the same fields, track them in the notebook, present a table/cards with links; say what was not verified. |
| `sign-in` | A page needs signing in | Vault first (`type_secret` by name), click Sign in in a later step; ask for missing secrets with `secretName`; in Your Chrome ask the person to sign in themselves. |
| `fill-forms` | Filling or submitting forms | Read the form, fill field by field by ref, check each value, never submit irreversible forms without the autonomy rules allowing it. |
| `browser-use` | Any browser-only session | Tools and rhythm for the cloud/local browser: open, read, act by ref, verify after each action, screenshots when layout matters. |
| `computer-use` | A desktop session | Screen/keyboard rhythm, when to prefer browser tools over the screen, shell rules, files, LibreOffice. |

Built-ins appear on the Skills page as read-only ("Built in").

### Base prompts and built-ins (builder's call, approved with this doc)

`BASE_PROMPT`, `BROWSER_PROMPT`, `E2B_DESKTOP_PROMPT` and `chromePrompt` keep only facts and ground rules: what the
session is (desktop / cloud browser / the person's own tab, which page), how to treat the user and questions, secrets
and the Vault, results and the notebook, when to stop. Their how-to (tool rhythm, verifying, screen vs browser tools,
LibreOffice, shell, starting from the current tab) moves into `computer-use`, `browser-use`, `chrome-use` (and an
E2B-flavoured `computer-use`: no browser tools, 1280×720 XFCE). Nothing is said twice. Prompt evals are re-run and
their baselines updated in the same change.

### How a run gets its skills (`lib/agent.ts`)

- When a run starts: skills = built-ins that fit the session type (e.g. no `computer-use` in a browser session, no
  `chrome-use` outside Your Chrome) + all database skills, as `createSkill` objects, passed to the `Agent`'s
  `skills`. The list is fixed for the run.
- **Attached skills last for the whole session (the person's decision).** A message starting with one or more
  `/skill-name` tokens (e.g. `/linkedin-job-search find FDE roles`) attaches those skills to the session: their names
  are stripped from the text, and they are saved on the session and its run row (new column `skills`, jsonb array of
  names), so every later run of that session, follow-ups and resumes after a restart included, has them in force.
  Each run puts the attached skills' full instructions (and the list of their reference files) in its instructions
  under `## Skills attached to this session`. The chat shows attached skills as chips; × removes one from the session
  (`PATCH /api/sessions/[id]` with the new list). A skill deleted from the Skills page drops out of sessions at their
  next run, with a note in the log.
- **Parsing (builder's call):** only leading tokens of the form `/name` (Mastra's name rule) followed by a space or
  the end count. A token that names no skill is left in the text as written (`/tmp is full, clean it` stays a plain
  message). Names are resolved before anything starts: in the sessions API, the messages API and the MCP tools, so
  an attachment never costs a desktop or a browser before it is checked.
- **A built-in that does not fit the session is refused (builder's call):** e.g. `/computer-use` in a browser
  session → 400 `computer-use is for desktop sessions.`; `/chrome-use` outside Your Chrome likewise.
- **Session-type defaults:** the matching built-in (`chrome-use` for Your Chrome, `browser-use` for browser-only,
  `computer-use` for desktops) is always attached, so the basics are never skipped.
- Steps: an attached skill shows as a step ("Using skill linkedin-job-search"); the agent's own `skill` /
  `skill_read` calls show as tool steps like any other tool, with a short label.
- **Skill text always reaches the model in full (builder's call):** results of `skill`, `skill_read` and
  `skill_search` are exempt from desktop offloading (`offloadLarge`), from pruning in `lib/context.ts`, and from
  preset tool overrides (presets cannot switch the skill tools off).

### Where people attach skills

- Chat box and New task: typing `/` offers a list of skills (name + description) and inserts `/name `.
- New task also shows a "Skills" multi-select that inserts the same `/name` tokens.
- Chrome's side panel: the goal box accepts `/name`, with the same suggestion list (from a new MCP tool
  `list_skills`, so the panel needs no new endpoint).
- MCP: `start_task` / `send_message` accept `/name` in the text; `list_skills` lists them.

### Skills page (`app/(app)/skills/page.app.tsx`, in the app nav)

List (built-in and team), search, New skill, edit: name, "when to use it" (description), instructions (Markdown),
reference notes (zero or more named Markdown files). Shows the author and last change. Built-ins are view-only.
API: `GET/POST /api/skills`, `GET/PATCH/DELETE /api/skills/[id]` (`route.app.ts`), validated with zod; the
name/description rules match Mastra's.

### Errors and edges

- A database skill that Mastra rejects (bad name/description) cannot be saved: the API validates with the same rules.
- If skill resolution fails at run start (database down), the run starts with the built-ins only and the session's
  log says so; it does not fail the task.
- Deleting a skill does not affect runs already going (their list is fixed per run).
- Prompt-injection note on the page: a skill's text becomes agent instructions; only add skills you trust (the
  team already shares presets on the same basis).

### Testing

- Unit: `/name` parsing (several names, an unknown name left as text, names mid-text are not attachments), skill selection per
  session type, database-row → `createSkill` conversion, name/description validation, permissions (author/admin).
- Agent wiring: with a scripted model, a run lists the skills and an attached skill's body is in the instructions;
  the `skill` tool returns a skill's body.
- API: create/edit/delete, built-in name refused, non-author non-admin refused.
- Session persistence: a follow-up message and a resumed run still have the attached skill; removing it via PATCH
  takes effect at the next run.
- The Chrome case end to end: a Your Chrome run includes `chrome-use` attached; a scripted run checks the first tool
  call is `browser_read`.

## Left to the builder

- Exact wording of each built-in skill (sourced from the current prompts and these notes).
- Exact UI of the `/` suggestion list and the Skills page, following the existing Prompts page.
- How the `skill` tool's steps are labelled in the step log.
