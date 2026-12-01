import { db } from './db';
import type { SessionEvent, SessionStatus } from './types';

export type RunRow = {
  sessionId: string; title: string; profile: string | null; presetId: string | null; modelConfigId: string | null;
  goal: string; status: SessionStatus; steps: number;
  integrationIds?: string[] | null; instructions?: string | null;
};

export async function saveRun(r: RunRow): Promise<void> {
  const row = {
    session_id: r.sessionId, title: r.title, profile: r.profile, preset_id: r.presetId, model_config_id: r.modelConfigId,
    goal: r.goal, status: r.status, steps: r.steps, updated_at: new Date().toISOString(),
    integration_ids: JSON.stringify(r.integrationIds ?? null), instructions: r.instructions ?? null,
  };
  const { session_id: _id, ...rest } = row;
  void _id;
  await (await db()).insertInto('runs').values(row).onConflict((oc) => oc.column('session_id').doUpdateSet(rest)).execute();
}

export async function updateRun(sessionId: string, patch: { status?: SessionStatus; steps?: number }): Promise<void> {
  const set = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  if (!Object.keys(set).length) return;
  await (await db()).updateTable('runs').set({ ...set, updated_at: new Date().toISOString() }).where('session_id', '=', sessionId).execute();
}

type Row = { session_id: string; title: string; profile: string | null; preset_id: string | null; model_config_id: string | null;
  goal: string; status: SessionStatus; steps: number; integration_ids: string[] | null; instructions: string | null };
const toRun = (r: Row): RunRow => ({
  sessionId: r.session_id, title: r.title, profile: r.profile, presetId: r.preset_id, modelConfigId: r.model_config_id,
  goal: r.goal, status: r.status, steps: r.steps, integrationIds: r.integration_ids, instructions: r.instructions,
});
const RUN_COLUMNS = ['session_id', 'title', 'profile', 'preset_id', 'model_config_id', 'goal', 'status', 'steps', 'integration_ids', 'instructions'] as const;

export async function loadRun(sessionId: string): Promise<RunRow | null> {
  const r = await (await db()).selectFrom('runs').select(RUN_COLUMNS).where('session_id', '=', sessionId).executeTakeFirst();
  return r ? toRun(r as Row) : null;
}

/** Runs that were in progress when the app stopped. */
export async function loadResumable(): Promise<RunRow[]> {
  const rows = await (await db()).selectFrom('runs').select(RUN_COLUMNS).where('status', 'in', ['running', 'waiting_for_user']).orderBy('updated_at').execute();
  return rows.map((r) => toRun(r as Row));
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
