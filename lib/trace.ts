/**
 * A session's execution trace: runs → steps (one model call each) → tool calls, on a time axis.
 * Built from Mastra's tracing spans (exact start/end of every step, inference and tool call); sessions from
 * before tracing fall back to the step log's timestamps, marked approximate.
 */
import { sql } from 'kysely';
import { costOf, type Price } from './pricing';
import type { Turn } from './observe';
import type { SessionEvent } from './types';

export type TraceTool = {
  callId: string; name: string; startMs: number; ms: number | null; args: unknown; output: unknown;
  ok: boolean | null; error?: string; screenshotId?: string; wait: boolean;
};
export type TraceStep = {
  n: number; startMs: number; ms: number | null; inferenceStartMs: number | null; inferenceMs: number | null;
  model: string | null; inputTokens: number; outputTokens: number; cachedTokens: number; reasoningTokens: number;
  cost: number | null; finishReason: string | null; text: string; thinking: string; tools: TraceTool[];
};
export type TraceRun = {
  n: number; traceId: string | null; task: string; startedAt: string; ms: number | null;
  outcome: 'finished' | 'stopped' | 'failed' | 'limit' | 'running'; steps: TraceStep[];
};
export type SessionTraceView = { source: 'spans' | 'events'; runs: TraceRun[]; split: { model: number; tool: number; wait: number } };

export type SpanRow = {
  traceId: string; spanId: string; parentSpanId: string | null; spanType: string; name: string;
  startedAt: string | Date; endedAt: string | Date | null; attributes: Record<string, unknown> | null;
  input: unknown; output: unknown; error: unknown; outcome?: string | null;
};

const t = (d: string | Date) => (d instanceof Date ? d.getTime() : Date.parse(d));
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const OUTCOME: Record<string, TraceRun['outcome']> = { success: 'finished', abort: 'stopped', interrupted: 'stopped', error: 'failed', limit: 'limit', blocked: 'failed' };
const toolName = (s: SpanRow) => /'(.+)'/.exec(s.name)?.[1] ?? s.name.replace(/^tool:\s*/, '');
const errText = (e: unknown) => (e ? (typeof e === 'string' ? e : String((e as { message?: unknown }).message ?? JSON.stringify(e))) : undefined);

function split(runs: TraceRun[]) {
  let model = 0, tool = 0, wait = 0;
  for (const s of runs.flatMap((r) => r.steps)) {
    model += s.inferenceMs ?? 0;
    for (const x of s.tools) if (x.wait) wait += x.ms ?? 0; else tool += x.ms ?? 0;
  }
  return { model, tool, wait };
}

/** What the step log adds to spans: the thinking (by time), screenshots (by call id) and each run's task. */
function fromLog(events: SessionEvent[]) {
  const shots = new Map<string, string>();
  const thinking: { at: number; text: string }[] = [];
  const users: { at: number; text: string }[] = [];
  for (const e of events) {
    if (e.type === 'tool_result' && e.screenshotId) shots.set(e.callId, e.screenshotId);
    else if (e.type === 'thinking') thinking.push({ at: Date.parse(e.at), text: e.delta });
    else if (e.type === 'user') users.push({ at: Date.parse(e.at), text: e.text });
  }
  return { shots, thinking, users };
}

export function fromSpans(spans: SpanRow[], events: SessionEvent[], price: (model: string | null) => Price | null): SessionTraceView {
  const log = fromLog(events);
  const kids = new Map<string, SpanRow[]>();
  for (const s of spans) if (s.parentSpanId) (kids.get(s.parentSpanId) ?? kids.set(s.parentSpanId, []).get(s.parentSpanId)!).push(s);
  const under = (id: string, type: string): SpanRow[] => (kids.get(id) ?? []).flatMap((k) => (k.spanType === type ? [k] : under(k.spanId, type)));
  const runs = spans.filter((s) => s.spanType === 'agent_run' && !s.parentSpanId).sort((a, b) => t(a.startedAt) - t(b.startedAt)).map((r, i): TraceRun => {
    const r0 = t(r.startedAt);
    const task = [...log.users].reverse().find((u) => u.at <= r0 + 2000)?.text ?? '';
    const steps = under(r.spanId, 'model_step').sort((a, b) => t(a.startedAt) - t(b.startedAt)).map((s, j): TraceStep => {
      const a = s.attributes ?? {};
      const u = (a.usage ?? {}) as { inputTokens?: number; outputTokens?: number; inputDetails?: { cacheRead?: number; cacheWrite?: number }; outputDetails?: { reasoning?: number } };
      const inf = under(s.spanId, 'model_inference')[0];
      const s0 = t(s.startedAt), s1 = s.endedAt ? t(s.endedAt) : null;
      const model = (a.model as string) ?? null;
      const usage = { inputTokens: num(u.inputTokens), outputTokens: num(u.outputTokens), cachedTokens: num(u.inputDetails?.cacheRead) };
      const tools = [...under(s.spanId, 'tool_call'), ...under(s.spanId, 'mcp_tool_call')].sort((x, y) => t(x.startedAt) - t(y.startedAt)).map((x): TraceTool => {
        const callId = String((x.attributes ?? {}).toolCallId ?? x.spanId);
        const name = toolName(x);
        const error = errText(x.error);
        return {
          callId, name, startMs: t(x.startedAt) - r0, ms: x.endedAt ? t(x.endedAt) - t(x.startedAt) : null, args: x.input, output: x.output,
          ok: !x.endedAt ? null : !error && (x.attributes ?? {}).success !== false, ...(error ? { error } : {}),
          ...(log.shots.get(callId) ? { screenshotId: log.shots.get(callId) } : {}), wait: name === 'ask_user',
        };
      });
      return {
        n: j + 1, startMs: s0 - r0, ms: s1 === null ? null : s1 - s0,
        inferenceStartMs: inf ? t(inf.startedAt) - r0 : null, inferenceMs: inf?.endedAt ? t(inf.endedAt) - t(inf.startedAt) : null,
        model, ...usage, reasoningTokens: num(u.outputDetails?.reasoning), cost: costOf(price(model), { ...usage, cacheWriteTokens: num(u.inputDetails?.cacheWrite) }),
        finishReason: (a.finishReason as string) ?? null, text: String((s.output as { text?: unknown } | null)?.text ?? '').trim(),
        thinking: log.thinking.filter((k) => k.at >= s0 && k.at <= (s1 ?? Infinity) + 500).map((k) => k.text).join('').trim(),
        tools,
      };
    });
    const outcome = !r.endedAt ? 'running' : (r.outcome && OUTCOME[r.outcome]) || (r.error ? 'failed' : 'finished');
    return { n: i + 1, traceId: r.traceId, task, startedAt: new Date(r0).toISOString(), ms: r.endedAt ? t(r.endedAt) - r0 : null, outcome, steps };
  });
  return { source: 'spans', runs, split: split(runs) };
}

/** Sessions recorded before tracing: the same shape from the step log (times are approximate). */
export function fromEvents(events: SessionEvent[], turns: Turn[]): SessionTraceView {
  const starts = events.filter((e): e is Extract<SessionEvent, { type: 'user' }> => e.type === 'user');
  const runs: TraceRun[] = (starts.length ? starts : [{ at: turns[0]?.at ?? new Date().toISOString(), text: '' } as Extract<SessionEvent, { type: 'user' }>]).map((u, i, all) => {
    const r0 = Date.parse(u.at), next = all[i + 1] ? Date.parse(all[i + 1].at) : Infinity;
    const mine = turns.filter((x) => Date.parse(x.at) >= r0 && Date.parse(x.at) < next);
    let prevEnd = r0;
    const steps = mine.map((x, j): TraceStep => {
      const end = Date.parse(x.at), start = prevEnd;
      prevEnd = end;
      let cursor = start + (x.modelMs ?? 0);
      return {
        n: j + 1, startMs: start - r0, ms: end - start, inferenceStartMs: start - r0, inferenceMs: x.modelMs,
        model: x.model, inputTokens: x.inputTokens, outputTokens: x.outputTokens, cachedTokens: x.cachedTokens, reasoningTokens: x.reasoningTokens,
        cost: x.cost, finishReason: null, text: x.text, thinking: x.thinking,
        tools: x.actions.map((a) => {
          const st = cursor; cursor += a.ms ?? 0;
          return { callId: a.callId, name: a.name, startMs: st - r0, ms: a.ms, args: a.args, output: a.answer ?? a.summary, ok: a.ok, ...(a.screenshotId ? { screenshotId: a.screenshotId } : {}), wait: a.name === 'ask_user' };
        }),
      };
    });
    const last = mine.at(-1);
    return { n: i + 1, traceId: null, task: u.text, startedAt: u.at, ms: last ? Date.parse(last.at) - r0 : null, outcome: 'finished', steps };
  });
  return { source: 'events', runs, split: split(runs) };
}

/** Mastra's spans for one session (its memory thread is the session id). */
export async function loadSpans(sessionId: string): Promise<SpanRow[]> {
  const { db, dbSchema } = await import('./db');
  try {
    const r = await sql<SpanRow>`select "traceId", "spanId", "parentSpanId", "spanType", name, "startedAt", "endedAt", attributes, input, output, error, outcome
      from ${sql.table(`${dbSchema()}.mastra_ai_spans`)} where "threadId" = ${sessionId} order by "startedAt"`.execute(await db());
    return r.rows;
  } catch { return []; } // no spans table yet (nothing traced)
}
