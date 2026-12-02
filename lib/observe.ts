/**
 * Observability: turns (one model call each, with the tools it ran) and rollups for cost, tokens,
 * latency and tools. Pure, so the page and the tests share it.
 */
import { costOf, type Price } from './pricing';
import { toolLabel } from './steps';
import type { SessionEvent } from './types';

/** One action the agent took in a turn: a tool call, its result and how long it ran. */
export type Action = {
  callId: string; name: string; args: unknown; ok: boolean | null; summary: string; ms: number | null; screenshotId?: string;
  /** for ask_user: the question, the user's answer and how long they took */
  question?: string; answer?: string;
};

export type Turn = {
  n: number; at: string; model: string | null; ms: number | null;
  inputTokens: number; outputTokens: number; cachedTokens: number; reasoningTokens: number; cost: number | null;
  tools: { name: string; ok: boolean | null }[]; text: string; compacted?: { before: number; after: number };
  /** the model's summarised reasoning, the actions it took, and where the turn's time went */
  thinking: string; actions: Action[]; modelMs: number | null; toolMs: number; waitMs: number;
};

const answerOf = (summary: string) => { try { return String((JSON.parse(summary) as { answer?: unknown }).answer ?? summary); } catch { return summary; } };

/** A session's events as turns: everything between two model calls belongs to the call that ends it. */
export function turns(events: SessionEvent[], price: (model: string | null) => Price | null): Turn[] {
  const out: Turn[] = [];
  let tools: Turn['tools'] = [];
  let actions: Action[] = [];
  const byCall = new Map<string, { tool: Turn['tools'][number]; action: Action; at: string }>();
  let text = '';
  let thinking = '';
  let compacted: Turn['compacted'];
  let start: string | null = null; // when the current turn began: the previous call's end, or the run's start
  let firstTool: string | null = null;
  let waitMs = 0;
  for (const e of events) {
    if (e.type === 'user' || (e.type === 'status' && e.status === 'running' && start === null)) start = e.at;
    if (e.type === 'tool') {
      const t = { name: toolLabel(e.name), ok: null as boolean | null };
      const a: Action = { callId: e.callId, name: toolLabel(e.name), args: e.args, ok: null, summary: '', ms: null };
      tools.push(t); actions.push(a); byCall.set(e.callId, { tool: t, action: a, at: e.at });
      firstTool ??= e.at;
    }
    else if (e.type === 'ask_user') { const c = byCall.get(e.callId); if (c) c.action.question = e.question; }
    else if (e.type === 'tool_result') {
      const c = byCall.get(e.callId);
      if (c) {
        c.tool.ok = e.ok; c.action.ok = e.ok; c.action.summary = e.summary; c.action.screenshotId = e.screenshotId;
        c.action.ms = Date.parse(e.at) - Date.parse(c.at);
        if (c.action.question !== undefined || c.action.name === 'ask_user') { c.action.answer = answerOf(e.summary); waitMs += c.action.ms; }
      }
    }
    else if (e.type === 'text') text += e.delta;
    else if (e.type === 'thinking') thinking += e.delta;
    else if (e.type === 'compaction') compacted = { before: e.before, after: e.after };
    else if (e.type === 'usage') {
      const model = e.model ?? null;
      out.push({
        n: out.length + 1, at: e.at, model, ms: e.ms ?? null,
        inputTokens: e.inputTokens, outputTokens: e.outputTokens, cachedTokens: e.cachedTokens ?? 0, reasoningTokens: e.reasoningTokens ?? 0,
        cost: costOf(price(model), { inputTokens: e.inputTokens, outputTokens: e.outputTokens, cachedTokens: e.cachedTokens, cacheWriteTokens: e.cacheWriteTokens }),
        tools, text: text.trim().slice(0, 500), ...(compacted ? { compacted } : {}),
        thinking: thinking.trim(), actions,
        // Model time: from the turn's start to its first action (or its end); tools and the user's answers take the rest.
        modelMs: start ? Math.max(0, Date.parse(firstTool ?? e.at) - Date.parse(start)) : null,
        toolMs: firstTool ? Math.max(0, Date.parse(e.at) - Date.parse(firstTool) - waitMs) : 0,
        waitMs,
      });
      tools = []; actions = []; text = ''; thinking = ''; compacted = undefined; firstTool = null; waitMs = 0;
      start = e.at;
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

export type Run = { n: number; at: string; task: string; outcome: 'finished' | 'stopped' | 'failed' | 'limit' | 'running'; turns: number };

/**
 * The agent's behaviour in one session: its runs (one per message it was given) and how they ended,
 * where the time went, how often it asked, and loops (the same action three or more times in a row).
 */
export function agentStats(events: SessionEvent[], ts: Turn[]) {
  const runs: Run[] = [];
  let turnsInRun = 0;
  for (const e of events) {
    if (e.type === 'user') { runs.push({ n: runs.length + 1, at: e.at, task: e.text.slice(0, 160), outcome: 'running', turns: 0 }); turnsInRun = 0; }
    else if (e.type === 'usage' && runs.length) runs[runs.length - 1].turns = ++turnsInRun;
    else if (e.type === 'status' && runs.length && runs[runs.length - 1].outcome === 'running') {
      const o = { idle: 'finished', stopped: 'stopped', error: 'failed', dead: 'failed', budget_exhausted: 'limit' } as const;
      if (e.status in o) runs[runs.length - 1].outcome = o[e.status as keyof typeof o];
    }
  }
  let loops = 0, streak = 1, prev = '';
  for (const a of ts.flatMap((t) => t.actions)) {
    const key = `${a.name}:${JSON.stringify(a.args)}`;
    streak = key === prev ? streak + 1 : 1;
    if (streak === 3) loops++;
    prev = key;
  }
  const sum = (f: (t: Turn) => number) => ts.reduce((n, t) => n + f(t), 0);
  const actions = ts.flatMap((t) => t.actions);
  const questions = actions.filter((a) => a.name === 'ask_user');
  const ended = runs.filter((r) => r.outcome !== 'running');
  return {
    runs, finished: ended.filter((r) => r.outcome === 'finished').length, ended: ended.length,
    turnsPerRun: runs.length ? ts.length / runs.length : 0,
    modelMs: sum((t) => t.modelMs ?? 0), toolMs: sum((t) => t.toolMs), waitMs: sum((t) => t.waitMs),
    questions: questions.length, medianWaitMs: percentile(questions.flatMap((q) => (q.ms === null ? [] : [q.ms])), 50),
    actions: actions.length, failed: actions.filter((a) => a.ok === false).length, loops,
    thinkingTurns: ts.filter((t) => t.thinking).length,
  };
}
export type AgentStats = ReturnType<typeof agentStats>;

/** The agent's behaviour across sessions: how often runs finish, turns per run, questions, loops, time split. */
export function agentRollup(all: AgentStats[]) {
  const sum = (f: (a: AgentStats) => number) => all.reduce((n, a) => n + f(a), 0);
  const runs = sum((a) => a.runs.length);
  return {
    runs, finished: sum((a) => a.finished), ended: sum((a) => a.ended),
    turnsPerRun: runs ? sum((a) => a.runs.reduce((n, r) => n + r.turns, 0)) / runs : 0,
    questions: sum((a) => a.questions), loops: sum((a) => a.loops), stuckSessions: all.filter((a) => a.loops > 0).length,
    modelMs: sum((a) => a.modelMs), toolMs: sum((a) => a.toolMs), waitMs: sum((a) => a.waitMs),
  };
}
