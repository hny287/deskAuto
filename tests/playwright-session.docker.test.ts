import { describe, expect, it, vi } from 'vitest';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';

// A browser-only task on the self-hosted Playwright server (a real container), with a scripted model.
vi.mock('@/lib/integrations', async () => {
  const real = await vi.importActual<typeof import('@/lib/integrations')>('@/lib/integrations');
  return { ...real, browserAccount: async () => ({ id: 'pw1', name: 'Playwright', provider: 'playwright', spec: { provider: 'playwright' }, viewport: { width: 1366, height: 768 } }) };
});
const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } };
const page = 'data:text/html,<title>Size</title><script>document.title=innerWidth+"x"+innerHeight</script>';
const calls = [
  [{ type: 'tool-call', toolCallId: 'p1', toolName: 'browser_open', input: JSON.stringify({ url: page }) }],
  [{ type: 'tool-call', toolCallId: 'p2', toolName: 'browser_screenshot', input: '{}' }],
  [{ type: 'text-start', id: 'x' }, { type: 'text-delta', id: 'x', delta: 'Done.' }, { type: 'text-end', id: 'x' }],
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
      return { config: { id: 'mock', provider: 'mock', model: 'scripted', contextWindow: 1_000_000 }, model };
    },
  };
});

import { createSession, getSession } from '@/lib/sessions';
import { startRun } from '@/lib/runs';
import { playwrightStatus } from '@/lib/sandbox/playwright-server';

describe.skipIf(!process.env.DOCKER_TESTS)('browser-only task on the self-hosted Playwright server', () => {
  it('gets its own browser in the shared container at the integration window size, and closes it when done', async () => {
    const s = await createSession({ userId: 'u1', title: 'pw task', kind: 'browser' });
    const ev = () => s.events.since(0);
    await startRun(s.id, 'open it');
    for (let i = 0; i < 600 && getSession(s.id); i++) await new Promise((r) => setTimeout(r, 100));
    expect(ev().filter((e) => e.type === 'error')).toEqual([]);
    expect(ev().find((e) => e.type === 'tool_result' && e.callId === 'p1')).toMatchObject({ ok: true, summary: expect.stringContaining('1366x768') });
    expect((ev().find((e) => e.type === 'tool_result' && e.callId === 'p2') as { screenshotId?: string }).screenshotId).toBeTruthy();
    expect(getSession(s.id)).toBeUndefined(); // the session closed itself
    expect(await playwrightStatus()).toMatchObject({ running: true }); // the shared server stays for the next task
  }, 300_000);
});
