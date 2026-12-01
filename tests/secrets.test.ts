import { beforeEach, describe, expect, it, vi } from 'vitest';

const typed: string[] = [];
const volumes = new Set<string>(['cua-profile-sales', 'unrelated']);
vi.mock('@/lib/sandbox/docker', () => ({
  DockerDesktopSandbox: class {
    containerId = 'c';
    computer = { type: async (t: string) => { typed.push(t); } };
    constructor(public o: unknown) {}
    async start() {} async destroy() {} async streamUrl() { return 'http://127.0.0.1:1/vnc.html?password=p'; }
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
    await putSecret('linkedin_pw', 'hunter2');
    expect(await listSecretNames()).toEqual(['linkedin_pw']);
    const { GET } = await import('@/app/api/secrets/route');
    expect(await (await GET()).text()).not.toContain('hunter2');
    await deleteSecret('linkedin_pw');
    expect(await listSecretNames()).toEqual([]);
  });
  it('rejects names that are not simple identifiers', async () => {
    await expect(putSecret('bad name!', 'x')).rejects.toMatchObject({ status: 400 });
  });
});

describe('type_secret', () => {
  it('types the value on the desktop while the model and the logs only see the name', async () => {
    await putSecret('pw', 'hunter2');
    const s = await createSession({});
    const result = await typeSecret(s).execute!({ name: 'pw' }, { agent: { toolCallId: 't1' } } as never);
    expect(typed).toEqual(['hunter2']);
    expect(result).toEqual({ ok: true, typed: 'pw' });
    expect(s.withholdNextScreenshot).toBe(true);
    await flushEvents(s.id);
    expect(JSON.stringify(s.events.since(0))).not.toContain('hunter2');
    expect(JSON.stringify(await loadEvents(s.id))).not.toContain('hunter2');
  });
  it('tells the model when the secret does not exist', async () => {
    const s = await createSession({});
    expect(await typeSecret(s).execute!({ name: 'missing' }, {} as never)).toMatchObject({ ok: false });
    expect(typed).toEqual([]);
  });
});

describe('profiles', () => {
  it('lists, creates and deletes desktop profiles (named volumes)', async () => {
    const names = async () => (await listProfiles()).map((p) => p.name);
    expect(await names()).toEqual(['sales']); // an existing volume is picked up into the table
    await createProfile('finance', 'company card');
    expect(await names()).toEqual(['finance', 'sales']);
    expect((await listProfiles())[0]).toMatchObject({ name: 'finance', notes: 'company card', lastUsedAt: null });
    await deleteProfile('finance');
    expect(await names()).toEqual(['sales']);
  });
  it('refuses to delete a profile a desktop is using', async () => {
    await createSession({ profile: 'sales' });
    await expect(deleteProfile('sales')).rejects.toMatchObject({ status: 409 });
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
