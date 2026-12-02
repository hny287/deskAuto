import { expect, test } from 'vitest';
import { costOf, priceFor } from '@/lib/pricing';
import { rollup, turns } from '@/lib/observe';
import type { SessionEvent } from '@/lib/types';

let seq = 0;
const ev = (e: Record<string, unknown>, at = '2026-12-01T10:00:00Z') => ({ seq: ++seq, at, ...e }) as SessionEvent;

test('prices: list prices by model, a configuration’s own prices win, cached input is cheaper', () => {
  expect(priceFor('anthropic:claude-haiku-5-5')).toMatchObject({ input: 0.1, output: 0.5 });
  expect(priceFor('azure:gpt-4.1-mini')).toMatchObject({ input: 0.4, output: 1.6 });
  expect(priceFor('azure:gpt-4.1')).toMatchObject({ input: 2, output: 8 });
  expect(priceFor('ollama:llama-whatever')).toBeNull();
  expect(priceFor('ollama:llama-whatever', { input: 1, output: 2 })).toEqual({ input: 1, output: 2, cached: undefined });
  // 1M input of which 400k cached, 100k output on Haiku 5.5: 600k*0.1 + 400k*0.01 + 100k*0.5 per M
  expect(costOf(priceFor('claude-haiku-5-5'), { inputTokens: 1_000_000, outputTokens: 100_000, cachedTokens: 400_000 })).toBeCloseTo(0.06 + 0.004 + 0.05);
  expect(costOf(null, { inputTokens: 1, outputTokens: 1 })).toBeNull();
});

test('turns: each model call with the tools it ran, tokens, cost and time; compaction is marked', () => {
  const t = turns([
    ev({ type: 'user', text: 'go' }),
    ev({ type: 'tool', callId: 'a', name: 'mastra_workspace_execute_command', args: {} }),
    ev({ type: 'tool_result', callId: 'a', ok: true, summary: '' }),
    ev({ type: 'usage', inputTokens: 1000, outputTokens: 100, step: 1, model: 'anthropic:claude-haiku-5-5', ms: 1200 }),
    ev({ type: 'compaction', before: 41, after: 9, folded: 32 }),
    ev({ type: 'tool', callId: 'b', name: 'browser_click', args: {} }),
    ev({ type: 'tool_result', callId: 'b', ok: false, summary: 'no such element' }),
    ev({ type: 'text', delta: 'Done.' }),
    ev({ type: 'usage', inputTokens: 500, outputTokens: 50, step: 2, model: 'mystery:model' }),
  ], (m) => priceFor(m ?? undefined));
  expect(t).toHaveLength(2);
  expect(t[0]).toMatchObject({ n: 1, ms: 1200, tools: [{ name: 'execute_command', ok: true }] });
  expect(t[0].cost).toBeCloseTo((1000 * 0.1 + 100 * 0.5) / 1e6);
  expect(t[1]).toMatchObject({ n: 2, cost: null, text: 'Done.', compacted: { before: 41, after: 9 }, tools: [{ name: 'browser.click', ok: false }] });
});

test('rollup: totals, per day, model, tool, session and person', () => {
  const price = (m: string | null) => priceFor(m ?? undefined);
  const a = turns([ev({ type: 'tool', callId: 'x', name: 'browser_click', args: {} }), ev({ type: 'tool_result', callId: 'x', ok: false, summary: '' }),
    ev({ type: 'usage', inputTokens: 1_000_000, outputTokens: 0, step: 1, model: 'claude-haiku-5-5', ms: 100 }, '2026-12-01T10:00:00Z')], price);
  const b = turns([ev({ type: 'usage', inputTokens: 0, outputTokens: 1_000_000, step: 1, model: 'claude-haiku-5-5', ms: 300 }, '2026-12-02T10:00:00Z')], price);
  const r = rollup([{ sessionId: 's1', title: 'A', userName: 'Ana', turns: a }, { sessionId: 's2', title: 'B', userName: 'Tom', turns: b }]);
  expect(r.total).toMatchObject({ turns: 2, sessions: 2, inputTokens: 1_000_000, outputTokens: 1_000_000, toolCalls: 1, toolErrors: 1, unpriced: 0, p50ms: 300 });
  expect(r.total.cost).toBeCloseTo(0.6);
  expect(r.days.map((d) => d.day)).toEqual(['2026-12-01', '2026-12-02']);
  expect(r.models).toMatchObject([{ model: 'claude-haiku-5-5', turns: 2 }]);
  expect(r.tools).toEqual([{ name: 'browser.click', calls: 1, errors: 1 }]);
  expect(r.sessions[0]).toMatchObject({ sessionId: 's2' }); // most expensive first
  expect(r.people.map((p) => p.person)).toEqual(['Tom', 'Ana']);
});

test('agent trace: thinking, actions with durations, questions with the wait, and the time split', async () => {
  const { agentStats } = await import('@/lib/observe');
  const at = (s: number) => new Date(Date.UTC(2026, 11, 2, 10, 0, s)).toISOString();
  const evs = [
    ev({ type: 'user', text: 'Find the bill' }, at(0)),
    ev({ type: 'status', status: 'running' }, at(0)),
    ev({ type: 'thinking', delta: 'Billing is under ' }, at(1)),
    ev({ type: 'thinking', delta: 'Cost Explorer.' }, at(1)),
    ev({ type: 'tool', callId: 'a', name: 'browser_open', args: { url: 'https://aws' } }, at(4)),
    ev({ type: 'tool_result', callId: 'a', ok: true, summary: '{"ok":true}' }, at(6)),
    ev({ type: 'usage', inputTokens: 10, outputTokens: 5, step: 1 }, at(6)),
    ev({ type: 'tool', callId: 'q', name: 'ask_user', args: { question: 'Root email?' } }, at(8)),
    ev({ type: 'ask_user', callId: 'q', question: 'Root email?' }, at(8)),
    ev({ type: 'tool_result', callId: 'q', ok: true, summary: '{"answer":"me@x.io"}' }, at(38)),
    ev({ type: 'usage', inputTokens: 10, outputTokens: 5, step: 2 }, at(39)),
    ev({ type: 'status', status: 'idle' }, at(40)),
  ];
  const ts = turns(evs, () => null);
  expect(ts[0]).toMatchObject({ thinking: 'Billing is under Cost Explorer.', modelMs: 4000, toolMs: 2000, waitMs: 0 });
  expect(ts[0].actions[0]).toMatchObject({ name: 'browser.open', ok: true, ms: 2000 });
  expect(ts[1].actions[0]).toMatchObject({ name: 'ask_user', question: 'Root email?', answer: 'me@x.io', ms: 30000 });
  expect(ts[1]).toMatchObject({ modelMs: 2000, waitMs: 30000, toolMs: 1000 });
  const a = agentStats(evs, ts);
  expect(a).toMatchObject({ finished: 1, ended: 1, turnsPerRun: 2, questions: 1, medianWaitMs: 30000, waitMs: 30000, loops: 0, thinkingTurns: 1 });
  expect(a.runs).toEqual([{ n: 1, at: at(0), task: 'Find the bill', outcome: 'finished', turns: 2 }]);
});

test('agent trace: the same action three times in a row is a loop', async () => {
  const { agentStats } = await import('@/lib/observe');
  const click = (i: number) => [ev({ type: 'tool', callId: `c${i}`, name: 'browser_click', args: { ref: 'e16' } }), ev({ type: 'tool_result', callId: `c${i}`, ok: false, summary: 'x' }), ev({ type: 'usage', inputTokens: 1, outputTokens: 1, step: i })];
  const evs = [ev({ type: 'user', text: 'go' }), ...[1, 2, 3, 4].flatMap(click), ev({ type: 'status', status: 'error' })];
  const a = agentStats(evs, turns(evs, () => null));
  expect(a).toMatchObject({ loops: 1, failed: 4, actions: 4 });
  expect(a.runs[0].outcome).toBe('failed');
});
