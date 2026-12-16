import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

// next/headers for currentUser(): the cookie jar and the Authorization header of the "current request".
const reqState = { cookie: undefined as string | undefined, auth: null as string | null };
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (reqState.cookie ? { value: reqState.cookie } : undefined) }),
  headers: async () => ({ get: (n: string) => (n.toLowerCase() === 'authorization' ? reqState.auth : null) }),
}));

const { db } = await import('@/lib/db');
const { createKey, revokeKey } = await import('@/lib/api-keys');
const { currentUser } = await import('@/lib/auth');
const { mintPanelToken } = await import('@/lib/panel-auth');
const { panelAllowed } = await import('@/lib/panel-scope');
const { middleware } = await import('@/middleware.app');
const { POST: panelTokenRoute } = await import('@/app/api/ext/panel-token/route.app');

async function setup(id: string) {
  await (await db()).insertInto('users').values({ id, email: `${id}@x.io`, name: `Person ${id}`, role: 'member', password_hash: 'x' }).execute();
  const { key, apiKey } = await createKey(id, 'Chrome extension');
  return { key, keyId: apiKey.id };
}
const at = (path: string, o: { method?: string; auth?: string } = {}) =>
  new NextRequest(`http://127.0.0.1:3100${path}`, { method: o.method ?? 'GET', headers: { host: '127.0.0.1:3100', ...(o.auth ? { authorization: o.auth } : {}) } });
const passed = (r: Response) => r.headers.get('x-middleware-next') === '1';

describe('panel tokens', () => {
  it('the route trades the extension key for a 12-hour token and the person’s name', async () => {
    const { key } = await setup('pa1');
    const bad = await panelTokenRoute(new Request('http://x', { method: 'POST', headers: { authorization: 'Bearer dka_nope' } }));
    expect(bad.status).toBe(401);
    const r = await panelTokenRoute(new Request('http://x', { method: 'POST', headers: { authorization: `Bearer ${key}` } }));
    expect(r.status).toBe(200);
    const j = await r.json() as { token: string; expiresAt: string; user: { name: string } };
    expect(j.user.name).toBe('Person pa1');
    const hours = (Date.parse(j.expiresAt) - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(11.9);
    expect(hours).toBeLessThan(12.1);
  });

  it('currentUser accepts it as a bearer token, never as a cookie, and not after the key is revoked', async () => {
    const { keyId } = await setup('pa2');
    const { token } = await mintPanelToken({ id: 'pa2', tokenVersion: 0 }, keyId);
    reqState.auth = `Bearer ${token}`; reqState.cookie = undefined;
    expect(await currentUser()).toMatchObject({ id: 'pa2', panel: true });
    reqState.auth = null; reqState.cookie = token;
    expect(await currentUser()).toBeNull();
    reqState.auth = `Bearer ${token}`; reqState.cookie = undefined;
    await revokeKey('pa2', keyId);
    expect(await currentUser()).toBeNull();
    reqState.auth = null;
  });

  it('only the chat’s routes are allowed', () => {
    for (const [m, p] of [['GET', '/api/sessions'], ['POST', '/api/sessions'], ['GET', '/api/sessions/abc'], ['PATCH', '/api/sessions/abc'], ['POST', '/api/sessions/abc/messages'],
      ['GET', '/api/sessions/abc/events'], ['POST', '/api/sessions/abc/stop'], ['POST', '/api/sessions/abc/reopen'], ['DELETE', '/api/sessions/abc'], ['GET', '/api/sessions/abc/screenshots/s1'], ['POST', '/api/approvals/c1'], ['GET', '/api/skills'], ['GET', '/api/ext/tabs'],
      ['GET', '/api/configs'], ['GET', '/api/prompts'], ['GET', '/api/integrations']]) { // the settings page reads what it can pick
      expect(panelAllowed(m, p), `${m} ${p}`).toBe(true);
    }
    for (const [m, p] of [['GET', '/api/keys'], ['POST', '/api/keys'], ['GET', '/api/secrets'], ['GET', '/api/users'], ['PUT', '/api/skills/s1'], ['DELETE', '/api/skills/s1'],
      ['GET', '/api/sessions/abc/prompt'], ['POST', '/api/auth/password'], ['POST', '/api/configs'], ['POST', '/api/prompts'], ['POST', '/api/integrations'],
      ['GET', '/api/integrations/i1'], ['DELETE', '/api/integrations/i1'], ['GET', '/api/configs/c1']]) {
      expect(panelAllowed(m, p), `${m} ${p}`).toBe(false);
    }
  });

  it('the middleware lets panel tokens through on those routes only, and frames /ext/panel for extensions', async () => {
    const { keyId } = await setup('pa3');
    const { token } = await mintPanelToken({ id: 'pa3', tokenVersion: 0 }, keyId);
    expect(passed(await middleware(at('/api/sessions', { auth: `Bearer ${token}` })))).toBe(true);
    const denied = await middleware(at('/api/keys', { auth: `Bearer ${token}` }));
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ error: 'The Chrome panel cannot do this.' });
    expect((await middleware(at('/api/sessions', { auth: 'Bearer forged.token' }))).status).toBe(401);
    const page = await middleware(at('/ext/panel'));
    expect(passed(page)).toBe(true);
    expect(page.headers.get('content-security-policy')).toBe('frame-ancestors chrome-extension:');
    expect(passed(await middleware(at('/api/ext/panel-token', { method: 'POST' })))).toBe(true);
  });

  it('a panel token can start only a Your Chrome session', async () => {
    const { keyId } = await setup('pa4');
    const { token } = await mintPanelToken({ id: 'pa4', tokenVersion: 0 }, keyId);
    const { POST } = await import('@/app/api/sessions/route.app');
    reqState.auth = `Bearer ${token}`;
    try {
      const r = await POST(new Request('http://x/api/sessions', { method: 'POST', body: JSON.stringify({ kind: 'desktop' }) }));
      expect(r.status).toBe(403);
      expect(await r.json()).toEqual({ error: 'The Chrome panel cannot do this.' });
    } finally { reqState.auth = null; }
  });
});
