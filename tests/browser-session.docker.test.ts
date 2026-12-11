import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';

// The "cloud" browser is a desktop's own Chrome reached over CDP, the same connection Cloudflare's endpoint takes.
const g = globalThis as typeof globalThis & { __cdp?: string };
vi.mock('@/lib/sandbox/cloud-browser', async () => {
  const real = await vi.importActual<typeof import('@/lib/sandbox/cloud-browser')>('@/lib/sandbox/cloud-browser');
  return { ...real, CloudBrowser: class extends real.CloudBrowser { constructor() { super({ endpoint: g.__cdp! }); } } };
});
vi.mock('@/lib/integrations', async () => {
  const real = await vi.importActual<typeof import('@/lib/integrations')>('@/lib/integrations');
  return { ...real, browserAccount: async () => ({ id: 'cf1', name: 'Cloudflare', provider: 'cloudflare', spec: { provider: 'cloudflare', accountId: 'x', token: 'y' }, viewport: { width: 1280, height: 800 } }) };
});

// A scripted model: open a page, look at it, finish.
const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } };
const page = 'data:text/html,<title>Pricing</title><h1>Plan: 42 EUR</h1>';
const calls = [
  [{ type: 'tool-call', toolCallId: 'b1', toolName: 'browser_open', input: JSON.stringify({ url: page }) }],
  [{ type: 'tool-call', toolCallId: 'b2', toolName: 'browser_screenshot', input: '{}' }],
  [{ type: 'text-start', id: 'x' }, { type: 'text-delta', id: 'x', delta: 'The plan costs 42 EUR.' }, { type: 'text-end', id: 'x' }],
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

import { DockerDesktopSandbox } from '@/lib/sandbox/docker';
import { createSession, getSession } from '@/lib/sessions';
import { startRun } from '@/lib/runs';
import { loadRun } from '@/lib/persist';

describe.skipIf(!process.env.DOCKER_TESTS)('browser-only session (CDP browser, scripted model)', () => {
  let sb: DockerDesktopSandbox;
  beforeAll(async () => {
    sb = new DockerDesktopSandbox({ sessionId: `cdp${Date.now()}` });
    await sb.start();
    g.__cdp = `http://127.0.0.1:${sb.info().cdpPort}`;
  }, 120_000);
  afterAll(async () => { await sb?.destroy(); }, 60_000);

  it('does the task in the browser with page tools only, then closes the browser and the session', async () => {
    const s = await createSession({ userId: 'u1', title: 'browser task', kind: 'browser' });
    expect(s.sandbox).toBeUndefined();
    const ev = () => s.events.since(0);
    await startRun(s.id, 'What does the plan cost?');
    for (let i = 0; i < 300 && getSession(s.id); i++) await new Promise((r) => setTimeout(r, 100));

    expect(ev().filter((e) => e.type === 'error')).toEqual([]);
    expect(ev().find((e) => e.type === 'tool_result' && e.callId === 'b1')).toMatchObject({ ok: true });
    const shot = ev().find((e) => e.type === 'tool_result' && e.callId === 'b2') as { screenshotId?: string } | undefined;
    expect(shot?.screenshotId).toBeTruthy(); // the page screenshot reached the log like a desktop screenshot
    expect(ev().some((e) => e.type === 'text' && e.delta.includes('42 EUR'))).toBe(true);

    expect(getSession(s.id)).toBeUndefined(); // finished: the session closed itself
    expect(await loadRun(s.id)).toMatchObject({ kind: 'browser', browserId: 'cf1', status: 'idle' });
    expect((await loadRun(s.id))?.closedAt).toBeTruthy();
    // and the remote browser was really ended (Browser.close), not just disconnected
    const { chromium } = await import('playwright-core');
    await expect(chromium.connectOverCDP(g.__cdp!, { timeout: 3000 })).rejects.toThrow();
  }, 120_000);
});
