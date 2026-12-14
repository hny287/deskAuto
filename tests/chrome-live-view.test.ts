import { describe, expect, it, vi } from 'vitest';

// A Your Chrome session's live view must never screenshot the person's own tab (a background tab hangs the capture
// and every agent command queued behind it). Playwright is mocked: any screenshot would fail this test.
const screenshot = vi.fn(async () => Buffer.from('x'));
const browser = { isConnected: () => true, close: vi.fn(async () => {}), newBrowserCDPSession: vi.fn(), on: () => {},
  contexts: () => [{ pages: () => [{ screenshot, isClosed: () => false, url: () => 'https://www.linkedin.com/feed/' }] }] };
vi.mock('playwright-core', () => ({ chromium: { connectOverCDP: vi.fn(async () => browser) } }));
vi.mock('@/lib/auth', async (orig) => ({ ...(await orig<typeof import('@/lib/auth')>()), requireUser: async () => ({ id: 'lv1', role: 'member' }) }));

const { createSession } = await import('@/lib/sessions');
const { GET } = await import('@/app/api/sessions/[id]/page/route.app');
const { BUILTIN_SKILLS } = await import('@/lib/skills/builtins');
(globalThis as { __ext?: unknown }).__ext = { connect: () => 'ws://x', reason: () => undefined, tabs: () => [{ shareId: 'share-1', title: 't', url: 'u' }] };

describe('Your Chrome live view', () => {
  it('answers at once that the work is in the person’s own tab, without a screenshot', async () => {
    const s = await createSession({ userId: 'lv1', kind: 'browser', browserId: 'ext:share-1' });
    const r = await GET(new Request('http://x'), { params: Promise.resolve({ id: s.id }) });
    expect(r.status).toBe(204);
    expect(r.headers.get('x-your-chrome')).toBe('1');
    expect(screenshot).not.toHaveBeenCalled();
  });

  it('the chrome-use skill tells the agent to read, not screenshot, a tab that may be in the background', () => {
    const body = BUILTIN_SKILLS.find((x) => x.name === 'chrome-use')!.body;
    expect(body).toMatch(/background/);
    expect(body).toMatch(/browser_screenshot/);
  });
});
