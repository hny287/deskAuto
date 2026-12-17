import { beforeEach, describe, expect, it, vi } from 'vitest';

const removed: string[] = [];
const execCalls: string[][] = [];
let psOut = '';
vi.mock('node:child_process', async (orig) => ({
  ...(await orig<typeof import('node:child_process')>()),
  execFileSync: (cmd: string, args: string[]) => { execCalls.push([cmd, ...args]); return args[0] === 'ps' ? psOut : ''; },
}));
vi.mock('@/lib/sandbox/cloud-browser', () => ({ CloudBrowser: class { async start() {} async destroy() {} async get() { return {}; } } }));
vi.mock('@/lib/integrations', () => ({
  browserAccount: async () => ({ id: 'b1', name: 'B', provider: 'playwright', spec: { provider: 'playwright' }, viewport: { width: 1280, height: 800 } }),
  desktopAccount: async () => null,
}));
vi.mock('@/lib/sandbox/docker', () => ({
  DockerDesktopSandbox: class {
    containerId: string;
    constructor(public o: { sessionId: string }) { this.containerId = `ctr-${o.sessionId}`; }
    async start() {}
    async destroy() {}
    async streamUrl() { return 'http://127.0.0.1:1/vnc.html'; }
    info() { return { containerId: this.containerId, novncPort: 1, cdpPort: 2 }; }
  },
  dockerClient: () => ({
    listContainers: async (q: { filters: { label: string[] } }) => {
      expect(q.filters.label).toEqual(['cua.session']);
      return [
        { Id: 'c1', Labels: { 'cua.session': 'keep' } },
        { Id: 'c2', Labels: { 'cua.session': 'gone' } },
      ];
    },
    getContainer: (id: string) => ({ remove: async () => { removed.push(id); } }),
  }),
}));

import { cleanupOrphans, createSession, killSession, listSessions, reapIdle, getSession, removeAllSync } from '@/lib/sessions';
import { HttpError } from '@/lib/http';

beforeEach(async () => {
  for (const s of listSessions()) await killSession(s.id);
  process.env.MAX_SESSIONS = '3';
  removed.length = 0;
});

describe('sessions', () => {
  it('creates sessions with an idle status and a stream url', async () => {
    const s = await createSession({ title: 'x' });
    expect(getSession(s.id)?.status).toBe('idle');
    expect(listSessions()).toHaveLength(1);
  });

  it('throws 429 above MAX_SESSIONS', async () => {
    process.env.MAX_SESSIONS = '2';
    await createSession({});
    await createSession({});
    await expect(createSession({})).rejects.toMatchObject({ status: 429 });
    await expect(createSession({})).rejects.toBeInstanceOf(HttpError);
  });

  it('counts desktops (MAX_SESSIONS) and browser sessions (MAX_BROWSER_SESSIONS) separately', async () => {
    process.env.MAX_SESSIONS = '1';
    process.env.MAX_BROWSER_SESSIONS = '2';
    await createSession({});
    await expect(createSession({})).rejects.toMatchObject({ status: 429, message: expect.stringContaining('MAX_SESSIONS') });
    await createSession({ kind: 'browser' });
    await createSession({ kind: 'browser' }); // a full desktop limit does not stop browsers
    await expect(createSession({ kind: 'browser' })).rejects.toMatchObject({ status: 429, message: expect.stringContaining('MAX_BROWSER_SESSIONS') });
    delete process.env.MAX_BROWSER_SESSIONS;
  });

  it('reapIdle skips running and waiting sessions', async () => {
    const [plain, running, waiting] = [await createSession({}), await createSession({}), await createSession({})];
    const old = Date.now() - 16 * 60_000;
    for (const s of [plain, running, waiting]) s.lastActiveAt = old;
    running.run = { abort: new AbortController(), startedAt: old };
    waiting.status = 'waiting_for_user';
    expect(reapIdle(Date.now())).toEqual([plain.id]);
  });

  it('reapIdle never closes a browser session: it stays until the person closes it', async () => {
    const [desktop, browser] = [await createSession({}), await createSession({ kind: 'browser' })];
    for (const s of [desktop, browser]) s.lastActiveAt = Date.now() - 16 * 60_000;
    expect(reapIdle(Date.now())).toEqual([desktop.id]);
  });

  it('reapIdle leaves sessions active within SESSION_IDLE_MINUTES', async () => {
    const s = await createSession({});
    s.lastActiveAt = Date.now() - 14 * 60_000;
    expect(reapIdle(Date.now())).toEqual([]);
  });

  it('cleanupOrphans removes labelled containers not in activeIds', async () => {
    expect(await cleanupOrphans(['keep'])).toBe(1);
    expect(removed).toEqual(['c2']);
  });

  it('removeAllSync force-removes every cua.session container synchronously (exit hook)', () => {
    psOut = 'c1\nc2\n';
    execCalls.length = 0;
    removeAllSync();
    expect(execCalls).toEqual([
      ['docker', 'ps', '-aq', '--filter', 'label=cua.session'],
      ['docker', 'rm', '-f', 'c1', 'c2'],
    ]);
  });

  it('removeAllSync skips rm when no desktop containers exist', () => {
    psOut = '';
    execCalls.length = 0;
    removeAllSync();
    expect(execCalls).toEqual([['docker', 'ps', '-aq', '--filter', 'label=cua.session']]);
  });

  it('reaps idle desktops on its own once a session exists (reaper runs where sessions live)', async () => {
    const st = (globalThis as { __cua?: { reaper?: ReturnType<typeof setInterval> } }).__cua!;
    clearInterval(st.reaper); st.reaper = undefined; // an earlier test started the real one
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    try {
      const s = await createSession({});
      vi.setSystemTime(Date.now() + 16 * 60_000);
      vi.advanceTimersByTime(60_000);
      expect(getSession(s.id)).toBeUndefined();
    } finally { vi.useRealTimers(); }
  });

  it('refuses a second live desktop on the same profile (they would share one Chrome profile)', async () => {
    await createSession({ profile: 'sales' });
    await expect(createSession({ profile: 'sales' })).rejects.toMatchObject({ status: 409 });
    await expect(createSession({ profile: 'other' })).resolves.toBeTruthy();
  });
});

describe('listing while a desktop starts', () => {
  it('a desktop that has not started yet lists with no viewer instead of failing the list', async () => {
    const { view } = await import('@/lib/sessions');
    const s = await createSession({});
    const info = s.sandbox!.info;
    (s.sandbox as unknown as { info: () => never }).info = () => { throw new Error('sandbox not started'); };
    try { expect((await view(s)).streamUrl).toBe(''); } finally { (s.sandbox as unknown as { info: typeof info }).info = info; }
  });
});
