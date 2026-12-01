import { expect, test } from 'vitest';
import { assemblePrompt } from '@/lib/prompts';
import { AUTONOMY_PROMPT, defaultApproval } from '@/lib/autonomy';

test('the prompt says when to involve the user, from the session, else the preset, else fully autonomous', () => {
  expect(assemblePrompt({})).toContain(AUTONOMY_PROMPT.blocked);
  expect(assemblePrompt({ preset: { id: 'p', autonomy: 'often' } })).toContain(AUTONOMY_PROMPT.often);
  const both = assemblePrompt({ preset: { id: 'p', autonomy: 'often' }, autonomy: 'irreversible' });
  expect(both).toContain(AUTONOMY_PROMPT.irreversible);
  expect(both).not.toContain(AUTONOMY_PROMPT.often);
});

test('tools that change things run without asking only when the session is fully autonomous', () => {
  expect(defaultApproval(true, 'blocked')).toBe('auto');
  expect(defaultApproval(true, 'irreversible')).toBe('ask');
  expect(defaultApproval(true, 'often')).toBe('ask');
  expect(defaultApproval(false, 'often')).toBe('auto');
});
