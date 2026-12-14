/**
 * People and sign-in. Passwords are scrypt hashes; the session cookie is a signed token
 * (server/token.mjs) carrying the user id and a version, so "sign out everywhere" and
 * disabling a person take effect on their next request.
 */
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { cookies, headers } from 'next/headers';
import { sql, type Kysely, type Transaction } from 'kysely';
import { db, dbSchema, type DB, type Role } from './db';
import { HttpError } from './http';
import { COOKIE, MAX_AGE, signToken, verifyToken } from '../server/token.mjs';

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number, o: object) => Promise<Buffer>;
const PW = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const MIN_PASSWORD = 12;

export type User = { id: string; email: string; name: string; role: Role; disabled: boolean; invited: boolean; lastSeenAt: string | null; createdAt: string;
  /** signed in through the Chrome side panel's scoped token (lib/panel-auth.ts) */
  panel?: true };

const secret = () => {
  const s = process.env.APP_SECRET;
  if (!s || s.length < 16) throw new Error('APP_SECRET (>=16 chars) must be set');
  return s;
};

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('base64')}$${(await scryptAsync(pw, salt, 32, PW)).toString('base64')}`;
}

export async function verifyPassword(pw: string, stored: string | null): Promise<boolean> {
  const [kind, salt, hash] = (stored ?? '').split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const got = await scryptAsync(pw, Buffer.from(salt, 'base64'), 32, PW);
  const want = Buffer.from(hash, 'base64');
  return got.length === want.length && timingSafeEqual(got, want);
}

const checkPassword = (pw: unknown): string => {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) throw new HttpError(400, `Passwords need at least ${MIN_PASSWORD} characters.`);
  if (pw.length > 200) throw new HttpError(400, 'That password is too long.');
  return pw;
};
const checkEmail = (e: unknown): string => {
  const email = typeof e === 'string' ? e.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new HttpError(400, 'Enter a valid email address.');
  return email;
};
const checkName = (n: unknown): string => {
  const name = typeof n === 'string' ? n.trim() : '';
  if (!name || name.length > 80) throw new HttpError(400, 'Enter a name (up to 80 characters).');
  return name;
};

type Row = { id: string; email: string; name: string; role: Role; disabled: boolean; password_hash: string | null; token_version: number; invite_hash: string | null; last_seen_at: Date | null; created_at: Date };
const toUser = (r: Row): User => ({
  id: r.id, email: r.email, name: r.name, role: r.role, disabled: r.disabled, invited: !r.password_hash,
  lastSeenAt: r.last_seen_at?.toISOString() ?? null, createdAt: r.created_at.toISOString(),
});
const rows = async () => (await db()).selectFrom('users').select(['id', 'email', 'name', 'role', 'disabled', 'password_hash', 'token_version', 'invite_hash', 'last_seen_at', 'created_at']);

export const countUsers = async () => Number((await (await db()).selectFrom('users').select((e) => e.fn.countAll().as('n')).executeTakeFirstOrThrow()).n);
export const listUsers = async () => (await (await rows()).orderBy('created_at').execute()).map((r) => toUser(r as Row));
const byId = async (id: string) => (await (await rows()).where('id', '=', id).executeTakeFirst()) as Row | undefined;
const byEmail = async (email: string) => (await (await rows()).where('email', '=', email).executeTakeFirst()) as Row | undefined;

/** The cookie that signs this person in (Set-Cookie value). */
export async function sessionCookie(userId: string, version: number, secure: boolean): Promise<string> {
  const token = await signToken({ u: userId, v: version }, secret());
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE}${secure ? '; Secure' : ''}`;
}
export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
/** Secure cookies only when the browser reached us over HTTPS (directly or through a proxy). */
export const isHttps = (req: Request) => new URL(req.url).protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https';

/** Who is signed in on this request, or null. */
export async function currentUser(): Promise<User | null> {
  // The Chrome side panel signs in with a scoped bearer token (lib/panel-auth.ts); the middleware has already checked
  // the route against its allow-list. It is never accepted as the cookie.
  const bearer = /^Bearer\s+(\S+)$/i.exec((await headers()).get('authorization') ?? '')?.[1];
  const fromBearer = !!bearer && !bearer.startsWith('dka_');
  const token = fromBearer ? bearer : (await cookies()).get(COOKIE)?.value;
  const p = await verifyToken(token, process.env.APP_SECRET) as { u: string; v: number; s?: string; k?: string } | null;
  if (!p || (p.s === 'panel') !== fromBearer) return null;
  if (fromBearer) {
    const { keyExists } = await import('./api-keys');
    if (!p.k || !(await keyExists(p.k, p.u))) return null; // the extension's key was revoked
  }
  const r = await byId(p.u);
  if (!r || r.disabled || r.token_version !== p.v || !r.password_hash) return null;
  const now = Date.now();
  if (!r.last_seen_at || now - r.last_seen_at.getTime() > 60_000) {
    void (await db()).updateTable('users').set({ last_seen_at: new Date(now).toISOString() }).where('id', '=', r.id).execute().catch(() => {});
  }
  return fromBearer ? { ...toUser(r), panel: true } : toUser(r);
}

export async function requireUser(): Promise<User> {
  const u = await currentUser();
  if (!u) throw new HttpError(401, 'Sign in first.');
  return u;
}

export const isAdmin = (u: User) => u.role === 'owner' || u.role === 'admin';

export async function requireAdmin(): Promise<User> {
  const u = await requireUser();
  if (!isAdmin(u)) throw new HttpError(403, 'Only admins can change this. It is shared with the whole team.');
  return u;
}

/** Email and password → the person, or a 401 that does not say which part was wrong. */
export async function signIn(email: unknown, password: unknown): Promise<{ id: string; version: number }> {
  const r = typeof email === 'string' ? await byEmail(email.trim().toLowerCase()) : undefined;
  const ok = await verifyPassword(typeof password === 'string' ? password : '', r?.password_hash ?? 'scrypt$AAAA$AAAA');
  if (!r || !ok || r.disabled) throw new HttpError(401, 'That email and password don’t match.');
  return { id: r.id, version: r.token_version };
}

/** First run only: the setup code is APP_PASSWORD from .env, so only someone with the server can claim it. */
export async function setupOwner(i: { code: unknown; name: unknown; email: unknown; password: unknown }): Promise<{ id: string; version: number }> {
  const code = process.env.APP_PASSWORD;
  if (!code) throw new HttpError(400, 'Set APP_PASSWORD in the server’s .env file first; it is the setup code.');
  const given = Buffer.from(typeof i.code === 'string' ? i.code : '');
  const want = Buffer.from(code);
  if (given.length !== want.length || !timingSafeEqual(given, want)) throw new HttpError(401, 'That setup code is not right.');
  const user = { id: randomUUID(), email: checkEmail(i.email), name: checkName(i.name), password_hash: await hashPassword(checkPassword(i.password)), role: 'owner' as const };
  await (await db()).transaction().execute(async (tx) => {
    // Serialise concurrent setups: only the first one finds no users.
    await sql`LOCK TABLE users IN EXCLUSIVE MODE`.execute(tx);
    const n = Number((await tx.selectFrom('users').select((e) => e.fn.countAll().as('n')).executeTakeFirstOrThrow()).n);
    if (n > 0) throw new HttpError(409, 'This install already has an owner. Sign in instead.');
    await tx.insertInto('users').values(user).execute();
    // Everything made before there were accounts becomes the owner's.
    await tx.updateTable('sessions').set({ user_id: user.id }).where('user_id', 'is', null).execute();
    await tx.updateTable('profiles').set({ user_id: user.id }).where('user_id', 'is', null).execute();
    await tx.updateTable('secrets').set({ user_id: user.id }).where('user_id', 'is', null).execute();
    await claimDefaultMemory(tx, user.id);
  });
  return { id: user.id, version: 0 };
}

/** Memory of tasks without a profile was kept under "default"; it now belongs to one person. */
async function claimDefaultMemory(tx: Kysely<DB> | Transaction<DB>, userId: string) {
  const schema = dbSchema();
  for (const t of ['mastra_threads', 'mastra_messages', 'mastra_observational_memory']) {
    const exists = (await sql<{ r: string | null }>`select to_regclass(${`"${schema}".${t}`}) as r`.execute(tx)).rows[0]?.r;
    if (exists) await sql.raw(`UPDATE "${schema}"."${t}" SET "resourceId" = 'default:${userId}' WHERE "resourceId" = 'default'`).execute(tx);
  }
  const res = (await sql<{ r: string | null }>`select to_regclass(${`"${schema}".mastra_resources`}) as r`.execute(tx)).rows[0]?.r;
  if (res) await sql.raw(`UPDATE "${schema}".mastra_resources SET id = 'default:${userId}' WHERE id = 'default'`).execute(tx);
}

const inviteHash = (token: string) => createHash('sha256').update(`desk-invite/${token}`).digest('hex');

/** Add a person (admins only). They get a one-time link to choose their password; valid for 7 days. */
export async function invite(by: User, i: { name: unknown; email: unknown; role: unknown }): Promise<{ user: User; token: string }> {
  const role = i.role === 'admin' ? 'admin' : 'member';
  const token = randomBytes(24).toString('base64url');
  const id = randomUUID();
  await (await db()).insertInto('users').values({
    id, email: checkEmail(i.email), name: checkName(i.name), role, password_hash: null,
    invite_hash: inviteHash(token), invite_expires: new Date(Date.now() + 7 * 86_400_000).toISOString(),
  }).execute().catch((e: { code?: string }) => { throw e.code === '23505' ? new HttpError(409, 'Someone with that email is already on the team.') : e; });
  void by;
  return { user: toUser((await byId(id))!), token };
}

/** A new link for someone who has not set a password yet (the old link stops working). */
export async function reinvite(userId: string): Promise<string> {
  const r = await byId(userId);
  if (!r) throw new HttpError(404, 'No such person.');
  if (r.password_hash) throw new HttpError(400, 'They have already set a password.');
  const token = randomBytes(24).toString('base64url');
  await (await db()).updateTable('users').set({ invite_hash: inviteHash(token), invite_expires: new Date(Date.now() + 7 * 86_400_000).toISOString() }).where('id', '=', userId).execute();
  return token;
}

/** Who an invite link is for, if it is still valid. */
export async function inviteFor(token: string): Promise<{ id: string; name: string; email: string } | null> {
  const r = await (await db()).selectFrom('users').select(['id', 'name', 'email', 'invite_expires', 'password_hash']).where('invite_hash', '=', inviteHash(token)).executeTakeFirst();
  if (!r || r.password_hash || !r.invite_expires || r.invite_expires.getTime() < Date.now()) return null;
  return { id: r.id, name: r.name, email: r.email };
}

export async function acceptInvite(token: string, password: unknown): Promise<{ id: string; version: number }> {
  const who = await inviteFor(token);
  if (!who) throw new HttpError(410, 'This link has expired or was already used. Ask an admin for a new one.');
  await (await db()).updateTable('users').set({ password_hash: await hashPassword(checkPassword(password)), invite_hash: null, invite_expires: null }).where('id', '=', who.id).execute();
  return { id: who.id, version: (await byId(who.id))!.token_version };
}

export async function updateProfile(u: User, i: { name?: unknown; email?: unknown }): Promise<User> {
  const set: Record<string, string> = {};
  if (i.name !== undefined) set.name = checkName(i.name);
  if (i.email !== undefined) set.email = checkEmail(i.email);
  if (Object.keys(set).length) {
    await (await db()).updateTable('users').set({ ...set, updated_at: new Date().toISOString() }).where('id', '=', u.id).execute()
      .catch((e: { code?: string }) => { throw e.code === '23505' ? new HttpError(409, 'Someone else uses that email.') : e; });
  }
  return toUser((await byId(u.id))!);
}

/** Change your password; every other device is signed out. Returns the new token version. */
export async function changePassword(u: User, current: unknown, next: unknown): Promise<number> {
  const r = (await byId(u.id))!;
  if (!(await verifyPassword(typeof current === 'string' ? current : '', r.password_hash))) throw new HttpError(401, 'Your current password is not right.');
  const hash = await hashPassword(checkPassword(next));
  await (await db()).updateTable('users').set({ password_hash: hash, token_version: r.token_version + 1 }).where('id', '=', u.id).execute();
  return r.token_version + 1;
}

/** Check your own password (to reveal a secret). */
export async function confirmPassword(u: User, password: unknown): Promise<void> {
  if (!(await verifyPassword(typeof password === 'string' ? password : '', (await byId(u.id))?.password_hash ?? null))) throw new HttpError(401, 'That password is not right.');
}

export async function signOutEverywhere(u: User): Promise<void> {
  await (await db()).updateTable('users').set((e) => ({ token_version: e('token_version', '+', 1) })).where('id', '=', u.id).execute();
}

/** Admins change roles and access; nobody can change the owner, and only the owner manages admins. */
export async function updateMember(by: User, id: string, i: { role?: unknown; disabled?: unknown }): Promise<User> {
  const r = await byId(id);
  if (!r) throw new HttpError(404, 'No such person.');
  if (r.role === 'owner') throw new HttpError(403, 'The owner cannot be changed.');
  if (r.role === 'admin' && by.role !== 'owner') throw new HttpError(403, 'Only the owner can change an admin.');
  const set: Record<string, unknown> = {};
  if (i.role !== undefined) {
    if (i.role !== 'admin' && i.role !== 'member') throw new HttpError(400, 'Role must be admin or member.');
    if (i.role === 'admin' && by.role !== 'owner') throw new HttpError(403, 'Only the owner can make someone an admin.');
    set.role = i.role;
  }
  if (i.disabled !== undefined) set.disabled = !!i.disabled;
  if (Object.keys(set).length) await (await db()).updateTable('users').set({ ...set, token_version: r.token_version + 1 }).where('id', '=', id).execute();
  return toUser((await byId(id))!);
}

export async function removeMember(by: User, id: string): Promise<void> {
  const r = await byId(id);
  if (!r) throw new HttpError(404, 'No such person.');
  if (r.role === 'owner') throw new HttpError(403, 'The owner cannot be removed.');
  if (r.role === 'admin' && by.role !== 'owner') throw new HttpError(403, 'Only the owner can remove an admin.');
  if (r.id === by.id) throw new HttpError(400, 'You cannot remove yourself.');
  await (await db()).deleteFrom('users').where('id', '=', id).execute();
}
