import { afterAll, describe, expect, it, vi } from 'vitest';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';

const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } };
const tool = (id: string, name: string, input: unknown) => [{ type: 'tool-call', toolCallId: id, toolName: name, input: JSON.stringify(input) }];
const calls = [
  tool('t1', 'type_secret', { name: 'pw' }),
  tool('k1', 'mastra_workspace_computer_press_key', { key: 'Enter' }),
  tool('s1', 'mastra_workspace_computer_screenshot', {}),
  [{ type: 'text-start', id: 'x' }, { type: 'text-delta', id: 'x', delta: 'Logged in.' }, { type: 'text-end', id: 'x' }],
];
let n = 0;
const model = new MockLanguageModelV4({
  doStream: async () => {
    const parts = calls[Math.min(n++, calls.length - 1)];
    const reason = parts[0].type === 'tool-call' ? 'tool-calls' : 'stop';
    return { stream: simulateReadableStream({ chunks: [{ type: 'stream-start', warnings: [] }, ...parts, { type: 'finish', finishReason: { unified: reason, raw: reason }, usage }] as never[] }) };
  },
});
vi.mock('@/lib/providers/configs', async () => {
  const { HttpError } = await import('@/lib/http');
  return { resolveModel: async (role: string) => { if (role === 'embedder') throw new HttpError(400, 'none'); return { config: { id: 'mock', contextWindow: 1_000_000 }, model }; } };
});

import { putSecret } from '@/lib/secrets';
import { createSession, killSession, listSessions } from '@/lib/sessions';
import { startRun } from '@/lib/runs';
import { flushEvents, loadEvents } from '@/lib/persist';

afterAll(async () => { for (const s of listSessions()) await killSession(s.id); }, 60_000);

describe.skipIf(!process.env.DOCKER_TESTS)('type_secret on a real desktop (scripted model)', () => {
  it('never lets the secret reach the log, storage or the model, and withholds the next screenshot', async () => {
    await putSecret('u1', 'pw', 'hunter2');
    const s = await createSession({ userId: 'u1', title: 'secret smoke' });
    await startRun(s.id, 'log in');
    for (let i = 0; i < 300 && s.status !== 'idle' && s.status !== 'error'; i++) await new Promise((r) => setTimeout(r, 100));
    expect(s.status).toBe('idle');
    await flushEvents(s.id);
    const events = s.events.since(0);
    expect(JSON.stringify(events)).not.toContain('hunter2');
    expect(JSON.stringify(await loadEvents(s.id))).not.toContain('hunter2');
    for (const c of model.doStreamCalls) expect(JSON.stringify(c.prompt)).not.toContain('hunter2');
    expect(events.find((e) => e.type === 'tool_result' && e.callId === 'k1')).toMatchObject({ summary: '[screenshot withheld after type_secret]' });
    expect((events.find((e) => e.type === 'tool_result' && e.callId === 'k1') as { screenshotId?: string }).screenshotId).toBeUndefined();
    const last = JSON.stringify(model.doStreamCalls.at(-1)!.prompt);
    expect(last).toContain('[screenshot withheld after type_secret]');
    expect((events.find((e) => e.type === 'tool_result' && e.callId === 's1') as { screenshotId?: string }).screenshotId).toBeTruthy(); // later screens are normal again
  }, 120_000);
});
