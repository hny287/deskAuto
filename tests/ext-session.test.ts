import { afterEach, describe, expect, it, vi } from 'vitest';

const handlers: Record<string, () => void> = {};
const browser = { connected: true, isConnected: () => browser.connected, close: vi.fn(async () => {}), newBrowserCDPSession: vi.fn(), contexts: () => [], on: (ev: string, fn: () => void) => { handlers[ev] = fn; } };
vi.mock('playwright-core', () => ({ chromium: { connectOverCDP: vi.fn(async () => browser) } }));

const { chromeTab, createSession, getSession, killSession, listSessions } = await import('@/lib/sessions');
const g = globalThis as { __ext?: { connect: (u: string, s: string) => string; reason: (s: string) => string | undefined; tabs?: (u: string) => { shareId: string; title: string; url: string }[] } };

afterEach(async () => { for (const s of listSessions()) await killSession(s.id); delete g.__ext; browser.connected = true; });

describe('a session in Your Chrome', () => {
  it('browserId ext:<id> starts it with no browser integration and no viewport, and connects nothing (the agent runs in the extension)', async () => {
    g.__ext = { connect: vi.fn(() => 'ws://127.0.0.1:1/ext/cdp/s'), reason: () => undefined, tabs: (u) => (u === 'u1' ? [{ shareId: 'share-1', title: 't', url: 'u' }] : []) };
    const s = await createSession({ userId: 'u1', kind: 'browser', browserId: 'ext:share-1', title: 't' });
    expect(g.__ext.connect).not.toHaveBeenCalled();
    expect(s.cloud).toBeDefined();
    expect(s.viewport).toBeUndefined(); // never resize the person's own tab
    expect(s.browserId).toBe('ext:share-1');
  });

  it('needs a signed-in person', async () => {
    g.__ext = { connect: vi.fn(() => 'ws://x'), reason: () => undefined };
    await expect(createSession({ kind: 'browser', browserId: 'ext:share-1' })).rejects.toMatchObject({ status: 400, message: 'Sign in to use your Chrome.' });
  });

  it('is refused when that tab is not shared (by this person)', async () => {
    g.__ext = { connect: vi.fn(() => 'ws://x'), reason: () => undefined, tabs: (u) => (u === 'u2' ? [{ shareId: 'share-1', title: 't', url: 'u' }] : []) };
    await expect(createSession({ userId: 'u1', kind: 'browser', browserId: 'ext:share-1' })).rejects.toMatchObject({ status: 502, message: expect.stringContaining('That Chrome tab is no longer shared.') });
  });

  it("knows the shared tab's current page, for the agent's instructions", async () => {
    g.__ext = { connect: vi.fn(() => 'ws://x'), reason: () => undefined, tabs: (u) => (u === 'u1' ? [{ shareId: 'share-1', title: 'Feed | LinkedIn', url: 'https://www.linkedin.com/feed/' }] : []) };
    const s = await createSession({ userId: 'u1', kind: 'browser', browserId: 'ext:share-1' });
    expect(chromeTab(s)).toEqual({ title: 'Feed | LinkedIn', url: 'https://www.linkedin.com/feed/' });
    s.userId = 'u2'; // never another person's tab
    expect(chromeTab(s)).toEqual({});
  });

  it('is not a Your Chrome session for a cloud browser', () => {
    expect(chromeTab({ browserId: 'cf-1', userId: 'u1' } as never)).toBeUndefined();
  });

  it('stays open and keeps the tab when its task ends; only closing the session lets go of the tab', async () => {
    const toShare = vi.fn(() => true);
    g.__ext = { connect: vi.fn(() => 'ws://x'), reason: () => undefined, tabs: () => [{ shareId: 'share-9', title: 't', url: 'u' }], toShare } as never;
    const { endOfTask } = await import('@/lib/runs');
    const s = await createSession({ userId: 'u1', kind: 'browser', browserId: 'ext:share-9' });
    await endOfTask(s);
    expect(getSession(s.id)).toBe(s); // still open: a follow-up continues it
    expect(toShare).not.toHaveBeenCalled(); // the debugger stays attached between tasks
    await killSession(s.id);
    expect(toShare).toHaveBeenCalledWith('u1', 'share-9', { type: 'detach' }); // closed: the extension lets go of the tab
  });
});

describe('when a task ends, a browser session', () => {
  it('closes only for a cloud browser (billed while open); local browsers stay open for the next message', async () => {
    const { closesAfterTask } = await import('@/lib/runs');
    const of = (provider: string) => ({ kind: 'browser', cloud: { provider } }) as never;
    expect(closesAfterTask(of('cloudflare'))).toBe(true);
    expect(closesAfterTask(of('browserbase'))).toBe(true);
    expect(closesAfterTask(of('browseruse'))).toBe(true);
    expect(closesAfterTask(of('playwright'))).toBe(false); // restarting it lost the open pages and logins, and took time
    expect(closesAfterTask(of('browseruse-local'))).toBe(false);
    expect(closesAfterTask(of('extension'))).toBe(false);
    expect(closesAfterTask({ kind: 'desktop' } as never)).toBe(false);
  });

  it("follows the browser's own setting on the Integrations page when it has one", async () => {
    const { closesAfterTask } = await import('@/lib/runs');
    expect(closesAfterTask({ kind: 'browser', cloud: { provider: 'cloudflare' }, keepOpen: true } as never)).toBe(false); // kept open, billed until closed
    expect(closesAfterTask({ kind: 'browser', cloud: { provider: 'playwright' }, keepOpen: false } as never)).toBe(true);
    expect(closesAfterTask({ kind: 'browser', cloud: { provider: 'extension' }, keepOpen: false } as never)).toBe(false); // Your Chrome is never closed for you
  });
});
