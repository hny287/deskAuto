import { describe, expect, it, vi } from 'vitest';

// The database is down for the skills lookup: team skills must not be dropped from the session.
const outage = { on: false };
vi.mock('@/lib/skills', async (orig) => {
  const real = await orig<typeof import('@/lib/skills')>();
  return { ...real, listSkills: async () => { if (outage.on) throw new Error('db down'); return real.listSkills(); } };
});
vi.mock('@/lib/sandbox/docker', () => ({
  DockerDesktopSandbox: class { containerId = 'c'; constructor(public o: unknown) {} async start() {} async destroy() {} async streamUrl() { return 'http://127.0.0.1:1/vnc.html'; } info() { return { containerId: 'c', novncPort: 1, cdpPort: 2 }; } },
  dockerClient: () => ({}),
}));
vi.mock('@/lib/agent', async (orig) => ({
  ...(await orig<typeof import('@/lib/agent')>()),
  buildAgent: async () => ({ stream: async () => ({ fullStream: new ReadableStream({ start(c) { c.close(); } }) }) }),
}));

const { createSession } = await import('@/lib/sessions');
const { startRun } = await import('@/lib/runs');
const { saveSkill } = await import('@/lib/skills');
const { skillsForSession, runInstructions } = await import('@/lib/agent');

describe('review fixes', () => {
  it('a skills lookup that fails keeps the session’s team skills (no "no longer exists")', async () => {
    await saveSkill({ id: 'fx', role: 'member' }, { name: 'fx-team', description: 'Use for fx.', body: 'Body fx.' });
    const s = await createSession({ userId: 'fx', skills: ['fx-team'] });
    outage.on = true;
    try {
      await startRun(s.id, 'go');
      await new Promise((r) => setTimeout(r, 20));
    } finally { outage.on = false; }
    expect(s.skills).toEqual(['fx-team']);
    expect(s.events.since(0).some((e) => e.type === 'error' && /no longer exists/.test(e.message))).toBe(false);
  });

  it('Your Chrome sessions get the browser basics as well as chrome-use', async () => {
    const r = await skillsForSession({ kind: 'browser', browserId: 'ext:x', skills: [] } as never);
    expect(r.instructions).toContain('# Chrome use');
    expect(r.instructions).toContain('# Browser use');
  });

  it('the preview shows exactly what the agent gets: session type, page and skills', async () => {
    const s = await createSession({ userId: 'fx', skills: ['fx-team'] });
    const text = await runInstructions(s);
    expect(text).toContain('## Skills attached to this session');
    expect(text).toContain('Body fx.');
    expect(text).toContain('# Computer use');
  });
});
