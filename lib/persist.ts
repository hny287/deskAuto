import { db } from './db';
import type { SessionEvent, SessionStatus } from './types';

export type RunRow = {
  sessionId: string; title: string; profile: string | null; presetId: string | null; modelConfigId: string | null;
  goal: string; status: SessionStatus; steps: number;
  integrationIds?: string[] | null; instructions?: string | null;
};

export async function saveRun(r: RunRow): Promise<void> {
  await (await db()).execute({
    sql: `INSERT INTO runs (session_id, title, profile, preset_id, model_config_id, goal, status, steps, updated_at, integration_ids, instructions)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(session_id) DO UPDATE SET title=excluded.title, profile=excluded.profile, preset_id=excluded.preset_id,
            model_config_id=excluded.model_config_id, goal=excluded.goal, status=excluded.status, steps=excluded.steps, updated_at=excluded.updated_at,
            integration_ids=excluded.integration_ids, instructions=excluded.instructions`,
    args: [r.sessionId, r.title, r.profile, r.presetId, r.modelConfigId, r.goal, r.status, r.steps, new Date().toISOString(),
      r.integrationIds ? JSON.stringify(r.integrationIds) : null, r.instructions ?? null],
  });
}

export async function updateRun(sessionId: string, patch: { status?: SessionStatus; steps?: number }): Promise<void> {
  const sets = Object.entries({ status: patch.status, steps: patch.steps }).filter(([, v]) => v !== undefined);
  if (!sets.length) return;
  await (await db()).execute({
    sql: `UPDATE runs SET ${sets.map(([k]) => `${k} = ?`).join(', ')}, updated_at = ? WHERE session_id = ?`,
    args: [...sets.map(([, v]) => v as string | number), new Date().toISOString(), sessionId],
  });
}

const toRun = (r: Record<string, unknown>): RunRow => ({
  sessionId: String(r.session_id), title: String(r.title), profile: (r.profile as string) ?? null, presetId: (r.preset_id as string) ?? null,
  modelConfigId: (r.model_config_id as string) ?? null, goal: String(r.goal), status: r.status as SessionStatus, steps: Number(r.steps),
  integrationIds: r.integration_ids ? (JSON.parse(String(r.integration_ids)) as string[]) : null,
  instructions: (r.instructions as string) ?? null,
});

export async function loadRun(sessionId: string): Promise<RunRow | null> {
  const r = await (await db()).execute({ sql: 'SELECT * FROM runs WHERE session_id = ?', args: [sessionId] });
  return r.rows[0] ? toRun(r.rows[0] as Record<string, unknown>) : null;
}

/** Runs that were in progress when the app stopped. */
export async function loadResumable(): Promise<RunRow[]> {
  const r = await (await db()).execute("SELECT * FROM runs WHERE status IN ('running', 'waiting_for_user') ORDER BY updated_at");
  return r.rows.map((x) => toRun(x as Record<string, unknown>));
}

// One write queue per session keeps events in order without blocking the run.
const queues = new Map<string, Promise<void>>();

export function appendEvent(sessionId: string, e: SessionEvent): void {
  const prev = queues.get(sessionId) ?? Promise.resolve();
  const next = prev.then(async () => {
    await (await db()).execute({ sql: 'INSERT OR REPLACE INTO events (session_id, seq, json) VALUES (?, ?, ?)', args: [sessionId, e.seq, JSON.stringify(e)] });
  }).catch((err) => console.error('[cua] could not store event:', (err as Error).message));
  queues.set(sessionId, next);
}

export async function flushEvents(sessionId: string): Promise<void> {
  await queues.get(sessionId);
}

/** The newest events of a session, oldest first. */
export async function loadEvents(sessionId: string, limit = 2000): Promise<SessionEvent[]> {
  const r = await (await db()).execute({ sql: 'SELECT json FROM (SELECT seq, json FROM events WHERE session_id = ? ORDER BY seq DESC LIMIT ?) ORDER BY seq', args: [sessionId, limit] });
  return r.rows.map((x) => JSON.parse(String(x.json)) as SessionEvent);
}
