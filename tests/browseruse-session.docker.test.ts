import { afterAll, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';

process.env.BROWSERUSE_CONTAINER = 'desk-browseruse-test'; // never the live app's container
afterAll(() => { try { execFileSync('docker', ['rm', '-f', 'desk-browseruse-test']); } catch { /* already gone */ } });
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';

// A browser-only task on the local Browser Use server (a real container), with a scripted model: DeskAuto's own
// browser tools drive the session's Chromium, and browser_use reaches the container's browser-use agent (which
// refuses the scripted model by name, so no model key or cost is involved).
vi.mock('@/lib/integrations', async () => {
  const real = await vi.importActual<typeof import('@/lib/integrations')>('@/lib/integrations');
  return { ...real, browserAccount: async () => ({ id: 'bu1', name: 'Browser Use', provider: 'browseruse-local', spec: { provider: 'browseruse-local' }, viewport: { width: 1366, height: 768 } }) };
});
const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } };
const page = 'data:text/html,<title>Size</title><script>document.title=innerWidth+"x"+innerHeight</script>';
const calls = [
  [{ type: 'tool-call', toolCallId: 'p1', toolName: 'browser_open', input: JSON.stringify({ url: page }) }],
  [{ type: 'tool-call', toolCallId: 'p2', toolName: 'browser_use', input: JSON.stringify({ task: 'Read the page title', maxSteps: 2 }) }],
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
      return { config: { id: 'mock', provider: 'mock', model: 'scripted', contextWindow: 1_000_000 }, model, creds: { apiKey: 'not-a-key' } };
    },
  };
});

import { createSession, getSession } from '@/lib/sessions';
import { startRun } from '@/lib/runs';
import { browserUseServer } from '@/lib/sandbox/browseruse-server';

describe.skipIf(!process.env.DOCKER_TESTS)('browser-only task on the local Browser Use server', () => {
  it('drives its own Chromium at the window size, reaches browser-use, and closes the browser when done', async () => {
    const { api } = await browserUseServer(); // builds the image the first time
    const s = await createSession({ userId: 'u1', title: 'bu task', kind: 'browser' });
    const ev = () => s.events.since(0);
    await startRun(s.id, 'open it');
    for (let i = 0; i < 1200 && getSession(s.id); i++) await new Promise((r) => setTimeout(r, 100));
    expect(ev().filter((e) => e.type === 'error')).toEqual([]);
    expect(ev().find((e) => e.type === 'tool_result' && e.callId === 'p1')).toMatchObject({ ok: true, summary: expect.stringContaining('1366x768') });
    expect(JSON.stringify(ev().find((e) => e.type === 'tool_result' && e.callId === 'p2'))).toContain('cannot use mock models');
    expect(JSON.stringify(ev())).not.toContain('not-a-key');
    expect(getSession(s.id)).toBeUndefined(); // the session closed itself
    expect(await (await fetch(`${api}/health`)).json()).toMatchObject({ ok: true, browsers: 0 }); // its browser is gone, the server stays
  }, 900_000);
});
