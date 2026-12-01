import { describe, expect, it } from 'vitest';
import { assemblePrompt, renderTemplate, templateVars, savePreset, listPresets, defaultPreset } from '@/lib/prompts';
import { AUTONOMY_PROMPT } from '@/lib/autonomy';
import { BASE_PROMPT } from '@/lib/prompt-base';

describe('prompt assembly', () => {
  it('is base prompt, then preset, then session instructions', () => {
    const p = assemblePrompt({ preset: { id: 'p', name: 'Careful', instructions: 'Go slow.' } as never, sessionInstructions: 'Use profile sales.' });
    expect(p.startsWith(BASE_PROMPT)).toBe(true);
    expect(p.indexOf('## Preset: Careful\nGo slow.')).toBeGreaterThan(BASE_PROMPT.length - 1);
    expect(p.indexOf('## Instructions for this session\nUse profile sales.')).toBeGreaterThan(p.indexOf('Go slow.'));
  });
  it('is the base prompt plus the default autonomy with nothing else set', () => {
    expect(assemblePrompt({})).toBe(`${BASE_PROMPT}\n\n${AUTONOMY_PROMPT.blocked}`);
  });
});

describe('templates', () => {
  it('fills variables', () => {
    expect(renderTemplate('Hi {{name}}', { name: 'A' })).toBe('Hi A');
    expect(renderTemplate('Find {{ count }} {{role}} in {{city}}', { count: '20', role: 'CFOs', city: 'Berlin' })).toBe('Find 20 CFOs in Berlin');
  });
  it('refuses to send with a missing variable', () => {
    expect(() => renderTemplate('Hi {{name}}', {})).toThrow('missing variable: name');
  });
  it('lists variables once, in order', () => {
    expect(templateVars('{{a}} {{ b }} {{a}}')).toEqual(['a', 'b']);
  });
});

describe('presets', () => {
  it('keeps exactly one default', async () => {
    const a = await savePreset({ name: 'A', instructions: 'a', isDefault: true });
    const b = await savePreset({ name: 'B', instructions: 'b', isDefault: true });
    expect((await listPresets()).filter((p) => p.isDefault).map((p) => p.id)).toEqual([b.id]);
    expect((await defaultPreset())?.id).toBe(b.id);
    expect(a.id).not.toBe(b.id);
  });
});
