import { afterEach, describe, expect, it, vi } from 'vitest';

const connect = vi.fn();
vi.mock('playwright-core', () => ({ chromium: { connectOverCDP: (...a: unknown[]) => connect(...a) } }));
vi.mock('@/lib/sandbox/browseruse-server', () => ({ browserUseServer: async () => ({ api: 'http://127.0.0.1:8100', hostPort: (p: number) => p + 30000 }) }));
const { CloudBrowser, cloudflareError } = await import('@/lib/sandbox/cloud-browser');

const acct = { accountId: 'a'.repeat(32), token: 'tok-secret' };
const res = (status: number, body: unknown) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
afterEach(() => { vi.unstubAllGlobals(); connect.mockReset(); });

describe('Cloudflare Browser Run session (REST create, CDP connect, DELETE)', () => {
  it("passes on Cloudflare's own reason for a refused token, with the fix", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res(401, { success: false, errors: [{ code: 10000, message: 'Authentication error' }] })));
    const err = await new CloudBrowser(acct).get().catch((e: Error) => e.message);
    expect(err).toContain('401: Authentication error');
    expect(err).toContain('Browser Run → Edit');
    expect(err).not.toContain('tok-secret');
    expect(connect).not.toHaveBeenCalled();
  });

  it('creates the session over REST, connects to that session, and DELETEs it on close', async () => {
    const calls: [string, string][] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push([init.method ?? 'GET', url]);
      expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-secret');
      return init.method === 'POST' ? res(200, { sessionId: 's-123', targets: [{ id: 't1', devtoolsFrontendUrl: 'https://devtools/x' }] }) : res(200, { success: true });
    }));
    const browser = { isConnected: () => true, close: vi.fn(async () => {}), newBrowserCDPSession: vi.fn() };
    connect.mockResolvedValue(browser);
    const cb = new CloudBrowser(acct);
    await cb.get();
    expect(calls[0]).toEqual(['POST', `https://api.cloudflare.com/client/v4/accounts/${acct.accountId}/browser-run/devtools/browser?keep_alive=600000&targets=true`]);
    expect(connect.mock.calls[0][0]).toBe(`wss://api.cloudflare.com/client/v4/accounts/${acct.accountId}/browser-run/devtools/browser/s-123`);
    expect(cb.devtoolsUrl).toBe('https://devtools/x');
    await cb.destroy();
    expect(calls[1]).toEqual(['DELETE', `https://api.cloudflare.com/client/v4/accounts/${acct.accountId}/browser-run/devtools/browser/s-123`]);
    expect(browser.close).toHaveBeenCalled();
  });

  it('reads limits and other errors from the response', () => {
    expect(cloudflareError(429, '{"errors":[{"message":"Rate limited"}]}')).toContain('limit reached (429: Rate limited)');
    expect(cloudflareError(404, 'Not Found')).toBe('Cloudflare Browser Run error (404: Not Found).');
  });
});

describe('Browserbase and Browser Use sessions', () => {
  it('Browserbase: creates with the key and viewport, connects to connectUrl, embeds the live view, releases', async () => {
    const calls: [string, string, string?][] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push([init.method ?? 'GET', url, init.body as string | undefined]);
      expect((init.headers as Record<string, string>)['X-BB-API-Key']).toBe('bb-secret');
      if (url.endsWith('/debug')) return res(200, { debuggerFullscreenUrl: 'https://www.browserbase.com/devtools-fullscreen/x' });
      return init.method === 'POST' && url.endsWith('/sessions') ? res(201, { id: 'bb-1', connectUrl: 'wss://connect.browserbase.com/?signingKey=abc' }) : res(200, {});
    }));
    connect.mockResolvedValue({ isConnected: () => true, close: vi.fn(async () => {}) });
    const cb = new CloudBrowser({ provider: 'browserbase', apiKey: 'bb-secret' }, { width: 1440, height: 900 });
    await cb.get();
    expect(JSON.parse(calls[0][2]!)).toEqual({ timeout: 21600, browserSettings: { viewport: { width: 1440, height: 900 } } });
    expect(connect.mock.calls[0][0]).toBe('wss://connect.browserbase.com/?signingKey=abc');
    expect(cb.liveUrl).toBe('https://www.browserbase.com/devtools-fullscreen/x');
    await cb.destroy();
    expect(calls.at(-1)?.slice(0, 2)).toEqual(['POST', 'https://api.browserbase.com/v1/sessions/bb-1']);
    expect(JSON.parse(calls.at(-1)![2]!)).toEqual({ status: 'REQUEST_RELEASE' });
  });

  it('Browser Use: creates with the screen size, connects to cdpUrl, keeps liveUrl, stops with PATCH', async () => {
    const calls: [string, string, string?][] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push([init.method ?? 'GET', url, init.body as string | undefined]);
      expect((init.headers as Record<string, string>)['X-Browser-Use-API-Key']).toBe('bu-secret');
      return init.method === 'POST' ? res(201, { id: 'bu-1', cdpUrl: 'wss://cdp.browser-use.com/x', liveUrl: 'https://live.browser-use.com/x' }) : res(200, {});
    }));
    connect.mockResolvedValue({ isConnected: () => true, close: vi.fn(async () => {}) });
    const cb = new CloudBrowser({ provider: 'browseruse', apiKey: 'bu-secret' }, { width: 1280, height: 800 });
    await cb.get();
    expect(calls[0].slice(0, 2)).toEqual(['POST', 'https://api.browser-use.com/api/v4/browsers']);
    expect(JSON.parse(calls[0][2]!)).toEqual({ timeout: 240, browserScreenWidth: 1280, browserScreenHeight: 800 });
    expect(connect.mock.calls[0][0]).toBe('wss://cdp.browser-use.com/x');
    expect(cb.liveUrl).toBe('https://live.browser-use.com/x');
    await cb.destroy();
    expect(calls.at(-1)?.slice(0, 2)).toEqual(['PATCH', 'https://api.browser-use.com/api/v4/browsers/bu-1']);
    expect(JSON.parse(calls.at(-1)![2]!)).toEqual({ action: 'stop' });
  });

  it("passes on each provider's reason (402 credit, 429 limit) and never a key", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res(402, { detail: 'Insufficient credits' })));
    const err = await new CloudBrowser({ provider: 'browseruse', apiKey: 'bu-secret' }).get().catch((e: Error) => e.message);
    expect(err).toBe('Browser Use: no credit or spending limit reached (402: Insufficient credits).');
    vi.stubGlobal('fetch', vi.fn(async () => res(429, { message: 'Too many sessions' })));
    expect(await new CloudBrowser({ provider: 'browserbase', apiKey: 'bb' }).get().catch((e: Error) => e.message)).toContain('Browserbase limit reached (429: Too many sessions)');
  });
});

describe('Browser Use on this server', () => {
  it('opens a Chromium in the container, connects to its published DevTools port, offers the agent URL, closes it', async () => {
    const calls: [string, string, string?][] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push([init.method ?? 'GET', url, init.body as string | undefined]);
      return init.method === 'POST' ? res(200, { id: 'b1', port: 9301 }) : res(200, { closed: true });
    }));
    const browser = { isConnected: () => true, close: vi.fn(async () => {}) };
    connect.mockResolvedValue(browser);
    const cb = new CloudBrowser({ provider: 'browseruse-local' }, { width: 1366, height: 768 });
    await cb.get();
    expect(calls[0]).toEqual(['POST', 'http://127.0.0.1:8100/browsers', JSON.stringify({ width: 1366, height: 768 })]);
    expect(connect.mock.calls[0][0]).toBe('http://127.0.0.1:39301');
    expect(cb.provider).toBe('browseruse-local');
    expect(cb.agentUrl).toBe('http://127.0.0.1:8100/browsers/b1/run');
    await cb.destroy();
    expect(calls[1].slice(0, 2)).toEqual(['DELETE', 'http://127.0.0.1:8100/browsers/b1']);
  });
});

describe('Your Chrome (the extension relay)', () => {
  type Relay = { connect: ReturnType<typeof vi.fn>; reason: ReturnType<typeof vi.fn> };
  const g = globalThis as { __ext?: Relay };
  const spec = { provider: 'extension' as const, userId: 'u1', shareId: 's1' };
  afterEach(() => { delete g.__ext; });
  const fakeBrowser = () => {
    const handlers: Record<string, () => void> = {};
    const b = { connected: true, isConnected: () => b.connected, close: vi.fn(async () => {}), newBrowserCDPSession: vi.fn(), on: (ev: string, fn: () => void) => { handlers[ev] = fn; }, lose: () => { b.connected = false; handlers.disconnected?.(); } };
    return b;
  };

  it('starting only checks the tab is shared: the agent runs in the extension, nothing connects', async () => {
    const relay = { connect: vi.fn(), reason: vi.fn(), tabs: vi.fn(() => [{ shareId: 's1', title: 't', url: 'u' }]) };
    g.__ext = relay as never;
    await new CloudBrowser(spec).start();
    expect(relay.connect).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
    g.__ext = { connect: vi.fn(), reason: vi.fn(), tabs: vi.fn(() => []) } as never;
    expect(await new CloudBrowser(spec).start().catch((e: Error) => e.message)).toBe('That Chrome tab is no longer shared.');
  });

  it('connects to the relay endpoint for that user and share', async () => {
    g.__ext = { connect: vi.fn(() => 'ws://127.0.0.1:3100/ext/cdp/secret'), reason: vi.fn() };
    connect.mockResolvedValue(fakeBrowser());
    await new CloudBrowser(spec).get();
    expect(g.__ext.connect).toHaveBeenCalledWith('u1', 's1');
    expect(connect.mock.calls[0][0]).toBe('ws://127.0.0.1:3100/ext/cdp/secret');
  });

  it("surfaces the relay's refusal as it is", async () => {
    g.__ext = { connect: vi.fn(() => { throw Object.assign(new Error('That Chrome tab is no longer shared.'), { status: 404 }); }), reason: vi.fn() };
    expect(await new CloudBrowser(spec).get().catch((e: Error) => e.message)).toBe('That Chrome tab is no longer shared.');
    expect(connect).not.toHaveBeenCalled();
  });

  it("never repeats the relay's one-time CDP URL in an error", async () => {
    g.__ext = { connect: vi.fn(() => 'ws://127.0.0.1:3100/ext/cdp/S3CRETs3cretS3CRETs3cret'), reason: vi.fn() };
    connect.mockRejectedValue(new Error('WebSocket error: ws://127.0.0.1:3100/ext/cdp/S3CRETs3cretS3CRETs3cret 404 Not Found'));
    const err = await new CloudBrowser(spec).get().catch((e: Error) => e.message);
    expect(err).toContain('Your Chrome');
    expect(err).not.toContain('S3CRET');
  });

  it('a lost tab is not replaced, and onGone hears why, once', async () => {
    g.__ext = { connect: vi.fn(() => 'ws://x/ext/cdp/s'), reason: vi.fn(() => 'You took your Chrome tab back.') };
    const b = fakeBrowser();
    connect.mockResolvedValue(b);
    const onGone = vi.fn();
    const cb = new CloudBrowser(spec, undefined, { onGone });
    await cb.get();
    b.lose();
    expect(await cb.get().catch((e: Error) => e.message)).toBe('You took your Chrome tab back.');
    expect(g.__ext.connect).toHaveBeenCalledTimes(1);
    expect(onGone).toHaveBeenCalledTimes(1);
    expect(onGone).toHaveBeenCalledWith('You took your Chrome tab back.');
  });

  it('without a recorded reason it says Your Chrome went away', async () => {
    g.__ext = { connect: vi.fn(() => 'ws://x/ext/cdp/s'), reason: vi.fn(() => undefined) };
    const b = fakeBrowser();
    connect.mockResolvedValue(b);
    const onGone = vi.fn();
    const cb = new CloudBrowser(spec, undefined, { onGone });
    await cb.get();
    b.lose();
    expect(onGone).toHaveBeenCalledWith('Your Chrome went away.');
  });

  it('letGo() lets the tab go between tasks: no onGone, and the next get() connects again', async () => {
    g.__ext = { connect: vi.fn(() => 'ws://x/ext/cdp/s'), reason: vi.fn() };
    const first = fakeBrowser();
    const second = fakeBrowser();
    connect.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const onGone = vi.fn();
    const cb = new CloudBrowser(spec, undefined, { onGone });
    await cb.get();
    await cb.letGo();
    first.lose();
    expect(onGone).not.toHaveBeenCalled();
    expect(first.close).toHaveBeenCalled();
    expect(await cb.get()).toBe(second);
    expect(g.__ext.connect).toHaveBeenCalledTimes(2);
  });

  it('destroy never sends Browser.close (that would be the person\'s browser)', async () => {
    g.__ext = { connect: vi.fn(() => 'ws://x/ext/cdp/s'), reason: vi.fn() };
    const b = fakeBrowser();
    connect.mockResolvedValue(b);
    const onGone = vi.fn();
    const cb = new CloudBrowser(spec, undefined, { onGone });
    await cb.get();
    await cb.destroy();
    expect(b.newBrowserCDPSession).not.toHaveBeenCalled();
    expect(b.close).toHaveBeenCalled(); // Playwright's disconnect, which the relay turns into a detach
    expect(onGone).not.toHaveBeenCalled(); // ending it ourselves is not the tab going away
  });
});
