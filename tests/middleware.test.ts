import { afterEach, expect, test } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '@/middleware';

const req = (auth?: string) =>
  new NextRequest('http://127.0.0.1:3000/', { headers: auth ? { authorization: auth } : {} });
const basic = (pw: string) => 'Basic ' + Buffer.from(`any:${pw}`).toString('base64');
const passed = (r: Response) => r.headers.get('x-middleware-next') === '1';

afterEach(() => { delete process.env.APP_PASSWORD; });

test('401 without basic auth when APP_PASSWORD set', async () => {
  process.env.APP_PASSWORD = 'pw';
  const r = await middleware(req());
  expect(r.status).toBe(401);
  expect(r.headers.get('www-authenticate')).toBe('Basic realm="cua"');
  expect((await middleware(req(basic('wrong')))).status).toBe(401);
});

test('passes with correct password', async () => {
  process.env.APP_PASSWORD = 'pw';
  expect(passed(await middleware(req(basic('pw'))))).toBe(true);
});

test('passes everything when APP_PASSWORD unset', async () => {
  expect(passed(await middleware(req()))).toBe(true);
});

test('malformed base64 -> 401, scheme is case-insensitive', async () => {
  process.env.APP_PASSWORD = 'pw';
  expect((await middleware(req('Basic !!!not-base64'))).status).toBe(401);
  expect(passed(await middleware(req(basic('pw').replace('Basic', 'basic'))))).toBe(true);
});

test('credential without colon -> 401', async () => {
  process.env.APP_PASSWORD = 'pw';
  expect((await middleware(req('Basic ' + Buffer.from('pw').toString('base64')))).status).toBe(401);
});
