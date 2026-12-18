import { beforeAll, expect, test } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '@/middleware.app';
import { COOKIE, signToken } from '../server/token.mjs';

const passed = (r: Response) => r.headers.get('x-middleware-next') === '1';
let cookie = '';
beforeAll(async () => { cookie = `${COOKIE}=${await signToken({ u: 'u1', v: 0 }, process.env.APP_SECRET!)}`; });
const at = (url: string, init: { method?: string; headers?: Record<string, string> } = {}, signedIn = true) =>
  new NextRequest(url, { method: init.method, headers: { host: new URL(url).host, ...(signedIn ? { cookie } : {}), ...init.headers } });

test('without a sign-in cookie, pages go to /login and API calls get 401', async () => {
  const page = await middleware(at('http://127.0.0.1:3100/sessions', {}, false));
  expect(page.status).toBe(307);
  expect(page.headers.get('location')).toBe('http://127.0.0.1:3100/login?next=%2Fsessions');
  const apiCall = await middleware(at('http://127.0.0.1:3100/api/sessions', {}, false));
  expect(apiCall.status).toBe(401);
});

test('sign-in, setup and invite pages and endpoints are open', async () => {
  for (const p of ['/login', '/setup', '/invite/abc', '/api/auth/login', '/api/auth/setup', '/api/auth/invite/abc']) {
    expect(passed(await middleware(at(`http://127.0.0.1:3100${p}`, {}, false))), p).toBe(true);
  }
  expect((await middleware(at('http://127.0.0.1:3100/api/auth/me', {}, false))).status).toBe(401);
});

test('the public website is open without signing in', async () => {
  for (const p of ['/welcome', '/product', '/benchmarks', '/docs', '/docs/mcp', '/get-started']) {
    expect(passed(await middleware(at(`http://127.0.0.1:3100${p}`, {}, false))), p).toBe(true);
  }
});

test('a valid cookie passes; a forged or foreign-key cookie does not', async () => {
  expect(passed(await middleware(at('http://127.0.0.1:3100/api/sessions')))).toBe(true);
  const forged = `${COOKIE}=${await signToken({ u: 'u1', v: 0 }, 'some-other-secret-value')}`;
  const r = await middleware(new NextRequest('http://127.0.0.1:3100/api/sessions', { headers: { cookie: forged } }));
  expect(r.status).toBe(401);
});

test('refuses requests for a foreign Host (DNS rebinding), even GETs and even signed in', async () => {
  expect((await middleware(at('http://evil.example/api/sessions'))).status).toBe(403);
  expect(passed(await middleware(at('http://localhost:3100/api/sessions')))).toBe(true);
});

test('refuses cross-site writes (CSRF)', async () => {
  const url = 'http://127.0.0.1:3100/api/sessions';
  expect((await middleware(at(url, { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' } }))).status).toBe(403);
  expect((await middleware(at(url, { method: 'POST', headers: { origin: 'https://evil.example' } }))).status).toBe(403);
  expect((await middleware(at(url, { method: 'DELETE', headers: { 'sec-fetch-site': 'same-site' } }))).status).toBe(403);
});

test('allows same-origin writes from the app and plain API clients', async () => {
  const url = 'http://127.0.0.1:3100/api/sessions';
  expect(passed(await middleware(at(url, { method: 'POST', headers: { 'sec-fetch-site': 'same-origin', origin: 'http://127.0.0.1:3100' } })))).toBe(true);
  expect(passed(await middleware(at(url, { method: 'POST' })))).toBe(true);
});

test('ALLOWED_HOSTS admits a reverse-proxy host name', async () => {
  process.env.ALLOWED_HOSTS = 'desk.example.com';
  try { expect(passed(await middleware(at('https://desk.example.com/api/sessions')))).toBe(true); }
  finally { delete process.env.ALLOWED_HOSTS; }
});

test("the Chrome extension's sockets are left to the relay, which checks the API key itself", async () => {
  // Next's own upgrade listener runs middleware too: a login redirect here would end the extension's socket.
  for (const p of ['/ext/connect', '/ext/cdp/abcdefghijklmnopqrstuvwx']) {
    expect(passed(await middleware(at(`http://127.0.0.1:3100${p}`, {}, false))), p).toBe(true);
  }
});

test('the login redirect keeps the query string, so the extension approval link survives sign-in', async () => {
  const r = await middleware(at('http://127.0.0.1:3100/extension/connect?redirect=x&state=y', {}, false));
  expect(r.headers.get('location')).toBe('http://127.0.0.1:3100/login?next=%2Fextension%2Fconnect%3Fredirect%3Dx%26state%3Dy');
});

test('the Chrome extension page and its download are public', async () => {
  for (const p of ['/chrome-extension', '/api/ext/download']) {
    expect(passed(await middleware(at(`http://127.0.0.1:3100${p}`, {}, false))), p).toBe(true);
  }
  expect((await middleware(at('http://127.0.0.1:3100/api/ext/tabs', {}, false))).status).toBe(401); // the rest stays private
});

test("the Mac app's socket is left to its relay, which checks the API key itself", async () => {
  expect(passed(await middleware(at('http://127.0.0.1:3100/mac/connect', {}, false)))).toBe(true);
  expect(passed(await middleware(at('http://127.0.0.1:3100/mac/other', {}, false)))).toBe(false);
});
