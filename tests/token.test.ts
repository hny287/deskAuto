import { expect, test } from 'vitest';
import { readCookie, signToken, verifyToken } from '../server/token.mjs';

test('a signed token verifies, and only with the same secret, before it expires', async () => {
  const t = await signToken({ u: 'user-1', v: 0 }, 'secret-a'.repeat(3));
  expect(await verifyToken(t, 'secret-a'.repeat(3))).toMatchObject({ u: 'user-1', v: 0 });
  expect(await verifyToken(t, 'secret-b'.repeat(3))).toBeNull();
  expect(await verifyToken(t, 'secret-a'.repeat(3), Date.now() + 31 * 24 * 3600 * 1000)).toBeNull();
});

test('tampered or malformed tokens are refused', async () => {
  const t = await signToken({ u: 'user-1', v: 0 }, 'k'.repeat(20));
  const [body, sig] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ u: 'admin', v: 0, e: 9e9 })).toString('base64url');
  expect(await verifyToken(`${forged}.${sig}`, 'k'.repeat(20))).toBeNull();
  expect(await verifyToken(body, 'k'.repeat(20))).toBeNull();
  expect(await verifyToken('garbage', 'k'.repeat(20))).toBeNull();
  expect(await verifyToken(null, 'k'.repeat(20))).toBeNull();
});

test('reads the session cookie from a Cookie header', () => {
  expect(readCookie('a=1; desk_session=abc.def; b=2')).toBe('abc.def');
  expect(readCookie('a=1')).toBeNull();
  expect(readCookie(undefined)).toBeNull();
});
