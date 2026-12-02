/** Loads turns from the database for the Observability page. */
import { sql } from 'kysely';
import { db } from './db';
import { listUsers, type User } from './auth';
import { listConfigs } from './providers/configs';
import { priceFor, type Price } from './pricing';
import { rollup, turns, type SessionTurns, agentStats, agentRollup, type AgentStats } from './observe';
import type { SessionEvent } from './types';

/**
 * Turns recorded before the model was logged get the session's model, else today's default agent
 * model (the highest-priority enabled one that can see), so past usage still has a cost.
 */
async function modelGuess(): Promise<(configId: string | null) => string | null> {
  const configs = await listConfigs();
  const label = new Map(configs.map((c) => [c.id, `${c.provider}:${c.model}`]));
  const def = configs.filter((c) => c.enabled && c.vision).sort((a, b) => b.priority - a.priority)[0];
  return (id) => (id && label.get(id)) || (def ? `${def.provider}:${def.model}` : null);
}
const withModel = (events: SessionEvent[], model: string | null) =>
  model ? events.map((e) => (e.type === 'usage' && !e.model ? { ...e, model } : e)) : events;

/** "provider:model" → price, from each configuration's own prices if set, else the list. */
async function pricer(): Promise<(model: string | null) => Price | null> {
  const own = new Map<string, Partial<Price>>();
  for (const c of await listConfigs()) {
    const p = c.params as { inputPrice?: number; outputPrice?: number; cachedPrice?: number };
    if (p.inputPrice !== undefined && p.outputPrice !== undefined) own.set(`${c.provider}:${c.model}`, { input: p.inputPrice, output: p.outputPrice, cached: p.cachedPrice });
  }
  return (model) => priceFor(model ?? undefined, model ? own.get(model) : undefined);
}

const KINDS = ['usage', 'tool', 'tool_result', 'compaction'];

/**
 * Rollups over the last `days` days: the person's own sessions, or everyone's (admins, team view).
 * ponytail: aggregated in JS from the events table; move to SQL rollups if this gets slow on years of data.
 */
export async function observability(me: User, o: { days: number; team: boolean }) {
  const since = new Date(Date.now() - o.days * 86_400_000).toISOString();
  const k = await db();
  let q = k.selectFrom('events').innerJoin('sessions', 'sessions.id', 'events.session_id')
    .select(['events.session_id as sid', 'events.data as data', 'sessions.title as title', 'sessions.user_id as uid', 'sessions.model_config_id as mid'])
    .where(sql<string>`events.data->>'type'`, 'in', [...KINDS, 'user', 'status', 'ask_user'])
    .where(sql<string>`events.data->>'at'`, '>=', since)
    .orderBy('events.session_id').orderBy('events.seq');
  if (!o.team) q = q.where('sessions.user_id', '=', me.id);
  const rows = await q.execute();
  const names = o.team ? new Map((await listUsers()).map((u) => [u.id, u.name])) : null;
  const price = await pricer();
  const guess = await modelGuess();
  const bySession = new Map<string, { title: string; uid: string | null; mid: string | null; events: SessionEvent[] }>();
  for (const r of rows) {
    const s = bySession.get(r.sid) ?? bySession.set(r.sid, { title: r.title, uid: r.uid, mid: r.mid, events: [] }).get(r.sid)!;
    s.events.push(r.data as SessionEvent);
  }
  const agents: AgentStats[] = [];
  const sessions: SessionTurns[] = [...bySession].map(([sessionId, s]) => {
    const ts = turns(withModel(s.events, guess(s.mid)), price);
    agents.push(agentStats(s.events, ts));
    return { sessionId, title: s.title, userName: names ? names.get(s.uid ?? '') ?? 'Unknown' : undefined, turns: ts };
  });
  return { rangeDays: o.days, team: o.team, ...rollup(sessions), agent: agentRollup(agents) };
}

/** One session's trace: every turn with its thinking, words and actions, and the agent's behaviour overall. */
export async function sessionTrace(sessionId: string) {
  const k = await db();
  const rows = await k.selectFrom('events').select('data').where('session_id', '=', sessionId)
    .where(sql<string>`data->>'type'`, 'in', [...KINDS, 'text', 'thinking', 'user', 'status', 'ask_user']).orderBy('seq').execute();
  const mid = (await k.selectFrom('sessions').select('model_config_id').where('id', '=', sessionId).executeTakeFirst())?.model_config_id ?? null;
  const events = rows.map((r) => r.data as SessionEvent);
  const ts = turns(withModel(events, (await modelGuess())(mid)), await pricer());
  return { turns: ts, agent: agentStats(events, ts) };
}
