import { describe, expect, it } from 'vitest';
import { BASE_PROMPT, BROWSER_PROMPT, E2B_DESKTOP_PROMPT, chromePrompt } from '@/lib/prompt-base';
import { BUILTIN_SKILLS } from '@/lib/skills/builtins';

const body = (n: string) => BUILTIN_SKILLS.find((s) => s.name === n)!.body;
const prompts: [string, string, string][] = [
  ['BASE_PROMPT', BASE_PROMPT, 'computer-use'], ['E2B_DESKTOP_PROMPT', E2B_DESKTOP_PROMPT, 'computer-use-e2b'],
  ['BROWSER_PROMPT', BROWSER_PROMPT, 'browser-use'], ['chromePrompt', chromePrompt({}), 'chrome-use'],
];

describe('base prompts keep the ground rules; the how-to is in skills', () => {
  it.each(prompts)('%s has the ground rules and names its skill, but no tool how-to', (_n, p, skill) => {
    for (const rule of ['ask_user', 'type_secret', 'present', 'notebook']) expect(p).toContain(rule);
    expect(p).toContain(skill);
    for (const howto of ['browser_click', 'browser_fill', 'run_command', 'press_key']) expect(p).not.toContain(howto);
  });

  it.each([['BROWSER_PROMPT', BROWSER_PROMPT], ['chromePrompt', chromePrompt({})], ['BASE_PROMPT', BASE_PROMPT]])('%s keeps the Vault rule: Sign in only after type_secret, in a later step', (_n, p) => {
    expect(p).toMatch(/only after type_secret has returned, in a later step/);
  });

  it('the skills carry the how-to', () => {
    for (const t of ['browser_read', 'browser_click', 'browser_fill', 'browser_screenshot']) expect(body('browser-use')).toContain(t);
    expect(body('browser-use')).toMatch(/never try a neighbouring ref/);
    expect(body('browser-use')).toMatch(/Nothing changed on the page/);
    for (const t of ['screenshot', 'run_command', 'LibreOffice', 'browser_']) expect(body('computer-use')).toContain(t);
    expect(body('computer-use-e2b')).toContain('no browser_* tools');
    expect(body('chrome-use')).toContain('The page in the tab comes with the user\'s message');
    expect(body('chrome-use')).toContain('search engine');
    expect(body('site-search')).toContain('filters');
    expect(body('sign-in')).toContain('type_secret');
    expect(body('research-and-compare')).toContain('present');
    expect(body('fill-forms')).toContain('browser_fill');
    for (const s of BUILTIN_SKILLS) expect(s.body, s.name).not.toContain('written in Task 2');
  });
});
