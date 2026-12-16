import { describe, expect, it } from 'vitest';
import { MockLanguageModelV4, convertArrayToReadableStream } from 'ai/test';
import { listSkills, recipesFor, saveSkill, siteOf } from '@/lib/skills';
import { draftRecipe, type RecordedStep } from '@/lib/recipes';
import { panelAllowed } from '@/lib/panel-scope';

const ana = { id: 'rc-ana', role: 'member' };
const recipe = (name: string, sites: string[]) => ({ name, description: `Use when on ${sites[0]}.`, body: '1. Do it.', sites });

describe('recipes are skills that know their sites', () => {
  it('a skill keeps the sites it is for, as plain hostnames', async () => {
    const s = await saveSkill(ana, recipe('rc-linkedin-easy-apply', ['https://www.LinkedIn.com/jobs/', 'jobs.example.org']));
    expect(s.sites).toEqual(['linkedin.com', 'jobs.example.org']);
    expect((await listSkills()).find((x) => x.name === 'rc-linkedin-easy-apply')?.sites).toEqual(['linkedin.com', 'jobs.example.org']);
    await expect(saveSkill(ana, recipe('rc-bad', ['not a site!']))).rejects.toMatchObject({ status: 400 });
  });

  it('a site matches itself and its subdomains, never another site', () => {
    expect(siteOf('https://www.linkedin.com/feed/')).toBe('linkedin.com');
    expect(siteOf('nonsense')).toBe('');
    const all = [{ name: 'a', sites: ['linkedin.com'] }, { name: 'b', sites: ['docs.google.com'] }, { name: 'c' }] as never;
    expect(recipesFor('https://www.linkedin.com/jobs/', all).map((s: { name: string }) => s.name)).toEqual(['a']);
    expect(recipesFor('https://jobs.linkedin.com/x', all).map((s: { name: string }) => s.name)).toEqual(['a']);
    expect(recipesFor('https://notlinkedin.com/', all)).toEqual([]);
    expect(recipesFor('https://docs.google.com/spreadsheets/d/1', all).map((s: { name: string }) => s.name)).toEqual(['b']);
    expect(recipesFor(undefined, all)).toEqual([]);
  });
});

describe('a recording becomes a recipe draft', () => {
  const steps: RecordedStep[] = [
    { kind: 'open', url: 'https://www.linkedin.com/jobs/', title: 'Jobs | LinkedIn' },
    { kind: 'type', target: 'combobox "Search by title, skill, or company"', value: 'FDE manager' },
    { kind: 'key', key: 'Enter' },
    { kind: 'click', target: 'button "Easy Apply"' },
    { kind: 'type', target: 'textbox "Password"', value: '(password, not recorded)' },
  ];
  const model = (text: string) => new MockLanguageModelV4({ doStream: async () => ({ stream: convertArrayToReadableStream([
    { type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: text }, { type: 'text-end', id: 't' },
    { type: 'finish', finishReason: { unified: 'stop', raw: 'end_turn' }, usage: { inputTokens: { total: 5 }, outputTokens: { total: 5 } } },
  ] as never) }) });

  it('asks the model with the steps and the note, and returns a draft for the site, never saved by itself', async () => {
    const m = model(JSON.stringify({ name: 'linkedin-easy-apply', description: 'Use when applying to jobs with Easy Apply on LinkedIn.', body: '1. Search jobs.\n2. Click Easy Apply.' }));
    const d = await draftRecipe(m as never, { url: 'https://www.linkedin.com/jobs/', notes: 'how to Easy Apply', steps });
    expect(d).toEqual({ name: 'linkedin-easy-apply', description: 'Use when applying to jobs with Easy Apply on LinkedIn.', body: '1. Search jobs.\n2. Click Easy Apply.', sites: ['linkedin.com'] });
    const prompt = JSON.stringify(m.doStreamCalls[0].prompt);
    expect(prompt).toContain('FDE manager');
    expect(prompt).toContain('how to Easy Apply');
    expect(prompt).toContain('(password, not recorded)');
  });

  it('turns a name the model got wrong into a valid one, and survives text around the JSON', async () => {
    const d = await draftRecipe(model('Here you go:\n```json\n{"name":"LinkedIn Easy Apply!","description":"Use when applying.","body":"1. Go."}\n```') as never, { url: 'https://www.linkedin.com/', steps });
    expect(d.name).toBe('linkedin-easy-apply');
    expect(d.sites).toEqual(['linkedin.com']);
  });

  it('refuses an empty recording', async () => {
    await expect(draftRecipe(model('{}') as never, { url: 'https://x.org/', steps: [] })).rejects.toMatchObject({ status: 400 });
  });
});

describe('the side panel may record and save recipes', () => {
  it('can draft and save a skill, and nothing more about skills', () => {
    expect(panelAllowed('POST', '/api/skills/recording')).toBe(true);
    expect(panelAllowed('POST', '/api/skills')).toBe(true);
    expect(panelAllowed('PUT', '/api/skills/abc')).toBe(false);
    expect(panelAllowed('DELETE', '/api/skills/abc')).toBe(false);
  });
});

describe('a Chrome task on a site gets its recipes from the start', () => {
  it('attaches the recipes for the shared tab’s site, and not for other sites', async () => {
    const { skillsForSession } = await import('@/lib/agent');
    await saveSkill(ana, recipe('rc-example-checkout', ['example.org']));
    const g = globalThis as { __ext?: unknown };
    const tab = (url: string) => { g.__ext = { tabs: () => [{ shareId: 's1', title: 't', url }] }; };
    const session = { id: 'rc-s', userId: 'u1', kind: 'browser', browserId: 'ext:s1', skills: [] } as never;
    try {
      tab('https://shop.example.org/cart');
      expect((await skillsForSession(session)).instructions).toContain('### Skill: rc-example-checkout');
      tab('https://other.net/');
      expect((await skillsForSession(session)).instructions).not.toContain('rc-example-checkout');
    } finally { delete g.__ext; }
  });
});

describe('editing a recipe elsewhere', () => {
  it('keeps its sites when an edit does not mention them (the Skills page form)', async () => {
    const s = await saveSkill(ana, recipe('rc-keep-sites', ['linkedin.com']));
    const edited = await saveSkill(ana, { name: 'rc-keep-sites', description: 'Use when on LinkedIn, edited.', body: '1. Edited.' }, s.id);
    expect(edited.sites).toEqual(['linkedin.com']);
    const cleared = await saveSkill(ana, { ...recipe('rc-keep-sites', []), description: 'Use when anywhere.' }, s.id);
    expect(cleared.sites).toEqual([]); // saying sites: [] on purpose clears them
  });
});
