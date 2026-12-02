import { afterAll, describe, expect, it, vi } from 'vitest';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';


// A scripted model: run a shell command, take a screenshot, then finish.
const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } };
const calls = [
  [{ type: 'tool-call', toolCallId: 't1', toolName: 'run_command', input: JSON.stringify({ command: 'echo ok' }) }],
  [{ type: 'tool-call', toolCallId: 't2', toolName: 'mastra_workspace_computer_screenshot', input: '{}' }],
  [{ type: 'text-start', id: 'x' }, { type: 'text-delta', id: 'x', delta: 'Done: printed ok.' }, { type: 'text-end', id: 'x' }],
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
  return {
    resolveModel: async (role: string) => {
      if (role === 'embedder') throw new HttpError(400, 'no model configured for embedder');
      return { config: { id: 'mock', contextWindow: 1_000_000 }, model };
    },
  };
});

import { createSession, killSession, listSessions } from '@/lib/sessions';
import { startRun } from '@/lib/runs';

afterAll(async () => { for (const s of listSessions()) await killSession(s.id); }, 60_000);

describe.skipIf(!process.env.DOCKER_TESTS)('agent run on a real desktop (scripted model)', () => {
  it('runs shell and screen tools through Mastra and ends idle', async () => {
    const s = await createSession({ title: 'agent smoke' });
    await startRun(s.id, 'open the terminal and run echo ok');
    for (let i = 0; i < 300 && s.status !== 'idle' && s.status !== 'error'; i++) await new Promise((r) => setTimeout(r, 100));
    const ev = s.events.since(0);
    const errors = ev.filter((e) => e.type === 'error');
    expect(errors).toEqual([]);
    expect(s.status).toBe('idle');
    const shell = ev.find((e) => e.type === 'tool_result' && e.callId === 't1');
    expect(shell).toMatchObject({ ok: true });
    expect((shell as { summary: string }).summary).toContain('ok');
    const shot = ev.find((e) => e.type === 'tool_result' && e.callId === 't2') as { screenshotId?: string } | undefined;
    expect(shot?.screenshotId).toBeTruthy();
    expect(s.screenshots.get(shot!.screenshotId!)!.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    expect(ev.some((e) => e.type === 'text' && e.delta.includes('Done'))).toBe(true);

    // Mastra traced the run under this session: 3 steps, the two tools with exact timings, and no screenshot stored.
    const { loadSpans, fromSpans } = await import('@/lib/trace');
    let spans: Awaited<ReturnType<typeof loadSpans>> = [];
    for (let i = 0; i < 50 && !spans.some((x) => x.spanType === 'agent_run' && x.endedAt); i++) { await new Promise((r) => setTimeout(r, 200)); spans = await loadSpans(s.id); }
    const trace = fromSpans(spans, ev, () => null);
    expect(trace.runs).toHaveLength(1);
    expect(trace.runs[0].outcome).toBe('finished');
    expect(trace.runs[0].steps).toHaveLength(3);
    expect(trace.runs[0].steps.flatMap((x) => x.tools.map((t) => t.name))).toEqual(['run_command', 'mastra_workspace_computer_screenshot']);
    expect(trace.runs[0].steps[0].tools[0].ms).toBeGreaterThan(0);
    expect(JSON.stringify(spans)).not.toMatch(/iVBORw0KGgo|"type":"processor_run"/); // no PNG data, no prompt copies
  }, 120_000);
});
