import { describe, expect, it } from 'vitest';
import { parseAttached } from '@/lib/skills/rules';
import { BUILTIN_SKILLS } from '@/lib/skills/builtins';

const known = (n: string) => ['sign-in', 'linkedin', 'site-search'].includes(n);
const ana = { id: 'sk-ana', role: 'member' };
const bo = { id: 'sk-bo', role: 'member' };
const admin = { id: 'sk-admin', role: 'admin' };
const skill = (name: string, extra: Record<string, unknown> = {}) => ({ name, description: `Use when ${name}.`, body: `# ${name}\nDo it well.`, ...extra });

describe('attaching with /name', () => {
  it('takes leading known names only, each once, and keeps the rest of the text', () => {
    expect(parseAttached('/sign-in /linkedin /sign-in go', known)).toEqual({ names: ['sign-in', 'linkedin'], text: 'go' });
    expect(parseAttached('/linkedin', known)).toEqual({ names: ['linkedin'], text: '' });
    expect(parseAttached('/linkedin\nfind jobs', known)).toEqual({ names: ['linkedin'], text: 'find jobs' });
    expect(parseAttached('  /linkedin   find jobs', known)).toEqual({ names: ['linkedin'], text: 'find jobs' });
  });

  it('leaves anything that is not a skill as plain text', () => {
    expect(parseAttached('/tmp is full, clean it', known)).toEqual({ names: [], text: '/tmp is full, clean it' });
    expect(parseAttached('find /sign-in later', known)).toEqual({ names: [], text: 'find /sign-in later' });
    expect(parseAttached('/linkedin/jobs please', known)).toEqual({ names: [], text: '/linkedin/jobs please' });
    expect(parseAttached('/linkedin /tmp is full', known)).toEqual({ names: ['linkedin'], text: '/tmp is full' });
  });
});

describe('built-in skills', () => {
  it('each passes Mastra createSkill and the name rule, and names its session kinds', async () => {
    const { toMastra, builtinRow } = await import('@/lib/skills');
    expect(BUILTIN_SKILLS.map((s) => s.name)).toEqual(expect.arrayContaining(['computer-use', 'computer-use-e2b', 'browser-use', 'chrome-use', 'site-search', 'research-and-compare', 'sign-in', 'fill-forms']));
    for (const s of BUILTIN_SKILLS) {
      expect(s.kinds.length, s.name).toBeGreaterThan(0);
      expect(() => toMastra(builtinRow(s)), s.name).not.toThrow();
    }
  });
});

describe('team skills in the database', () => {
  it('validates name, description, body and reference files', async () => {
    const { saveSkill } = await import('@/lib/skills');
    await expect(saveSkill(ana, skill('Bad Name'))).rejects.toMatchObject({ status: 400 });
    await expect(saveSkill(ana, { ...skill('ok-one'), description: '' })).rejects.toMatchObject({ status: 400 });
    await expect(saveSkill(ana, { ...skill('ok-two'), description: 'x'.repeat(1025) })).rejects.toMatchObject({ status: 400 });
    await expect(saveSkill(ana, { ...skill('ok-three'), body: '' })).rejects.toMatchObject({ status: 400 });
    await expect(saveSkill(ana, skill('ok-four', { files: { 'a.txt': 'x' } }))).rejects.toMatchObject({ status: 400 });
    await expect(saveSkill(ana, skill('x'.repeat(65)))).rejects.toMatchObject({ status: 400 });
  });

  it('reserves built-in names and keeps names unique', async () => {
    const { saveSkill } = await import('@/lib/skills');
    await expect(saveSkill(ana, skill('sign-in'))).rejects.toMatchObject({ status: 400, message: '"sign-in" is a built-in skill.' });
    await saveSkill(ana, skill('linkedin'));
    await expect(saveSkill(bo, skill('linkedin'))).rejects.toMatchObject({ status: 409 });
  });

  it('lets the author or an admin edit and delete it; others get 403', async () => {
    const { saveSkill, deleteSkill, listSkills } = await import('@/lib/skills');
    const s = await saveSkill(ana, skill('ana-notes', { files: { 'checklist.md': '- one' } }));
    expect(s).toMatchObject({ name: 'ana-notes', createdBy: 'sk-ana', builtin: false, files: { 'checklist.md': '- one' } });
    await expect(saveSkill(bo, skill('ana-notes', { body: 'mine now' }), s.id)).rejects.toMatchObject({ status: 403, message: 'Only its author or an admin can change this skill.' });
    await expect(deleteSkill(bo, s.id)).rejects.toMatchObject({ status: 403 });
    expect((await saveSkill(ana, skill('ana-notes', { body: 'v2' }), s.id)).body).toBe('v2');
    expect((await saveSkill(admin, skill('ana-notes', { body: 'v3' }), s.id)).body).toBe('v3');
    await deleteSkill(admin, s.id);
    expect((await listSkills()).find((x) => x.name === 'ana-notes')).toBeUndefined();
    await expect(deleteSkill(admin, 'builtin:sign-in')).rejects.toMatchObject({ status: 400, message: 'Built-in skills cannot be changed.' });
  });
});

describe('skills for a run', () => {
  it('picks built-ins by session kind and adds every team skill', async () => {
    const { skillsForRun, saveSkill } = await import('@/lib/skills');
    await saveSkill(ana, skill('team-wide'));
    const names = async (k: Parameters<typeof skillsForRun>[0]) => (await skillsForRun(k)).map((s) => s.name);
    const browser = await names('browser');
    expect(browser).toEqual(expect.arrayContaining(['browser-use', 'site-search', 'team-wide']));
    expect(browser).not.toContain('computer-use');
    expect(browser).not.toContain('chrome-use');
    expect(await names('chrome')).toEqual(expect.arrayContaining(['chrome-use', 'browser-use', 'team-wide']));
    expect(await names('desktop')).toEqual(expect.arrayContaining(['computer-use', 'team-wide']));
    expect(await names('desktop')).not.toContain('computer-use-e2b');
    expect(await names('e2b')).toContain('computer-use-e2b');
  });

  it('refuses a built-in that does not fit the session', async () => {
    const { checkAttach, listSkills } = await import('@/lib/skills');
    const all = await listSkills();
    expect(() => checkAttach(['computer-use'], 'browser', all)).toThrow(expect.objectContaining({ status: 400, message: 'computer-use is for desktop sessions.' }));
    expect(() => checkAttach(['chrome-use'], 'desktop', all)).toThrow(expect.objectContaining({ message: 'chrome-use is for your own Chrome.' }));
    expect(() => checkAttach(['sign-in', 'team-wide'], 'browser', all)).not.toThrow();
  });

  it('puts attached skills in full, lists their notes, and reports missing ones', async () => {
    const { attachedInstructions, listSkills, saveSkill, defaultSkill } = await import('@/lib/skills');
    await saveSkill(ana, skill('with-notes', { body: 'Body of with-notes.', files: { 'fields.md': 'x' } }));
    const all = await listSkills();
    const r = attachedInstructions([defaultSkill('browser'), 'with-notes', 'gone-skill'], all);
    expect(r.text).toContain('## Skills attached to this session');
    expect(r.text).toContain('Body of with-notes.');
    expect(r.text).toContain('fields.md');
    expect(r.text).toContain(all.find((s) => s.name === 'browser-use')!.body);
    expect(r.missing).toEqual(['gone-skill']);
    expect(defaultSkill('desktop')).toBe('computer-use');
    expect(defaultSkill('e2b')).toBe('computer-use-e2b');
    expect(defaultSkill('chrome')).toBe('chrome-use');
  });
});
