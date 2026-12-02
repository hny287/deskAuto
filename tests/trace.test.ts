import { expect, test } from 'vitest';
import { fromSpans, type SpanRow } from '@/lib/trace';
import type { SessionEvent } from '@/lib/types';

const T0 = Date.UTC(2026, 11, 2, 10, 0, 0);
const at = (ms: number) => new Date(T0 + ms).toISOString();
const span = (spanType: string, spanId: string, parentSpanId: string | null, start: number, end: number | null, extra: Partial<SpanRow> = {}): SpanRow =>
  ({ traceId: 'tr1', spanId, parentSpanId, spanType, name: spanType, startedAt: at(start), endedAt: end === null ? null : at(end), attributes: null, input: null, output: null, error: null, outcome: 'success', ...extra });
const ev = (e: Record<string, unknown>, ms: number) => ({ seq: ms, at: at(ms), ...e }) as unknown as SessionEvent;

test('Mastra spans become runs → steps → tools with exact timings, joined with thinking and screenshots', () => {
  const spans = [
    span('agent_run', 'run', null, 0, 40_000),
    span('model_generation', 'gen', 'run', 10, 39_000),
    span('model_step', 's1', 'gen', 100, 6_000, { attributes: { model: 'claude-x', finishReason: 'tool-calls', usage: { inputTokens: 1000, outputTokens: 50, inputDetails: { cacheRead: 800 }, outputDetails: { reasoning: 30 } } }, output: { text: 'Opening billing.' } }),
    span('model_inference', 'i1', 's1', 200, 3_200),
    span('tool_call', 't1', 's1', 3_300, 5_300, { name: "tool: 'browser_open'", attributes: { toolCallId: 'c1', success: true }, input: { url: 'https://aws' }, output: { ok: true } }),
    span('model_step', 's2', 'gen', 6_000, 38_000, { attributes: { model: 'claude-x', usage: { inputTokens: 1200, outputTokens: 20 } } }),
    span('model_inference', 'i2', 's2', 6_100, 7_100),
    span('tool_call', 't2', 's2', 7_200, 37_200, { name: "tool: 'ask_user'", attributes: { toolCallId: 'q1' }, input: { question: 'Root email?' }, output: { answer: 'me@x.io' } }),
    span('tool_call', 't3', 's2', 37_300, 37_400, { name: "tool: 'browser_click'", attributes: { toolCallId: 'c3' }, error: { message: 'no such ref' } }),
  ];
  const events = [
    ev({ type: 'user', text: 'Find the bill' }, -50),
    ev({ type: 'thinking', delta: 'Billing lives in ' }, 1_000),
    ev({ type: 'thinking', delta: 'Cost Explorer.' }, 1_100),
    ev({ type: 'tool_result', callId: 'c1', ok: true, summary: '', screenshotId: 'shot1' }, 5_300),
  ];
  const v = fromSpans(spans, events, () => ({ input: 1, output: 10, cached: 0.1 }));
  expect(v.source).toBe('spans');
  expect(v.runs).toHaveLength(1);
  const r = v.runs[0];
  expect(r).toMatchObject({ task: 'Find the bill', outcome: 'finished', ms: 40_000 });
  expect(r.steps[0]).toMatchObject({ n: 1, startMs: 100, ms: 5_900, inferenceStartMs: 200, inferenceMs: 3_000, cachedTokens: 800, reasoningTokens: 30, text: 'Opening billing.', thinking: 'Billing lives in Cost Explorer.' });
  expect(r.steps[0].cost).toBeCloseTo((200 * 1 + 800 * 0.1 + 50 * 10) / 1e6);
  expect(r.steps[0].tools[0]).toMatchObject({ name: 'browser_open', startMs: 3_300, ms: 2_000, ok: true, screenshotId: 'shot1', wait: false });
  expect(r.steps[1].tools.map((x) => [x.name, x.ms, x.ok, x.wait])).toEqual([['ask_user', 30_000, true, true], ['browser_click', 100, false, false]]);
  expect(r.steps[1].tools[1].error).toBe('no such ref');
  expect(v.split).toEqual({ model: 4_000, tool: 2_100, wait: 30_000 });
});

test('an unfinished run is running; an aborted one is stopped', () => {
  const v = fromSpans([span('agent_run', 'a', null, 0, null), span('agent_run', 'b', null, 50_000, 60_000, { outcome: 'abort' })], [], () => null);
  expect(v.runs.map((r) => r.outcome)).toEqual(['running', 'stopped']);
});
