import { afterEach, describe, expect, it, vi } from 'vitest';
import { assemblePrompt } from '@/lib/prompts';
import { BASE_PROMPT, BROWSER_PROMPT } from '@/lib/prompt-base';

describe('browser-only sessions', () => {
  const env = { ...process.env };
  afterEach(() => { process.env = { ...env }; });

  it('use the browser prompt instead of the desktop one', () => {
    const p = assemblePrompt({ kind: 'browser' });
    expect(p.startsWith(BROWSER_PROMPT)).toBe(true);
    expect(p).not.toContain(BASE_PROMPT);
    expect(assemblePrompt({}).startsWith(BASE_PROMPT)).toBe(true);
  });

  it('cannot start until a Cloudflare browser integration exists', async () => {
    const { createSession } = await import('@/lib/sessions');
    await expect(createSession({ userId: 'u1', kind: 'browser' })).rejects.toMatchObject({ status: 400 });
  });

  it('Cloudflare browsers are integrations: validated, several allowed, the token sealed, chosen by id', async () => {
    const { saveIntegration, browserAccount, viewIntegration, integrationTools } = await import('@/lib/integrations');
    const acct = 'a'.repeat(32);
    await expect(saveIntegration({ kind: 'browser', name: 'Bad', config: { provider: 'cloudflare', accountId: 'nope' }, secrets: { apiKey: 't' } })).rejects.toMatchObject({ status: 400 });
    await expect(saveIntegration({ kind: 'browser', name: 'No token', config: { provider: 'cloudflare', accountId: acct } })).rejects.toMatchObject({ status: 400 });
    const one = await saveIntegration({ kind: 'browser', name: 'CF main', config: { provider: 'cloudflare', accountId: acct }, secrets: { apiKey: 'tok-main' } });
    const two = await saveIntegration({ kind: 'browser', name: 'CF client', config: { provider: 'cloudflare', accountId: 'b'.repeat(32) }, secrets: { apiKey: 'tok-client' } });
    expect(await browserAccount()).toMatchObject({ id: one.id, spec: { provider: 'cloudflare', token: 'tok-main' } }); // default: the first
    expect(await browserAccount(two.id)).toMatchObject({ id: two.id, spec: { provider: 'cloudflare', accountId: 'b'.repeat(32), token: 'tok-client' } });
    expect(JSON.stringify(viewIntegration(two))).not.toContain('tok-client');
    expect(Object.keys(await integrationTools(undefined, { events: { push() {} } } as never))).toEqual([]); // a runtime, not agent tools
  });
});

describe('a browser that fails to start', () => {
  it('leaves a closed, failed session with the reason in its log, not one stuck on "starting"', async () => {
    const { saveIntegration } = await import('@/lib/integrations');
    const { createSession } = await import('@/lib/sessions');
    const { flushEvents, loadEvents, listClosed } = await import('@/lib/persist');
    await saveIntegration({ kind: 'browser', name: 'CF refused', config: { provider: 'cloudflare', accountId: 'c'.repeat(32) }, secrets: { apiKey: 'bad' } });
    const real = globalThis.fetch;
    globalThis.fetch = (async () => new Response('{"success":false,"errors":[{"message":"Authentication error"}]}', { status: 401 })) as typeof fetch;
    try {
      await expect(createSession({ userId: 'u9', title: 'web task', kind: 'browser' })).rejects.toMatchObject({ status: 502 });
    } finally { globalThis.fetch = real; }
    const row = (await listClosed('u9')).find((r) => r.title === 'web task')!;
    expect(row).toMatchObject({ status: 'error' });
    await flushEvents(row.sessionId);
    expect(JSON.stringify(await loadEvents(row.sessionId))).toContain('401: Authentication error');
  });
});

describe('browser actions run one at a time per session', () => {
  it('a slow action finishes before the next one starts, in the order they were asked for', async () => {
    const { serial } = await import('@/lib/tools/browser');
    const log: string[] = [];
    const slow = serial('s1', async () => { log.push('fill start'); await new Promise((r) => setTimeout(r, 50)); log.push('fill end'); });
    const click = serial('s1', async () => { log.push('click'); });
    const other = serial('s2', async () => { log.push('other session'); });
    await Promise.all([slow, click, other]);
    expect(log.indexOf('click')).toBeGreaterThan(log.indexOf('fill end'));
    expect(log.indexOf('other session')).toBeLessThan(log.indexOf('fill end')); // other sessions are not held up
  });
  it('a failed action does not block the ones after it', async () => {
    const { serial } = await import('@/lib/tools/browser');
    await expect(serial('s3', async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    await expect(serial('s3', async () => 'next')).resolves.toBe('next');
  });
});

describe('browser providers as integrations', () => {
  it('each provider needs its own fields; Playwright needs no key', async () => {
    const { saveIntegration, browserAccount } = await import('@/lib/integrations');
    await expect(saveIntegration({ kind: 'browser', name: 'BB', config: { provider: 'browserbase' } })).rejects.toMatchObject({ status: 400 });
    await expect(saveIntegration({ kind: 'browser', name: 'CB', config: { provider: 'cloudbrowser' } })).rejects.toMatchObject({ status: 400 });
    await expect(saveIntegration({ kind: 'browser', name: 'X', config: { provider: 'nope' as never } })).rejects.toMatchObject({ status: 400 });
    const bb = await saveIntegration({ kind: 'browser', name: 'BB', config: { provider: 'browserbase', projectId: 'p1' }, secrets: { apiKey: 'bb-key' } });
    const bu = await saveIntegration({ kind: 'browser', name: 'BU', config: { provider: 'browseruse' }, secrets: { apiKey: 'bu-key' } });
    const pw = await saveIntegration({ kind: 'browser', name: 'PW', config: { provider: 'playwright' } });
    expect(await browserAccount(bb.id)).toMatchObject({ provider: 'browserbase', spec: { provider: 'browserbase', apiKey: 'bb-key', projectId: 'p1' } });
    expect(await browserAccount(bu.id)).toMatchObject({ spec: { provider: 'browseruse', apiKey: 'bu-key' } });
    const cb = await saveIntegration({ kind: 'browser', name: 'CB', config: { provider: 'cloudbrowser' }, secrets: { apiKey: 'cb-fixture-key' } });
    expect(await browserAccount(cb.id)).toMatchObject({ spec: { provider: 'cloudbrowser', apiKey: 'cb-fixture-key' } });
    expect(await browserAccount(pw.id)).toMatchObject({ spec: { provider: 'playwright' }, viewport: { width: 1920, height: 1080 } });
    const local = await saveIntegration({ kind: 'browser', name: 'BU local', config: { provider: 'browseruse-local' } });
    expect(await browserAccount(local.id)).toMatchObject({ provider: 'browseruse-local', spec: { provider: 'browseruse-local' } });
  });
  it('browser_use sends the task and the session model to the local agent, in the browser queue', async () => {
    const { browserUseTool } = await import('@/lib/tools/browser-use');
    const sent: { url: string; body: Record<string, unknown> }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ result: 'Example Domain', success: true, steps: 3, errors: [] }));
    }));
    const session = { id: 's-bu', cloud: { agentUrl: 'http://127.0.0.1:8100/browsers/b1/run', get: async () => ({}) } } as never;
    const tool = browserUseTool(session, { provider: 'anthropic', model: 'claude-haiku-5-5', apiKey: 'k' });
    const out = await tool.execute!({ task: 'Find the heading' } as never, {} as never);
    expect(out).toMatchObject({ result: 'Example Domain', success: true });
    expect(sent[0]).toMatchObject({ url: 'http://127.0.0.1:8100/browsers/b1/run', body: { task: 'Find the heading', maxSteps: 30, llm: { provider: 'anthropic', model: 'claude-haiku-5-5', apiKey: 'k' } } });
    const none = browserUseTool({ id: 's2' } as never, {});
    expect(await none.execute!({ task: 'abc' } as never, {} as never)).toMatchObject({ error: expect.stringContaining('Browser Use (local)') });
    vi.unstubAllGlobals();
  });
  it('E2B desktops are integrations too, kept out of the agent tools', async () => {
    const { saveIntegration, desktopAccount, integrationTools } = await import('@/lib/integrations');
    await expect(saveIntegration({ kind: 'desktop', name: 'E2B', config: { provider: 'e2b' } })).rejects.toMatchObject({ status: 400 });
    const d = await saveIntegration({ kind: 'desktop', name: 'E2B', config: { provider: 'e2b' }, secrets: { apiKey: 'e2b-key' } });
    expect(await desktopAccount(d.id)).toMatchObject({ provider: 'e2b', apiKey: 'e2b-key' });
    expect(Object.keys(await integrationTools(undefined, { events: { push() {} } } as never))).toEqual([]);
  });
});
