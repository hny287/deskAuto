import { expect, test } from 'vitest';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { seal, unseal } from '@/lib/store';

test('seal round-trips and hides plaintext', () => {
  process.env.APP_SECRET = 'x'.repeat(32);
  const s = seal('sk-123');
  expect(s.startsWith('enc:v2:')).toBe(true); // scrypt-derived key
  expect(s).not.toContain('sk-123');
  expect(unseal(s)).toBe('sk-123');
});

test('unseal returns null when APP_SECRET changed', () => {
  process.env.APP_SECRET = 'a'.repeat(32);
  const s = seal('v');
  process.env.APP_SECRET = 'b'.repeat(32);
  expect(unseal(s)).toBeNull();
});

test('unseal returns null for unprefixed values', () => {
  process.env.APP_SECRET = 'x'.repeat(32);
  expect(unseal('plain')).toBeNull();
});


/** The first release's format: key = sha256('cua/' + APP_SECRET). */
const sealV1 = (plain: string, secret: string) => {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', createHash('sha256').update(`cua/${secret}`).digest(), iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return 'enc:v1:' + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
};

test('values sealed by the first release still open', () => {
  process.env.APP_SECRET = 'x'.repeat(32);
  expect(unseal(sealV1('old-key', 'x'.repeat(32)))).toBe('old-key');
});

test('the database re-seals first-release values with the new key derivation', async () => {
  process.env.APP_SECRET = 'x'.repeat(32);
  const { db, upgradeSealed } = await import('@/lib/db');
  const k = await db();
  await k.insertInto('secrets').values({ name: 'old', value: sealV1('pw', 'x'.repeat(32)) }).execute();
  await k.insertInto('model_configs').values({ id: 'm-old', name: 'n', provider: 'openai', model: 'gpt', context_window: 1, credentials: JSON.stringify({ apiKey: sealV1('sk-1', 'x'.repeat(32)) }) }).execute();
  await k.insertInto('integrations').values({ id: 'i-old', kind: 'search', name: 'w', slug: 'w-old', config: '{}', secrets: sealV1('{"apiKey":"t"}', 'x'.repeat(32)) }).execute();
  await upgradeSealed(k);
  const secret = (await k.selectFrom('secrets').select('value').where('name', '=', 'old').executeTakeFirstOrThrow()).value;
  const cred = (await k.selectFrom('model_configs').select('credentials').where('id', '=', 'm-old').executeTakeFirstOrThrow()).credentials.apiKey;
  const integ = (await k.selectFrom('integrations').select('secrets').where('id', '=', 'i-old').executeTakeFirstOrThrow()).secrets;
  for (const [v, plain] of [[secret, 'pw'], [cred, 'sk-1'], [integ, '{"apiKey":"t"}']]) {
    expect(v.startsWith('enc:v2:')).toBe(true);
    expect(unseal(v)).toBe(plain);
  }
});
