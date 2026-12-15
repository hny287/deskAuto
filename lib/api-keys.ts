/**
 * API keys for connecting other platforms to DeskAuto over MCP (/api/mcp). A key acts as the person who made
 * it: their sessions, profiles and Vault. Shown once at creation; only its SHA-256 is stored, and a disabled
 * or removed person's keys stop working at once.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { db } from './db';
import { HttpError } from './http';
import type { User } from './auth';

const PREFIX = 'dka_';
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export type ApiKey = { id: string; name: string; prefix: string; createdAt: string; lastUsedAt: string | null };

export async function listKeys(userId: string): Promise<ApiKey[]> {
  const rows = await (await db()).selectFrom('api_keys').select(['id', 'name', 'prefix', 'created_at', 'last_used_at']).where('user_id', '=', userId).orderBy('created_at', 'desc').execute();
  return rows.map((r) => ({ id: r.id, name: r.name, prefix: r.prefix, createdAt: r.created_at.toISOString(), lastUsedAt: r.last_used_at?.toISOString() ?? null }));
}

/** A new key: the whole key is returned this once. */
export async function createKey(userId: string, name: unknown): Promise<{ key: string; apiKey: ApiKey }> {
  const n = typeof name === 'string' ? name.trim().slice(0, 60) : '';
  if (!n) throw new HttpError(400, 'Give the key a name, e.g. the platform that will use it.');
  const key = `${PREFIX}${randomBytes(32).toString('base64url')}`;
  const id = randomUUID();
  const prefix = `${key.slice(0, 10)}…`;
  await (await db()).insertInto('api_keys').values({ id, user_id: userId, name: n, prefix, hash: sha256(key) }).execute();
  return { key, apiKey: { id, name: n, prefix, createdAt: new Date().toISOString(), lastUsedAt: null } };
}

export async function revokeKey(userId: string, id: string): Promise<void> {
  const r = await (await db()).deleteFrom('api_keys').where('id', '=', id).where('user_id', '=', userId).returning('hash').executeTakeFirst();
  if (!r) throw new HttpError(404, 'No such key.');
  (globalThis as { __ext?: { revoked(hash: string): void } }).__ext?.revoked(r.hash); // a connected Chrome extension using it disconnects now
}

/** The person a bearer key belongs to, or null (unknown key, or the person is disabled or removed). */
export async function userForKey(key: string | null | undefined): Promise<User | null> {
  return (await keyOwner(key))?.user ?? null;
}

/** The key's id and its owner (with the sign-out version, for tokens minted from the key). */
export async function keyOwner(key: string | null | undefined): Promise<{ keyId: string; tokenVersion: number; user: User } | null> {
  if (!key?.startsWith(PREFIX) || key.length > 200) return null;
  const k = await db();
  const row = await k.selectFrom('api_keys').innerJoin('users', 'users.id', 'api_keys.user_id')
    .select(['api_keys.id as keyId', 'users.id', 'users.email', 'users.name', 'users.role', 'users.disabled', 'users.password_hash', 'users.last_seen_at', 'users.created_at', 'users.token_version'])
    .where('api_keys.hash', '=', sha256(key)).executeTakeFirst();
  if (!row || row.disabled || !row.password_hash) return null;
  void k.updateTable('api_keys').set({ last_used_at: new Date().toISOString() }).where('id', '=', row.keyId).execute().catch(() => {});
  return { keyId: row.keyId, tokenVersion: row.token_version, user: { id: row.id, email: row.email, name: row.name, role: row.role, disabled: row.disabled, invited: false, lastSeenAt: row.last_seen_at?.toISOString() ?? null, createdAt: row.created_at.toISOString() } };
}

/** Whether an API key still exists for that person (a panel token minted from it ends when it is revoked). */
export async function keyExists(keyId: string, userId: string): Promise<boolean> {
  return !!(await (await db()).selectFrom('api_keys').select('id').where('id', '=', keyId).where('user_id', '=', userId).executeTakeFirst());
}
