import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/sandbox/docker', () => ({
  DockerDesktopSandbox: class { containerId = 'c'; constructor(public o: unknown) {} async start() {} async destroy() {} async streamUrl() { return 'u'; } info() { return { containerId: 'c', novncPort: 1, cdpPort: 2 }; } },
  dockerClient: () => ({}),
}));
const texts: string[] = [];
vi.mock('@/lib/agent', async (orig) => {
  const real = await orig<typeof import('@/lib/agent')>();
  return {
    ...real,
    buildAgent: async () => ({
      stream: async (text: string) => {
        texts.push(text);
        return { fullStream: new ReadableStream({ start(c) { c.close(); } }) };
      },
    }),
  };
});

import { createSession, killSession, listSessions } from '@/lib/sessions';
import { startRun } from '@/lib/runs';
import { loadRun } from '@/lib/persist';
import { skillsForSession } from '@/lib/agent';
import { offloadLarge } from '@/lib/context';
import { deleteSkill, saveSkill } from '@/lib/skills';

const tick = () => new Promise((r) => setTimeout(r, 20));
/** Wait until the session's run has really ended (a fixed sleep is not enough under load). */
const ended = (s: { run?: unknown }) => vi.waitFor(() => expect(s.run).toBeUndefined(), { timeout: 5000 });
const me = { id: 'as-user', role: 'member' };
let linkedinId = '';

beforeEach(async () => {
  for (const s of listSessions()) await killSession(s.id);
  texts.length = 0;
  if (!linkedinId) linkedinId = (await saveSkill(me, { name: 'linkedin', description: 'Use on LinkedIn.', body: 'Body of linkedin: use Jobs, filter by Remote.' })).id;
});

describe("a run's skills", () => {
  it('gives the agent the fitting built-ins plus team skills, and the attached ones in full', async () => {
    const s = await createSession({ userId: 'as-user', skills: ['linkedin'] });
    const r = await skillsForSession(s);
    expect(r.skills.map((x) => x.name)).toEqual(expect.arrayContaining(['computer-use', 'site-search', 'linkedin']));
    expect(r.skills.map((x) => x.name)).not.toContain('browser-use');
    expect(r.instructions).toContain('## Skills attached to this session');
    expect(r.instructions).toContain('Body of linkedin');
    expect(r.instructions).toContain('# Computer use'); // the session type's skill is always attached
  });

  it('a long skill result is never offloaded to a file on a desktop', async () => {
    const big = 'x'.repeat(20_000);
    const prompt = [{ role: 'tool', content: [
      { type: 'tool-result', toolCallId: 'a', toolName: 'skill', output: { type: 'text', value: big } },
      { type: 'tool-result', toolCallId: 'b', toolName: 'browser_read', output: { type: 'text', value: big } },
    ] }];
    const out = await offloadLarge(prompt as never, async () => {}, new Set()) as unknown as { content: { output: { value: string } }[] }[];
    expect(out[0].content[0].output.value).toBe(big);
    expect(out[0].content[1].output.value).not.toBe(big);
  });
});

describe('attaching with /name', () => {
  it('attaches leading names to the session, strips them, and shows a step', async () => {
    const s = await createSession({ userId: 'as-user' });
    await startRun(s.id, '/linkedin /site-search find FDE roles');
    await tick();
    expect(s.skills).toEqual(['linkedin', 'site-search']);
    expect(texts[0]).toBe('find FDE roles');
    const steps = s.events.since(0).filter((e) => e.type === 'tool' && e.name === 'skill');
    expect(steps.map((e) => (e as { args: { name: string } }).args.name)).toEqual(['linkedin', 'site-search']);
    expect((await loadRun(s.id))?.skills).toEqual(['linkedin', 'site-search']);
  });

  it('keeps them for follow-ups, and a resumed session gets them back', async () => {
    const s = await createSession({ userId: 'as-user' });
    await startRun(s.id, '/linkedin go');
    await ended(s);
    await startRun(s.id, 'now page 2');
    await ended(s);
    expect(s.skills).toEqual(['linkedin']);
    expect((await skillsForSession(s)).instructions).toContain('Body of linkedin');
    const row = await loadRun(s.id);
    await killSession(s.id, { keepRun: true });
    const back = await createSession({ userId: 'as-user', skills: row!.skills ?? undefined }, { id: s.id, history: [] });
    expect(back.skills).toEqual(['linkedin']);
  });

  it('leaves /words that are not skills in the text', async () => {
    const s = await createSession({ userId: 'as-user' });
    await startRun(s.id, '/tmp is full, clean it');
    await tick();
    expect(texts[0]).toBe('/tmp is full, clean it');
    expect(s.skills ?? []).toEqual([]);
  });

  it('refuses a built-in for another session type before the run starts', async () => {
    const s = await createSession({ userId: 'as-user' });
    await expect(startRun(s.id, '/chrome-use go')).rejects.toMatchObject({ status: 400, message: 'chrome-use is for your own Chrome.' });
    expect(s.run).toBeUndefined();
    expect(texts).toEqual([]);
  });

  it('a skill deleted meanwhile drops out with a note, and the run goes on', async () => {
    const temp = await saveSkill(me, { name: 'short-lived', description: 'Use briefly.', body: 'Body of short-lived.' });
    const s = await createSession({ userId: 'as-user', skills: ['short-lived'] });
    await deleteSkill(me, temp.id);
    const r = await skillsForSession(s);
    expect(r.instructions).not.toContain('Body of short-lived');
    expect(r.missing).toEqual(['short-lived']);
    await startRun(s.id, 'go');
    await tick();
    expect(s.skills).toEqual([]);
    expect(s.events.since(0)).toContainEqual(expect.objectContaining({ type: 'error', message: 'Skill "short-lived" no longer exists.' }));
  });
});

describe('skill steps read well', () => {
  it('labels the skill tools in the step log', async () => {
    const { toolLabel } = await import('@/lib/steps');
    expect(toolLabel('skill')).toBe('Using skill');
    expect(toolLabel('skill_read')).toBe('Reading skill notes');
    expect(toolLabel('skill_search')).toBe('Searching skills');
    expect(toolLabel('browser_read')).toBe('browser.read');
  });
});
