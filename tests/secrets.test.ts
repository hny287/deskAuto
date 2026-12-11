import { beforeEach, describe, expect, it, vi } from 'vitest';

const typed: string[] = [];
const volumes = new Set<string>(['cua-profile-sales', 'unrelated']);
vi.mock('@/lib/sandbox/docker', () => ({
  DockerDesktopSandbox: class {
    containerId = 'c';
    computer = { type: async (t: string) => { typed.push(t); } };
    constructor(public o: unknown) {}
    async start() {} async destroy() {} async streamUrl() { return 'http://127.0.0.1:1/vnc.html?password=p'; } info() { return { containerId: 'c', novncPort: 1, cdpPort: 2 }; }
  },
  dockerClient: () => ({
    listVolumes: async () => ({ Volumes: [...volumes].map((Name) => ({ Name })) }),
    createVolume: async ({ Name }: { Name: string }) => { volumes.add(Name); },
    getVolume: (name: string) => ({ remove: async () => { volumes.delete(name); } }),
  }),
}));

import { deleteSecret, listSecretNames, putSecret } from '@/lib/secrets';
import { typeSecret } from '@/lib/tools/type-secret';
import { createSession, killSession, listSessions } from '@/lib/sessions';
import { flushEvents, loadEvents } from '@/lib/persist';
import { createProfile, deleteProfile, listProfiles } from '@/lib/profiles';

beforeEach(async () => { for (const s of listSessions()) await killSession(s.id); typed.length = 0; });

describe('secrets vault', () => {
  it('stores values sealed and lists names only', async () => {
    await putSecret('u1', 'linkedin_pw', 'hunter2', 'LinkedIn');
    expect(await listSecretNames('u1')).toEqual(['linkedin_pw']);
    const { listSecrets } = await import('@/lib/secrets');
    expect(JSON.stringify(await listSecrets('u1'))).not.toContain('hunter2');
    expect(await listSecretNames('u2')).toEqual([]); // someone else's vault is empty
    await deleteSecret('u1', 'linkedin_pw');
    expect(await listSecretNames('u1')).toEqual([]);
  });
  it('rejects names that are not simple identifiers', async () => {
    await expect(putSecret('u1', 'bad name!', 'x')).rejects.toMatchObject({ status: 400 });
  });
});

describe('type_secret', () => {
  it('types the value on the desktop while the model and the logs only see the name', async () => {
    await putSecret('u1', 'pw', 'hunter2');
    await putSecret('u2', 'pw', 'not-yours');
    const s = await createSession({ userId: 'u1' });
    const result = await typeSecret(s, { id: s.id, cdp: async () => { throw new Error('no browser'); } }).execute!({ name: 'pw' }, { agent: { toolCallId: 't1' } } as never);
    expect(typed).toEqual(['hunter2']);
    expect(result).toEqual({ ok: true, typed: 'pw' });
    expect(s.withholdNextScreenshot).toBe(true);
    await flushEvents(s.id);
    expect(JSON.stringify(s.events.since(0))).not.toContain('hunter2');
    expect(JSON.stringify(await loadEvents(s.id))).not.toContain('hunter2');
  });
  it('tells the model when the secret does not exist', async () => {
    const s = await createSession({ userId: 'u1' });
    expect(await typeSecret(s, { id: s.id, cdp: async () => { throw new Error('no browser'); } }).execute!({ name: 'missing' }, {} as never)).toMatchObject({ ok: false });
    expect(typed).toEqual([]);
  });
});

describe('profiles', () => {
  it('lists, creates and deletes desktop profiles (named volumes)', async () => {
    const names = async (u = 'u1') => (await listProfiles(u)).map((p) => p.name);
    expect(await names()).toEqual([]); // an existing volume is picked up, unowned until the owner is set up
    const { db } = await import('@/lib/db');
    await (await db()).updateTable('profiles').set({ user_id: 'u1' }).where('user_id', 'is', null).execute();
    expect(await names()).toEqual(['sales']);
    await createProfile('u1', 'finance', 'company card');
    expect(await names()).toEqual(['finance', 'sales']);
    expect((await listProfiles('u1'))[0]).toMatchObject({ name: 'finance', notes: 'company card', lastUsedAt: null });
    expect(await names('u2')).toEqual([]);
    await expect(createProfile('u2', 'finance')).rejects.toMatchObject({ status: 409 }); // names are unique across the install
    await expect(deleteProfile('u2', 'finance')).rejects.toMatchObject({ status: 404 }); // not theirs
    await deleteProfile('u1', 'finance');
    expect(await names()).toEqual(['sales']);
  });
  it('refuses to delete a profile a desktop is using', async () => {
    await createSession({ userId: 'u1', profile: 'sales' });
    await expect(deleteProfile('u1', 'sales')).rejects.toMatchObject({ status: 409 });
  });
});

describe('redaction of stored secret values', () => {
  it('replaces every occurrence, however it got there (e.g. a field value read by browser_read)', async () => {
    const { redact } = await import('@/lib/secrets');
    const prompt = [{ role: 'tool', content: [{ type: 'tool-result', toolCallId: 'r', output: { type: 'text', value: 'e1 textbox "Token" value="hunter2"' } }] }];
    expect(JSON.stringify(redact(prompt, ['hunter2']))).not.toContain('hunter2');
    expect(JSON.stringify(redact(prompt, ['hunter2']))).toContain('[secret]');
    expect(redact('no secrets here', ['hunter2'])).toBe('no secrets here');
    expect(redact({ a: 'x' }, [])).toEqual({ a: 'x' });
  });
  it('skips values too short to redact safely', async () => {
    const { redact } = await import('@/lib/secrets');
    expect(redact('a b c', ['a'])).toBe('a b c');
  });
});
