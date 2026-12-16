import { describe, expect, it } from 'vitest';

describe('API keys for MCP', () => {
  it('a key is shown once, stored as a hash, acts as its owner, and stops working when revoked or the owner is disabled', async () => {
    const { db } = await import('@/lib/db');
    const { createKey, listKeys, revokeKey, userForKey } = await import('@/lib/api-keys');
    const k = await db();
    await k.insertInto('users').values({ id: 'mk1', email: 'mk1@x.io', name: 'Key Owner', role: 'member', password_hash: 'x' }).execute();
    const { key, apiKey } = await createKey('mk1', 'Claude Desktop');
    expect(key).toMatch(/^dka_[\w-]{40,}$/);
    const stored = await k.selectFrom('api_keys').selectAll().where('id', '=', apiKey.id).executeTakeFirstOrThrow();
    expect(JSON.stringify(stored)).not.toContain(key.slice(4)); // only the hash and a short prefix
    expect(await listKeys('mk1')).toMatchObject([{ name: 'Claude Desktop', prefix: apiKey.prefix }]);
    expect(await userForKey(key)).toMatchObject({ id: 'mk1', email: 'mk1@x.io' });
    expect(await userForKey(`${key}x`)).toBeNull();
    expect(await userForKey('Bearer nonsense')).toBeNull();
    await k.updateTable('users').set({ disabled: true }).where('id', '=', 'mk1').execute();
    expect(await userForKey(key)).toBeNull();
    await k.updateTable('users').set({ disabled: false }).where('id', '=', 'mk1').execute();
    await expect(revokeKey('someone-else', apiKey.id)).rejects.toMatchObject({ status: 404 });
    await revokeKey('mk1', apiKey.id);
    expect(await userForKey(key)).toBeNull();
    await expect(createKey('mk1', '  ')).rejects.toMatchObject({ status: 400 });
  });

  it('revoking a key tells the Chrome extension relay, so its socket closes at once', async () => {
    const { createHash } = await import('node:crypto');
    const { db } = await import('@/lib/db');
    const { createKey, revokeKey } = await import('@/lib/api-keys');
    await (await db()).insertInto('users').values({ id: 'mk2', email: 'mk2@x.io', name: 'Ext Owner', role: 'member', password_hash: 'x' }).execute();
    const { key, apiKey } = await createKey('mk2', 'Chrome extension');
    const revoked: string[] = [];
    (globalThis as { __ext?: unknown }).__ext = { revoked: (h: string) => revoked.push(h) };
    try {
      await revokeKey('mk2', apiKey.id);
    } finally { delete (globalThis as { __ext?: unknown }).__ext; }
    expect(revoked).toEqual([createHash('sha256').update(key).digest('hex')]);
  });
});
