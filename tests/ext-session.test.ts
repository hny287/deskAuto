import { afterEach, describe, expect, it, vi } from 'vitest';

const handlers: Record<string, () => void> = {};
const browser = { connected: true, isConnected: () => browser.connected, close: vi.fn(async () => {}), newBrowserCDPSession: vi.fn(), contexts: () => [], on: (ev: string, fn: () => void) => { handlers[ev] = fn; } };
vi.mock('playwright-core', () => ({ chromium: { connectOverCDP: vi.fn(async () => browser) } }));

const { chromeTab, createSession, getSession, killSession, listSessions } = await import('@/lib/sessions');
const g = globalThis as { __ext?: { connect: (u: string, s: string) => string; reason: (s: string) => string | undefined; tabs?: (u: string) => { shareId: string; title: string; url: string }[] } };

afterEach(async () => { for (const s of listSessions()) await killSession(s.id); delete g.__ext; browser.connected = true; });

describe('a session in Your Chrome', () => {
  it('browserId ext:<id> starts it with no browser integration and no viewport', async () => {
    g.__ext = { connect: vi.fn(() => 'ws://127.0.0.1:1/ext/cdp/s'), reason: () => undefined };
    const s = await createSession({ userId: 'u1', kind: 'browser', browserId: 'ext:share-1', title: 't' });
    expect(g.__ext.connect).toHaveBeenCalledWith('u1', 'share-1');
    expect(s.cloud).toBeDefined();
    expect(s.viewport).toBeUndefined(); // never resize the person's own tab
    expect(s.browserId).toBe('ext:share-1');
  });

  it('needs a signed-in person', async () => {
    g.__ext = { connect: vi.fn(() => 'ws://x'), reason: () => undefined };
    await expect(createSession({ kind: 'browser', browserId: 'ext:share-1' })).rejects.toMatchObject({ status: 400, message: 'Sign in to use your Chrome.' });
  });

  it('a tab that goes away stops the task with the reason', async () => {
    g.__ext = { connect: vi.fn(() => 'ws://x'), reason: () => 'Your Chrome went away.' };
    const s = await createSession({ userId: 'u1', kind: 'browser', browserId: 'ext:share-1' });
    browser.connected = false;
    handlers.disconnected();
    await vi.waitFor(() => expect(getSession(s.id)).toBeUndefined());
    expect(s.events.since(0)).toContainEqual(expect.objectContaining({ type: 'error', message: 'Your Chrome went away.' }));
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

  it('stays open when its task ends, with the tab released for the next one', async () => {
    g.__ext = { connect: vi.fn(() => 'ws://x'), reason: () => undefined, tabs: () => [] };
    const { endOfTask } = await import('@/lib/runs');
    const s = await createSession({ userId: 'u1', kind: 'browser', browserId: 'ext:share-9' });
    await endOfTask(s);
    expect(getSession(s.id)).toBe(s); // still open: a follow-up continues it
  });
});
