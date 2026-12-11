import { afterEach, describe, expect, it, vi } from 'vitest';

const connect = vi.fn();
vi.mock('playwright-core', () => ({ chromium: { connectOverCDP: (...a: unknown[]) => connect(...a) } }));
const { CloudBrowser, cloudflareError } = await import('@/lib/sandbox/cloud-browser');

const acct = { accountId: 'a'.repeat(32), token: 'tok-secret' };
const res = (status: number, body: unknown) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
afterEach(() => { vi.unstubAllGlobals(); connect.mockReset(); });

describe('Cloudflare Browser Run session (REST create, CDP connect, DELETE)', () => {
  it("passes on Cloudflare's own reason for a refused token, with the fix", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => res(401, { success: false, errors: [{ code: 10000, message: 'Authentication error' }] })));
    const err = await new CloudBrowser(acct).get().catch((e: Error) => e.message);
    expect(err).toContain('401: Authentication error');
    expect(err).toContain('Account → Browser Rendering → Edit');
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
