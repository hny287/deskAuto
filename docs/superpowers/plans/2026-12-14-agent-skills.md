# Agent Skills Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Built-in and team skills (Mastra `createSkill`) that the agent discovers on its own and that a person attaches to a session with `/skill-name`.

**Architecture:** `lib/skills/` holds the skill model (validation, `/name` parsing, built-ins, database CRUD, selection per session type, conversion to Mastra). `buildAgent` passes the run's skills to the Mastra `Agent` (which adds `skill`, `skill_search`, `skill_read` and the skills list) and puts the session's attached skills in full into the run's instructions. Attached names live on the session (`sessions.skills`), set when a message starts with `/name` tokens.

**Tech Stack:** Next.js 15 (`route.app.ts`, `page.app.tsx`), Kysely/Postgres, Mastra 1.86 (`@mastra/core/skills`), zod, vitest.

**Spec:** `docs/superpowers/specs/2026-12-14-agent-skills-design.md`

## Global Constraints

- Skill name: 1–64 chars, `^[a-z0-9]+(-[a-z0-9]+)*$`; description 1–1024 chars; body non-empty, ≤ 50 000 chars; reference file names `^[\w.-]{1,80}\.md$`, ≤ 20 files, each ≤ 50 000 chars.
- Built-in names are reserved: a database skill may not use one (400 `"<name>" is a built-in skill.`).
- Team-shared: everyone signed in sees all skills; create = anyone; edit/delete = author or owner/admin (403 `Only its author or an admin can change this skill.`).
- Attaching: only leading `/name` tokens followed by whitespace or end count; a token naming no skill stays in the text. Attached skills persist on the session (whole session), removable.
- Built-in that does not fit the session: 400 `<name> is for <desktop sessions|browser sessions|your own Chrome>.`
- Session-type default attached: `computer-use` (Docker desktop), `computer-use-e2b` (E2B), `browser-use` (browser-only), `chrome-use` (Your Chrome). Not removable.
- Results of `skill`, `skill_read`, `skill_search` are never offloaded/pruned; preset tool overrides do not apply to them (they are agent-level Mastra tools, outside `tools`).
- Copy: step label `Using skill <name>`; unknown resolution needs no copy (text passes through).
- Commits: plain messages, no Claude trailers; do not push.

## Review Focus

1. **Follow-up and resume keep attached skills:** a second message and a resumed run (server restart) still have the skill in their instructions. Test in Task 3.
2. **`/tmp is full, clean it`** stays a plain message (no error, no attachment). Test in Task 1.
3. **A skill edited or deleted while a session uses it:** the next run uses the new text, or drops it with a log line `Skill "<name>" no longer exists.`; nothing crashes. Test in Task 3.
4. **Two built-ins and a team skill attached at once, in any order, with repeats** (`/sign-in /linkedin /sign-in go`) attach each once. Test in Task 1.
5. **A long skill body on a desktop** reaches the model in full, not as a file path. Test in Task 3.

---

## File Map

| File | Responsibility |
|---|---|
| `lib/skills/rules.ts` (new, browser-safe) | `SKILL_NAME`, `parseAttached()`, limits |
| `lib/skills/builtins.ts` (new) | Built-in skills as data, with the session kinds each fits |
| `lib/skills/index.ts` (new) | Types, validation, DB CRUD, `skillsForRun()`, `toMastra()`, `attachedInstructions()`, `checkAttach()` |
| `lib/db.ts` | `skills` table; `sessions.skills` column |
| `lib/persist.ts`, `lib/sessions.ts`, `lib/resume.ts` | `skills` on the run row / session / resume |
| `lib/prompt-base.ts` | Base prompts slimmed to ground rules |
| `lib/agent.ts`, `lib/context.ts`, `lib/steps.ts` | Agent wiring, offload exemption, step labels |
| `lib/runs.ts` | `/name` handling in `startRun` |
| `app/api/skills/route.app.ts`, `app/api/skills/[id]/route.app.ts` | Skills API |
| `app/api/sessions/route.app.ts`, `app/api/sessions/[id]/route.app.ts`, `.../messages/route.app.ts` | `skills` on create, PATCH, messages |
| `lib/mcp/tools.ts` | `/name` in `start_task`/`send_message`, `list_skills` |
| `app/(app)/skills/page.app.tsx`, `components/desk/top-bar.tsx`, `components/desk/skill-picker.tsx`, `components/desk/new-task.tsx`, `app/(app)/s/[id]/page.app.tsx` | UI |
| `extension/panel.js` | `/` suggestions from `list_skills` |

---

### Task 1: The skill model

**Files:** Create `lib/skills/rules.ts`, `lib/skills/builtins.ts` (skeleton: the seven entries with one-line bodies; Task 2 writes the content), `lib/skills/index.ts`; Modify `lib/db.ts`. Test: `tests/skills.test.ts`.

**Interfaces (produces):**
```ts
// rules.ts
export const SKILL_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export function parseAttached(text: string, known: (name: string) => boolean): { names: string[]; text: string };
// builtins.ts
export type SessionKindForSkills = 'desktop' | 'e2b' | 'browser' | 'chrome';
export type BuiltinSkill = { name: string; description: string; body: string; files?: Record<string, string>; kinds: SessionKindForSkills[]; default?: SessionKindForSkills };
export const BUILTIN_SKILLS: BuiltinSkill[];
// index.ts
export type SkillRow = { id: string; name: string; description: string; body: string; files: Record<string, string>; createdBy: string | null; createdAt: string; updatedAt: string; builtin: boolean };
export async function listSkills(): Promise<SkillRow[]>;                   // built-ins first (id `builtin:<name>`), then DB by name
export async function saveSkill(user: { id: string; role: string }, input: unknown, id?: string): Promise<SkillRow>;
export async function deleteSkill(user: { id: string; role: string }, id: string): Promise<void>;
export async function skillsForRun(kind: SessionKindForSkills): Promise<SkillRow[]>; // fitting built-ins + all DB skills; DB failure → built-ins only (logs)
export function toMastra(s: SkillRow): ReturnType<typeof createSkill>;
export function checkAttach(names: string[], kind: SessionKindForSkills, all: SkillRow[]): void; // throws HttpError(400, '<name> is for …')
export function defaultSkill(kind: SessionKindForSkills): string;           // computer-use | computer-use-e2b | browser-use | chrome-use
export function attachedInstructions(names: string[], all: SkillRow[]): { text: string; missing: string[] };
```
Built-in kinds: `computer-use` [desktop], `computer-use-e2b` [e2b], `browser-use` [browser, chrome] (default only for browser), `chrome-use` [chrome], `site-search`, `research-and-compare`, `sign-in`, `fill-forms` [all four].

- [ ] **Step 1: Failing tests** in `tests/skills.test.ts`:
```ts
it('parseAttached: leading known names only, each once, text kept', ...)
  // parseAttached('/sign-in /linkedin /sign-in go', k) → { names: ['sign-in','linkedin'], text: 'go' }
  // parseAttached('/tmp is full, clean it', k) → { names: [], text: '/tmp is full, clean it' }
  // parseAttached('find /sign-in later', k) → names []
  // parseAttached('/linkedin', k) → { names: ['linkedin'], text: '' }
  // parseAttached('/linkedin\nfind jobs', k) → { names: ['linkedin'], text: 'find jobs' }
it('every built-in passes Mastra createSkill and the name rule', ...)          // BUILTIN_SKILLS.forEach(s => toMastra(builtinRow(s)))
it('saveSkill validates name, description, body, files', ...)                 // 'Bad Name' → 400; '' description → 400; 'x'.repeat(1025) → 400; file 'a.txt' → 400
it('a built-in name is reserved', ...)                                        // saveSkill(u, { name: 'sign-in', … }) → 400 '"sign-in" is a built-in skill.'
it('author or admin may edit and delete; others get 403', ...)                // member u2 PATCH u1's → 403 'Only its author or an admin can change this skill.'; admin ok
it('names are unique', ...)                                                   // second 'linkedin' → 409
it('skillsForRun picks built-ins by kind and adds every DB skill', ...)       // 'browser' has browser-use, no computer-use, no chrome-use; 'chrome' has chrome-use + browser-use; both include 'linkedin'
it('checkAttach refuses a built-in for another session type', ...)            // checkAttach(['computer-use'], 'browser', all) → 400 'computer-use is for desktop sessions.'; chrome-use outside chrome → '… is for your own Chrome.'
it('attachedInstructions joins bodies and lists files; reports missing names', ...)
```
- [ ] **Step 2:** `pnpm vitest run tests/skills.test.ts` → FAIL (modules missing).
- [ ] **Step 3:** Implement. `skills` table in `lib/db.ts` (`id` text pk, `name` text unique not null, `description`, `body`, `files` jsonb default `'{}'`, `created_by` text, `created_at`/`updated_at` timestamptz default now()); add `['sessions', "skills jsonb NOT NULL DEFAULT '[]'"]` to the added-columns list; Kysely types. zod schema per Global Constraints.
- [ ] **Step 4:** tests → PASS. **Step 5:** commit `feat: skills: built-in and team skills, validation and /name attaching`.

### Task 2: Built-in skill content; base prompts slimmed

**Files:** Modify `lib/skills/builtins.ts`, `lib/prompt-base.ts`. Test: `tests/skills-content.test.ts`, existing `tests/browser-session.test.ts`, `tests/chrome-prompt.test.ts`.

- [ ] **Step 1: Failing tests:**
```ts
it('base prompts keep ground rules only: no tool how-to', ...)   // BROWSER_PROMPT, BASE_PROMPT, E2B_DESKTOP_PROMPT, chromePrompt({}) do NOT contain 'browser_click' / 'browser_fill by ref'; they DO contain 'ask_user', 'type_secret', 'present', 'notebook'
it('the how-to lives in the skills', ...)                          // browser-use body contains 'browser_read','browser_click','browser_fill'; computer-use contains 'screenshot','run_command'; chrome-use contains 'browser_read on the current tab' and 'search engine'; site-search contains 'filters'
it('each prompt names its default skill', ...)                     // chromePrompt({}) contains 'chrome-use'; BROWSER_PROMPT contains 'browser-use'; BASE_PROMPT 'computer-use'
```
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Move how-to (tool rhythm, verification, screen vs browser tools, LibreOffice, shell, start-from-current-tab, site search) from the four prompts into the skill bodies; prompts keep: what the session is, the user and questions, secrets/Vault, results/notebook, when to stop, and one line "Your skills: `<default>` is loaded; load others with the skill tool when they fit." Adjust `tests/chrome-prompt.test.ts` assertions that moved (the URL/title/own-Chrome/signed-in facts stay in the prompt; `browser_read`/`search engine` move to `chrome-use` — test it there).
- [ ] **Step 4:** `pnpm vitest run tests/skills-content.test.ts tests/chrome-prompt.test.ts tests/browser-session.test.ts tests/autonomy.test.ts tests/prompts.test.ts` → PASS. **Step 5:** commit `feat: built-in skills for computer, browser and Chrome use; base prompts keep the ground rules`.

### Task 3: The agent uses skills; attached skills persist

**Files:** Modify `lib/agent.ts`, `lib/context.ts`, `lib/steps.ts`, `lib/runs.ts`, `lib/persist.ts`, `lib/sessions.ts`, `lib/resume.ts`. Test: `tests/agent-skills.test.ts`, `tests/offload.test.ts`.

**Interfaces:** `Session.skills?: string[]`; `NewSession.skills?: string[]`; `RunRow.skills`; `sessionKindForSkills(s: Session): SessionKindForSkills` in `lib/sessions.ts` (chrome when `browserId` starts `ext:`, e2b when E2B sandbox).

- [ ] **Step 1: Failing tests:**
```ts
it('offloadLarge leaves skill tool results whole', ...)   // a 20 000-char result with toolName 'skill' is unchanged; same size with 'browser_read' is offloaded
it('buildAgent gives the agent the run skills and the attached ones in full', ...)
  // createSession desktop with skills ['linkedin']; buildAgent(s) → agent.listSkills()/resolveSkills has computer-use, site-search, linkedin; instructions include '## Skills attached to this session' + linkedin body + computer-use body
it('startRun attaches leading /names to the session and strips them', ...) // startRun(id, '/linkedin find FDE roles') → s.skills includes 'linkedin'; user event text 'find FDE roles'; events include tool step 'Using skill linkedin'
it('a follow-up and a resume keep attached skills', ...)   // second startRun without /names still has linkedin in instructions; saved run row skills ['linkedin']; resume path restores it
it('a deleted skill drops out with a log line', ...)        // delete linkedin, next run: instructions lack it; events include error/status text 'Skill "linkedin" no longer exists.'
it('a built-in for another session type is refused before the run starts', ...) // browser session, '/computer-use x' → 400, no run
```
Use the existing scripted-model pattern (`tests/browser-session.test.ts`, `tests/agent.docker.test.ts`) to avoid real models.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** Implement: `buildAgent`: `const all = await skillsForRun(kind)`; `skills: all.map(toMastra)`; instructions = `assemblePrompt(...)` + `attachedInstructions([defaultSkill(kind), ...session.skills], all).text`; `offloadLarge` skips results whose `toolName` is `skill`, `skill_read` or `skill_search`; `toolLabel`: `skill` → `Using skill <name>` (from args), `skill_read` → `Reading skill notes`, `skill_search` → `Searching skills`; `startRun`: `parseAttached` against current names, `checkAttach`, merge into `s.skills` (dedupe), push a `tool` + `tool_result` event pair named `skill` for each newly attached, persist via `saveRun`/`updateRun`; `saveRun`/`loadRun` carry `skills`; resume passes them into `createSession`.
- [ ] **Step 4:** run the task tests + `tests/sessions.test.ts tests/runs.test.ts tests/resume*.test.ts tests/ext-session.test.ts` → PASS. **Step 5:** commit `feat: the agent discovers skills; attached skills stay for the session`.

### Task 4: APIs and MCP

**Files:** Create `app/api/skills/route.app.ts`, `app/api/skills/[id]/route.app.ts`; Modify sessions create/PATCH/messages routes, `lib/mcp/tools.ts`. Test: `tests/skills-api.test.ts`, `tests/mcp*.test.ts` (or `tests/ext-mcp.test.ts`).

- `GET /api/skills` → `SkillRow[]`; `POST` → 201 row; `PATCH/DELETE /api/skills/[id]` (built-in ids → 400 `Built-in skills cannot be changed.`).
- `POST /api/sessions` accepts `skills: string[]` (validated with `checkAttach` for the new session's kind before `createSession`; unknown name → 400 `No skill named "<name>".` — here names are explicit, not parsed).
- `PATCH /api/sessions/[id]` accepts `skills: string[]` (replace; the default is implicit and cannot be removed).
- Messages route: unchanged body; `startRun` does the parsing (Task 3).
- MCP: `start_task` parses leading `/names` from `task` and validates before `createSession`; `send_message` relies on `startRun`; new `list_skills` → `{ skills: [{ name, description, builtin }] }`.

- [ ] Steps: failing tests (CRUD + permissions through the route handlers like `tests/api-keys.test.ts`; `start_task` with `/computer-use` for a browser run → error and no session created; `list_skills` lists built-ins and DB skills) → FAIL → implement → PASS → commit `feat: skills API, attaching on new sessions and over MCP`.

### Task 5: UI

**Files:** Create `app/(app)/skills/page.app.tsx`, `components/desk/skill-picker.tsx`; Modify `components/desk/top-bar.tsx` (NAV: `['Skills', '/skills']` after Prompts), `components/desk/new-task.tsx`, `app/(app)/s/[id]/page.app.tsx`.

**Interfaces:** `SkillPicker({ value: string[]; onChange(names: string[]): void; kind?: SessionKindForSkills })` — a multi-select of skills; `SlashSuggest({ text, onPick(name) })` — shows matching skills while the input starts with `/`.

- Skills page: list (built-in badge, author, updated), search, New skill / edit dialog (name, "When to use it", Instructions textarea, reference notes add/remove), delete with confirm; read-only for built-ins and for non-authors who are not admins. Follow `app/(app)/prompts/page.app.tsx` patterns. Under the editor: `A skill’s text becomes the agent’s instructions. Add only skills you trust.`
- New task: "Skills" picker → sends `skills` on `POST /api/sessions`; typing `/` in the task box suggests skills (inserting `/name `); leading tokens are also sent as `skills`.
- Session page: chips for `session.skills` with × (PATCH); default skill chip without ×; `/` suggestions in the composer.
- [ ] Steps: implement → `pnpm tsc --noEmit -p tsconfig.json`, `pnpm exec eslint` on touched files → clean → build → screenshot `/skills` and New task in the restarted `desk` → commit `feat: Skills page, skill picker, attached skills in the session`.

### Task 6: Chrome side panel

**Files:** Modify `extension/panel.js`, `extension/panel.html`. Test: manual e2e (scratchpad script) + `node --check`.

- Goal box: typing `/` lists skills from `mcpCall(…, 'list_skills', {})` (cached for the panel's life), click inserts `/name `. Text is sent unchanged (`start_task` parses).
- [ ] Steps: implement → `node --check` + eslint → commit `feat(extension): attach skills from the side panel`.

### Task 7: Whole-branch check

- [ ] `pnpm vitest run`, `pnpm exec eslint --ignore-pattern '.next-site/**' .`, `pnpm tsc --noEmit -p tsconfig.json`, `pnpm build`, `SITE_ONLY=1 pnpm exec next build --turbopack` → all pass; `pnpm eval` if model keys exist in `.env` (else ledger it as not run); `pm2 restart desk`; smoke: `/skills` 200 when signed in, `/api/skills` 401 signed out. Do not push.
