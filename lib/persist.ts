import { sql } from 'kysely';
import { db } from './db';
import type { SessionEvent, SessionKind, SessionStatus } from './types';
import { isAutonomy, type Autonomy } from './autonomy';

/** A session as stored: kept after the desktop closes (closedAt set), so it can be looked at and reopened. */
export type RunRow = {
  sessionId: string; userId?: string | null; title: string; profile: string | null; presetId: string | null; modelConfigId: string | null;
  goal: string | null; status: SessionStatus; steps: number;
  integrationIds?: string[] | null; instructions?: string | null; autonomy?: Autonomy | null;
  /** desktop: a Linux desktop; browser: a Cloudflare headless browser only */
  kind?: SessionKind;
  /** the Cloudflare browser integration of a browser session */
  browserId?: string | null;
  /** the E2B desktop integration of a desktop session (unset: this server's Docker) */
  desktopId?: string | null;
  /** skills attached to the session (lib/skills) */
  skills?: string[] | null;
  createdAt?: string; updatedAt?: string; closedAt?: string | null;
};

/** Create or replace a session's row (an open session: closed_at is cleared). */
export async function saveRun(r: RunRow): Promise<void> {
  const row = {
    user_id: r.userId ?? null, title: r.title, profile: r.profile, preset_id: r.presetId, model_config_id: r.modelConfigId,
    goal: r.goal, status: r.status, steps: r.steps, updated_at: new Date().toISOString(), closed_at: null,
    integration_ids: JSON.stringify(r.integrationIds ?? null), instructions: r.instructions ?? '', autonomy: r.autonomy ?? null, kind: r.kind ?? 'desktop', browser_id: r.browserId ?? null, desktop_id: r.desktopId ?? null,
    skills: JSON.stringify(r.skills ?? []),
  };
  await (await db()).insertInto('sessions').values({ id: r.sessionId, ...row }).onConflict((oc) => oc.column('id').doUpdateSet(row)).execute();
}

type Patch = { status?: SessionStatus; steps?: number; goal?: string; title?: string; instructions?: string; autonomy?: Autonomy; skills?: string[]; closed?: boolean };

// Updates to one session are applied in the order they were made, so a late "running" never overwrites "stopped".
const updates = new Map<string, Promise<void>>();

export function updateRun(sessionId: string, patch: Patch): Promise<void> {
  const { closed, ...rest } = patch;
  const set: Record<string, unknown> = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
  if (closed !== undefined) set.closed_at = closed ? new Date().toISOString() : null;
  if (set.skills) set.skills = JSON.stringify(set.skills); // jsonb
  if (!Object.keys(set).length) return Promise.resolve();
  const run = async () => { await (await db()).updateTable('sessions').set({ ...set, updated_at: new Date().toISOString() }).where('id', '=', sessionId).execute(); };
  const p = (updates.get(sessionId) ?? Promise.resolve()).then(run, run);
  const tail = p.catch(() => {});
  updates.set(sessionId, tail);
  void tail.then(() => { if (updates.get(sessionId) === tail) updates.delete(sessionId); });
  return p;
}

const COLUMNS = ['id', 'user_id', 'title', 'profile', 'preset_id', 'model_config_id', 'goal', 'status', 'steps', 'integration_ids', 'instructions', 'autonomy', 'kind', 'browser_id', 'desktop_id', 'skills', 'created_at', 'updated_at', 'closed_at'] as const;
type Row = { id: string; user_id: string | null; title: string; profile: string | null; preset_id: string | null; model_config_id: string | null; goal: string | null;
  status: SessionStatus; steps: number; integration_ids: string[] | null; instructions: string; autonomy: string | null; kind: string; browser_id: string | null; desktop_id: string | null; skills: string[] | null; created_at: Date; updated_at: Date; closed_at: Date | null };
const toRun = (r: Row): RunRow => ({
  sessionId: r.id, userId: r.user_id, title: r.title, profile: r.profile, presetId: r.preset_id, modelConfigId: r.model_config_id,
  goal: r.goal, status: r.status, steps: r.steps, integrationIds: r.integration_ids, instructions: r.instructions,
  autonomy: isAutonomy(r.autonomy) ? r.autonomy : null, kind: r.kind === 'browser' ? 'browser' : 'desktop', browserId: r.browser_id, desktopId: r.desktop_id, skills: r.skills ?? [],
  createdAt: r.created_at.toISOString(), updatedAt: r.updated_at.toISOString(), closedAt: r.closed_at?.toISOString() ?? null,
});
const select = async () => (await db()).selectFrom('sessions').select(COLUMNS);

export async function loadRun(sessionId: string): Promise<RunRow | null> {
  const r = await (await select()).where('id', '=', sessionId).executeTakeFirst();
  return r ? toRun(r as Row) : null;
}

/** Runs that were in progress when the app stopped. */
export async function loadResumable(): Promise<RunRow[]> {
  const rows = await (await select()).where('status', 'in', ['running', 'waiting_for_user']).where('closed_at', 'is', null).orderBy('updated_at').execute();
  return rows.map((r) => toRun(r as Row));
}

/** Closed sessions, newest first. */
export async function listClosed(userId: string, limit = 200): Promise<RunRow[]> {
  const rows = await (await select()).where('user_id', '=', userId).where('closed_at', 'is not', null).orderBy('closed_at', 'desc').limit(limit).execute();
  return rows.map((r) => toRun(r as Row));
}

/** After a restart: sessions still marked open whose desktop is gone (and that were not resumed) are closed. */
export async function closeStale(keep: string[]): Promise<void> {
  let q = (await db()).updateTable('sessions').set({ closed_at: new Date().toISOString() }).where('closed_at', 'is', null);
  if (keep.length) q = q.where('id', 'not in', keep);
  await q.execute();
}

/** Blank a value everywhere in a session's stored events (e.g. a password typed into the wrong tool). */
export async function scrubEvents(sessionId: string, value: string): Promise<void> {
  const inJson = JSON.stringify(value).slice(1, -1);
  await flushEvents(sessionId);
  await sql`update events set data = replace(data::text, ${inJson}, '[secret]')::jsonb
    where session_id = ${sessionId} and strpos(data::text, ${inJson}) > 0`.execute(await db());
}

// One write queue per session keeps events in order without blocking the run.
const queues = new Map<string, Promise<void>>();

export function appendEvent(sessionId: string, e: SessionEvent): void {
  const prev = queues.get(sessionId) ?? Promise.resolve();
  const next = prev.then(async () => {
    const data = JSON.stringify(e);
    await (await db()).insertInto('events').values({ session_id: sessionId, seq: e.seq, data })
      .onConflict((oc) => oc.columns(['session_id', 'seq']).doUpdateSet({ data })).execute();
  }).catch((err) => console.error('[cua] could not store event:', (err as Error).message));
  queues.set(sessionId, next);
}

export async function flushEvents(sessionId: string): Promise<void> {
  await queues.get(sessionId);
}

/** The newest events of a session, oldest first. */
export async function loadEvents(sessionId: string, limit = 2000): Promise<SessionEvent[]> {
  const rows = await (await db()).selectFrom('events').select(['seq', 'data']).where('session_id', '=', sessionId).orderBy('seq', 'desc').limit(limit).execute();
  return rows.reverse().map((r) => r.data);
}
