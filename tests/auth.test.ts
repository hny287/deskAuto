import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));

import {
  acceptInvite, changePassword, countUsers, hashPassword, invite, inviteFor, listUsers, removeMember, reinvite,
  setupOwner, signIn, updateMember, verifyPassword, type User,
} from '@/lib/auth';
import { db } from '@/lib/db';

const pw = 'correct horse battery';
let owner: User;

beforeAll(async () => {
  process.env.APP_PASSWORD = 'setup-code-123';
  // Data from before there were accounts: it must become the owner's at setup.
  const k = await db();
  await k.insertInto('sessions').values({ id: 'old-1', title: 'old', status: 'idle', integration_ids: 'null', profile: null, preset_id: null, model_config_id: null, goal: 'g', instructions: '', steps: 0 }).execute();
  await k.insertInto('secrets').values({ name: 'old_pw', value: 'enc:v2:x' }).execute();
});

describe('passwords', () => {
  it('hashes with scrypt and verifies only the right password', async () => {
    const h = await hashPassword(pw);
    expect(h.startsWith('scrypt$')).toBe(true);
    expect(h).not.toContain(pw);
    expect(await verifyPassword(pw, h)).toBe(true);
    expect(await verifyPassword('wrong password!!', h)).toBe(false);
    expect(await verifyPassword(pw, null)).toBe(false);
  });
});

describe('owner setup', () => {
  it('needs the setup code, then claims everything made before accounts existed', async () => {
    expect(await countUsers()).toBe(0);
    await expect(setupOwner({ code: 'nope', name: 'Me', email: 'me@x.io', password: pw })).rejects.toMatchObject({ status: 401 });
    await expect(setupOwner({ code: 'setup-code-123', name: 'Me', email: 'me@x.io', password: 'short' })).rejects.toMatchObject({ status: 400 });
    const o = await setupOwner({ code: 'setup-code-123', name: 'Me', email: 'Me@X.io', password: pw });
    owner = (await listUsers()).find((u) => u.id === o.id)!;
    expect(owner).toMatchObject({ role: 'owner', email: 'me@x.io', invited: false });
    const k = await db();
    expect((await k.selectFrom('sessions').select('user_id').where('id', '=', 'old-1').executeTakeFirstOrThrow()).user_id).toBe(o.id);
    expect((await k.selectFrom('secrets').select('user_id').where('name', '=', 'old_pw').executeTakeFirstOrThrow()).user_id).toBe(o.id);
  });
  it('happens once', async () => {
    await expect(setupOwner({ code: 'setup-code-123', name: 'X', email: 'x@x.io', password: pw })).rejects.toMatchObject({ status: 409 });
  });
});

describe('sign in', () => {
  it('accepts the right email and password, any case of email, and nothing else', async () => {
    expect((await signIn('ME@x.io', pw)).id).toBe(owner.id);
    await expect(signIn('me@x.io', 'wrong password!!')).rejects.toMatchObject({ status: 401 });
    await expect(signIn('nobody@x.io', pw)).rejects.toMatchObject({ status: 401 });
  });
});

describe('team', () => {
  it('invites a person with a one-time link; they choose a password and can sign in', async () => {
    const { user, token } = await invite(owner, { name: 'Ana', email: 'ana@x.io', role: 'member' });
    expect(user).toMatchObject({ role: 'member', invited: true });
    await expect(signIn('ana@x.io', pw)).rejects.toMatchObject({ status: 401 }); // no password yet
    expect(await inviteFor(token)).toMatchObject({ name: 'Ana' });
    await acceptInvite(token, pw);
    expect((await signIn('ana@x.io', pw)).id).toBe(user.id);
    await expect(acceptInvite(token, pw)).rejects.toMatchObject({ status: 410 }); // used
    await expect(invite(owner, { name: 'Ana 2', email: 'ana@x.io', role: 'member' })).rejects.toMatchObject({ status: 409 });
  });
  it('a new link replaces the old one', async () => {
    const { user, token } = await invite(owner, { name: 'Tom', email: 'tom@x.io', role: 'member' });
    const fresh = await reinvite(user.id);
    expect(await inviteFor(token)).toBeNull();
    expect(await inviteFor(fresh)).toMatchObject({ email: 'tom@x.io' });
  });
  it('only the owner makes or changes admins; nobody changes the owner', async () => {
    const ana = (await listUsers()).find((u) => u.email === 'ana@x.io')!;
    const priya = (await invite(owner, { name: 'Priya', email: 'priya@x.io', role: 'admin' })).user;
    await expect(updateMember(priya, ana.id, { role: 'admin' })).rejects.toMatchObject({ status: 403 });
    await expect(updateMember(priya, owner.id, { disabled: true })).rejects.toMatchObject({ status: 403 });
    await expect(removeMember(priya, priya.id)).rejects.toMatchObject({ status: 403 }); // an admin, only the owner removes
    expect(await updateMember(owner, ana.id, { role: 'admin' })).toMatchObject({ role: 'admin' });
  });
  it('removing access blocks sign-in', async () => {
    const tom = (await listUsers()).find((u) => u.email === 'tom@x.io')!;
    await updateMember(owner, tom.id, { disabled: true });
    const ana = (await listUsers()).find((u) => u.email === 'ana@x.io')!;
    await updateMember(owner, ana.id, { disabled: true });
    await expect(signIn('ana@x.io', pw)).rejects.toMatchObject({ status: 401 });
  });
});

describe('changing your password', () => {
  it('needs the current one and bumps the token version (signs other devices out)', async () => {
    await expect(changePassword(owner, 'wrong password!!', 'a brand new password')).rejects.toMatchObject({ status: 401 });
    const v = await changePassword(owner, pw, 'a brand new password');
    expect(v).toBe(1);
    expect((await signIn('me@x.io', 'a brand new password')).version).toBe(1);
  });
});
