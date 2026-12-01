/**
 * Observability: turns (one model call each, with the tools it ran) and rollups for cost, tokens,
 * latency and tools. Pure, so the page and the tests share it.
 */
import { costOf, type Price } from './pricing';
import { toolLabel } from './steps';
import type { SessionEvent } from './types';

export type Turn = {
  n: number; at: string; model: string | null; ms: number | null;
  inputTokens: number; outputTokens: number; cachedTokens: number; reasoningTokens: number; cost: number | null;
  tools: { name: string; ok: boolean | null }[]; text: string; compacted?: { before: number; after: number };
};

/** A session's events as turns: everything between two model calls belongs to the call that ends it. */
export function turns(events: SessionEvent[], price: (model: string | null) => Price | null): Turn[] {
  const out: Turn[] = [];
  let tools: Turn['tools'] = [];
  const byCall = new Map<string, Turn['tools'][number]>();
  let text = '';
  let compacted: Turn['compacted'];
  for (const e of events) {
    if (e.type === 'tool') { const t = { name: toolLabel(e.name), ok: null as boolean | null }; tools.push(t); byCall.set(e.callId, t); }
    else if (e.type === 'tool_result') { const t = byCall.get(e.callId); if (t) t.ok = e.ok; }
    else if (e.type === 'text') text += e.delta;
    else if (e.type === 'compaction') compacted = { before: e.before, after: e.after };
    else if (e.type === 'usage') {
      const model = e.model ?? null;
      out.push({
        n: out.length + 1, at: e.at, model, ms: e.ms ?? null,
        inputTokens: e.inputTokens, outputTokens: e.outputTokens, cachedTokens: e.cachedTokens ?? 0, reasoningTokens: e.reasoningTokens ?? 0,
        cost: costOf(price(model), { inputTokens: e.inputTokens, outputTokens: e.outputTokens, cachedTokens: e.cachedTokens }),
        tools, text: text.trim().slice(0, 500), ...(compacted ? { compacted } : {}),
      });
      tools = []; text = ''; compacted = undefined;
    }
  }
  return out;
}

export type Totals = { cost: number; unpriced: number; inputTokens: number; outputTokens: number; cachedTokens: number; turns: number; toolCalls: number; toolErrors: number; ms: number[] };
const zero = (): Totals => ({ cost: 0, unpriced: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0, turns: 0, toolCalls: 0, toolErrors: 0, ms: [] });

export function add(t: Totals, x: Turn): Totals {
  t.turns++; t.inputTokens += x.inputTokens; t.outputTokens += x.outputTokens; t.cachedTokens += x.cachedTokens;
  if (x.cost === null) t.unpriced++; else t.cost += x.cost;
  if (x.ms !== null) t.ms.push(x.ms);
  for (const tool of x.tools) { t.toolCalls++; if (tool.ok === false) t.toolErrors++; }
  return t;
}

export const percentile = (xs: number[], p: number) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};

export type SessionTurns = { sessionId: string; title: string; userName?: string; turns: Turn[] };

/** Rollups for the page: totals, per day, per model, per tool, per session and per person. */
export function rollup(sessions: SessionTurns[]) {
  const total = zero();
  const day = new Map<string, Totals>();
  const model = new Map<string, Totals>();
  const person = new Map<string, Totals>();
  const tool = new Map<string, { calls: number; errors: number }>();
  const perSession: { sessionId: string; title: string; userName?: string; totals: Totals }[] = [];
  for (const s of sessions) {
    const st = zero();
    for (const t of s.turns) {
      add(total, t); add(st, t);
      const d = t.at.slice(0, 10);
      add(day.get(d) ?? day.set(d, zero()).get(d)!, t);
      const m = t.model ?? 'unknown';
      add(model.get(m) ?? model.set(m, zero()).get(m)!, t);
      if (s.userName) add(person.get(s.userName) ?? person.set(s.userName, zero()).get(s.userName)!, t);
      for (const x of t.tools) {
        const r = tool.get(x.name) ?? tool.set(x.name, { calls: 0, errors: 0 }).get(x.name)!;
        r.calls++; if (x.ok === false) r.errors++;
      }
    }
    if (st.turns) perSession.push({ sessionId: s.sessionId, title: s.title, userName: s.userName, totals: st });
  }
  const strip = ({ ms, ...t }: Totals) => ({ ...t, p50ms: percentile(ms, 50), p95ms: percentile(ms, 95) });
  return {
    total: { ...strip(total), sessions: perSession.length },
    days: [...day].sort(([a], [b]) => a.localeCompare(b)).map(([d, t]) => ({ day: d, ...strip(t) })),
    models: [...model].map(([m, t]) => ({ model: m, ...strip(t) })).sort((a, b) => b.cost - a.cost || b.turns - a.turns),
    people: [...person].map(([p, t]) => ({ person: p, ...strip(t) })).sort((a, b) => b.cost - a.cost),
    tools: [...tool].map(([name, r]) => ({ name, ...r })).sort((a, b) => b.calls - a.calls),
    sessions: perSession.map((s) => ({ ...s, totals: strip(s.totals) })).sort((a, b) => b.totals.cost - a.totals.cost || b.totals.turns - a.totals.turns),
  };
}
