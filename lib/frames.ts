/**
 * Step pictures, kept for a session's replay (components/desk/replay.tsx): every screenshot a run takes is also stored
 * here, so it outlives the session and the server's memory (which keeps the newest 50 of a live session). At most 300
 * per session (the newest), and none older than 30 days.
 */
import { sql } from 'kysely';
import { db } from './db';

const PER_SESSION = 300;
const KEEP_DAYS = 30;

export async function saveFrame(f: { id: string; sessionId: string; userId?: string; data: Buffer }): Promise<void> {
  const k = await db();
  await k.insertInto('frames').values({ id: `${f.sessionId}:${f.id}`, session_id: f.sessionId, user_id: f.userId ?? null, data: f.data }).onConflict((c) => c.doNothing()).execute();
  // the newest PER_SESSION of this session
  await k.deleteFrom('frames').where('session_id', '=', f.sessionId)
    .where('id', 'not in', k.selectFrom('frames').select('id').where('session_id', '=', f.sessionId).orderBy('created_at', 'desc').limit(PER_SESSION))
    .execute();
}

/** A stored picture of the person's own session, or undefined. */
export async function loadFrame(sessionId: string, id: string, userId: string): Promise<Buffer | undefined> {
  const r = await (await db()).selectFrom('frames').select(['data', 'user_id']).where('id', '=', `${sessionId}:${id}`).executeTakeFirst();
  return r && r.user_id === userId ? Buffer.from(r.data) : undefined;
}

const g = globalThis as { __framePruner?: ReturnType<typeof setInterval> };
/** Prune now and then once a day (started with the first session). */
export function startPruning() {
  if (g.__framePruner) return;
  void pruneFrames().catch(() => {});
  g.__framePruner = setInterval(() => void pruneFrames().catch(() => {}), 86_400_000);
  g.__framePruner.unref?.();
}

/** Forget pictures older than KEEP_DAYS (run at start and once a day). */
export async function pruneFrames(): Promise<number> {
  const r = await (await db()).deleteFrom('frames').where('created_at', '<', sql<Date>`now() - (${KEEP_DAYS} || ' days')::interval`).executeTakeFirst();
  return Number(r.numDeletedRows ?? 0);
}
