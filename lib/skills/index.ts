/**
 * Skills: know-how the agent loads when it needs it (Mastra createSkill). Built-ins ship in code (./builtins); team
 * skills live in the `skills` table, shared with everyone signed in. A run gets the built-ins that fit its session plus
 * every team skill; the agent sees names and descriptions and loads a body with the skill tool. Skills attached to a
 * session (/name, or the picker) are in its instructions in full from the first step.
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { createSkill } from '@mastra/core/skills';
import { db } from '../db';
import { HttpError } from '../http';
import { BUILTIN_SKILLS, type BuiltinSkill, type SessionKindForSkills } from './builtins';
import { MAX_NAME, SKILL_NAME } from './rules';

export type { SessionKindForSkills } from './builtins';
export type SkillRow = {
  id: string; name: string; description: string; body: string; files: Record<string, string>;
  createdBy: string | null; createdAt: string; updatedAt: string; builtin: boolean;
  /** built-ins only: the sessions it fits (team skills fit every session) */
  kinds?: SessionKindForSkills[];
  /** a recipe: the sites it is for (hostnames); a Chrome task on one of them gets it attached from the start */
  sites?: string[];
};

/** A page's site: its hostname without "www." ('' when it is not a web address). Bare hostnames are accepted too. */
export function siteOf(url: string): string {
  try {
    const u = new URL(/^[a-z][\w+.-]*:\/\//i.test(url) ? url : `https://${url}`);
    if (!/^https?:$/.test(u.protocol) || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)) return '';
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch { return ''; }
}

/** The recipes for a page: skills whose sites include its site or a parent domain of it (jobs.linkedin.com → linkedin.com). */
export function recipesFor(url: string | undefined, all: SkillRow[]): SkillRow[] {
  const host = url ? siteOf(url) : '';
  if (!host) return [];
  return all.filter((s) => s.sites?.some((site) => host === site || host.endsWith(`.${site}`)));
}
type Who = { id: string; role: string };

const BUILTIN = new Map(BUILTIN_SKILLS.map((s) => [s.name, s]));
const KIND_WORDS: Record<SessionKindForSkills, string> = { desktop: 'desktop sessions', e2b: 'E2B desktop sessions', browser: 'browser sessions', chrome: 'your own Chrome' };

export const builtinRow = (s: BuiltinSkill): SkillRow => ({
  id: `builtin:${s.name}`, name: s.name, description: s.description, body: s.body, files: s.files ?? {},
  createdBy: null, createdAt: '', updatedAt: '', builtin: true, kinds: s.kinds,
});

const Input = z.object({
  name: z.string().trim().min(1, 'Give the skill a name.').max(MAX_NAME, `A name has at most ${MAX_NAME} characters.`)
    .regex(SKILL_NAME, 'A name uses lowercase letters, numbers and hyphens, like linkedin-job-search.'),
  description: z.string().trim().min(1, 'Say when to use it.').max(1024, '“When to use it” has at most 1024 characters.'),
  body: z.string().trim().min(1, 'Write the instructions.').max(50_000, 'Instructions have at most 50 000 characters.'),
  files: z.record(z.string().regex(/^[\w.-]{1,80}\.md$/, 'Reference notes are Markdown files, like checklist.md.'), z.string().max(50_000))
    .refine((f) => Object.keys(f).length <= 20, 'At most 20 reference notes.').default({}),
  sites: z.array(z.string().max(300)).max(10, 'At most 10 sites.').default([])
    .transform((list, ctx) => {
      const out = list.map(siteOf);
      if (out.some((x) => !x)) ctx.addIssue({ code: 'custom', message: 'Each site is a web address or hostname, like linkedin.com.' });
      return [...new Set(out)];
    }),
});

type Row = { id: string; name: string; description: string; body: string; files: Record<string, string>; sites?: string[]; created_by: string | null; created_at: Date; updated_at: Date };
const toRow = (r: Row): SkillRow => ({
  id: r.id, name: r.name, description: r.description, body: r.body, files: r.files ?? {}, createdBy: r.created_by,
  createdAt: r.created_at.toISOString(), updatedAt: r.updated_at.toISOString(), builtin: false, sites: r.sites ?? [],
});

async function teamSkills(): Promise<SkillRow[]> {
  return ((await (await db()).selectFrom('skills').selectAll().orderBy('name').execute()) as Row[]).map(toRow);
}

/** Built-ins first, then the team's skills by name. */
export async function listSkills(): Promise<SkillRow[]> {
  return [...BUILTIN_SKILLS.map(builtinRow), ...(await teamSkills())];
}

const mayChange = (who: Who, createdBy: string | null) => who.role === 'owner' || who.role === 'admin' || (!!createdBy && createdBy === who.id);

/** Create (no id) or replace a team skill. Anyone signed in creates; its author or an admin edits. */
export async function saveSkill(who: Who, input: unknown, id?: string): Promise<SkillRow> {
  if (id?.startsWith('builtin:')) throw new HttpError(400, 'Built-in skills cannot be changed.');
  const parsed = Input.safeParse(input);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? 'That skill is not valid.');
  const v = parsed.data;
  if (BUILTIN.has(v.name)) throw new HttpError(400, `"${v.name}" is a built-in skill.`);
  const k = await db();
  if (id) {
    const prev = await k.selectFrom('skills').select(['created_by', 'sites']).where('id', '=', id).executeTakeFirst();
    if (!prev) throw new HttpError(404, 'No such skill.');
    if (!mayChange(who, prev.created_by)) throw new HttpError(403, 'Only its author or an admin can change this skill.');
    // an edit that does not mention sites (the Skills page form) keeps a recipe's sites
    if (!(input && typeof input === 'object' && 'sites' in input)) v.sites = (prev.sites as string[] | null) ?? [];
  }
  const taken = await k.selectFrom('skills').select('id').where('name', '=', v.name).executeTakeFirst();
  if (taken && taken.id !== id) throw new HttpError(409, `A skill named "${v.name}" already exists.`);
  const values = { name: v.name, description: v.description, body: v.body, files: JSON.stringify(v.files), sites: JSON.stringify(v.sites) };
  const row = id
    ? await k.updateTable('skills').set({ ...values, updated_at: new Date().toISOString() }).where('id', '=', id).returningAll().executeTakeFirstOrThrow()
    : await k.insertInto('skills').values({ id: randomUUID(), ...values, created_by: who.id }).returningAll().executeTakeFirstOrThrow();
  return toRow(row as Row);
}

export async function deleteSkill(who: Who, id: string): Promise<void> {
  if (id.startsWith('builtin:')) throw new HttpError(400, 'Built-in skills cannot be changed.');
  const k = await db();
  const prev = await k.selectFrom('skills').select(['created_by']).where('id', '=', id).executeTakeFirst();
  if (!prev) throw new HttpError(404, 'No such skill.');
  if (!mayChange(who, prev.created_by)) throw new HttpError(403, 'Only its author or an admin can change this skill.');
  await k.deleteFrom('skills').where('id', '=', id).execute();
}

/** The skills a run may use: built-ins that fit the session, plus every team skill (built-ins only if the database fails). */
export async function skillsForRun(kind: SessionKindForSkills): Promise<SkillRow[]> {
  const builtins = BUILTIN_SKILLS.filter((s) => s.kinds.includes(kind)).map(builtinRow);
  const team = await teamSkills().catch((e: Error) => { console.error('[skills] team skills unavailable:', e.message); return []; });
  return [...builtins, ...team];
}

export const toMastra = (s: SkillRow) => createSkill({ name: s.name, description: s.description, instructions: s.body, references: s.files });

/** The main skill attached from the start for each session type. */
export const defaultSkill = (kind: SessionKindForSkills): string => BUILTIN_SKILLS.find((s) => s.default === kind)!.name;
/** Every skill attached from the start for a session type (Your Chrome: chrome-use and browser-use). */
export const defaultSkills = (kind: SessionKindForSkills): string[] => [defaultSkill(kind), ...BUILTIN_SKILLS.filter((s) => s.also?.includes(kind)).map((s) => s.name)];

/** Built-ins that do not fit the session cannot be attached to it. */
export function checkAttach(names: string[], kind: SessionKindForSkills, all: SkillRow[]): void {
  for (const n of names) {
    const b = BUILTIN.get(n);
    if (b && !b.kinds.includes(kind)) throw new HttpError(400, `${n} is for ${KIND_WORDS[b.kinds[0]]}.`);
    if (!b && !all.some((s) => s.name === n)) throw new HttpError(400, `No skill named "${n}".`);
  }
}

/** The attached skills, in full, for the run's instructions; names that no longer exist are reported, not fatal. */
export function attachedInstructions(names: string[], all: SkillRow[]): { text: string; missing: string[] } {
  const missing: string[] = [];
  const parts: string[] = [];
  for (const n of [...new Set(names)]) {
    const s = all.find((x) => x.name === n);
    if (!s) { missing.push(n); continue; }
    const notes = Object.keys(s.files);
    parts.push(`### Skill: ${s.name}\n${s.body}${notes.length ? `\n\nReference notes (read with skill_read): ${notes.map((f) => `references/${f}`).join(', ')}` : ''}`);
  }
  return { text: parts.length ? `## Skills attached to this session\nFollow these from the first step.\n\n${parts.join('\n\n')}` : '', missing };
}

/** The skill kind of a session about to be created (desktop, E2B, browser, or a shared Chrome tab). */
export const kindOfNewSession = (i: { kind?: string; browserId?: string; desktopId?: string }): SessionKindForSkills =>
  i.kind === 'browser' ? (i.browserId?.startsWith('ext:') ? 'chrome' : 'browser') : i.desktopId ? 'e2b' : 'desktop';

/** Explicit skill names (New task's picker, PATCH, MCP): each must exist and fit the session. Returns them deduplicated. */
export async function checkSessionSkills(names: unknown, kind: SessionKindForSkills, o: { dropUnknown?: boolean } = {}): Promise<string[]> {
  if (names === undefined || names === null) return [];
  if (!Array.isArray(names) || names.some((n) => typeof n !== 'string')) throw new HttpError(400, 'skills must be a list of skill names.');
  let unique = [...new Set(names as string[])];
  if (!unique.length) return unique;
  const all = await listSkills();
  // editing a session's list: a skill deleted meanwhile is just dropped, so the others can still be removed
  if (o.dropUnknown) unique = unique.filter((n) => all.some((s) => s.name === n));
  checkAttach(unique, kind, all);
  return unique;
}
