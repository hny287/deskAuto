import { afterEach, describe, expect, it } from 'vitest';
import { assemblePrompt } from '@/lib/prompts';
import { BASE_PROMPT, BROWSER_PROMPT } from '@/lib/prompt-base';

describe('browser-only sessions', () => {
  const env = { ...process.env };
  afterEach(() => { process.env = { ...env }; });

  it('use the browser prompt instead of the desktop one', () => {
    const p = assemblePrompt({ kind: 'browser' });
    expect(p.startsWith(BROWSER_PROMPT)).toBe(true);
    expect(p).not.toContain(BASE_PROMPT);
    expect(assemblePrompt({}).startsWith(BASE_PROMPT)).toBe(true);
  });

  it('cannot start until Cloudflare is set up', async () => {
    delete process.env.CF_ACCOUNT_ID; delete process.env.CF_API_TOKEN;
    const { createSession } = await import('@/lib/sessions');
    await expect(createSession({ userId: 'u1', kind: 'browser' })).rejects.toMatchObject({ status: 400 });
  });
});
