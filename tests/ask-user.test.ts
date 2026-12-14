import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/sandbox/docker', () => ({
  DockerDesktopSandbox: class { containerId = 'c'; constructor(public o: unknown) {} async start() {} async destroy() {} async streamUrl() { return 'u'; } info() { return { containerId: 'c', novncPort: 1, cdpPort: 2 }; } },
  dockerClient: () => ({}),
}));
vi.mock('@/lib/persist', () => ({ appendEvent: () => {}, flushEvents: async () => {}, saveRun: async () => {}, updateRun: async () => {}, loadEvents: async () => [] }));
vi.mock('@/lib/profiles', () => ({ touchProfile: async () => {} }));

import { answer, pending, waitFor } from '@/lib/approvals';
import { askUser } from '@/lib/tools/ask-user';
import { createSession, killSession, listSessions } from '@/lib/sessions';

beforeEach(async () => { for (const s of listSessions()) await killSession(s.id); });

describe('approvals', () => {
  it('waitFor resolves with the answer', async () => {
    const p = waitFor('a1');
    expect(pending()).toContain('a1');
    expect(answer('a1', { answer: 'yes' })).toBe(true);
    await expect(p).resolves.toEqual({ answer: 'yes' });
    expect(pending()).not.toContain('a1');
  });
  it('answering an unknown request reports false', () => {
    expect(answer('nope', {})).toBe(false);
  });
  it('a stopped run rejects the wait', async () => {
    const ac = new AbortController();
    const p = waitFor('a2', ac.signal);
    ac.abort();
    await expect(p).rejects.toThrow('stopped');
  });
});

describe('ask_user', () => {
  it('pauses the session until the user answers, then returns the answer', async () => {
    const s = await createSession({});
    s.status = 'running';
    s.run = { abort: new AbortController(), startedAt: Date.now() };
    const tool = askUser(s);
    const result = tool.execute!({ question: 'Enter the 2FA code', choices: undefined }, { toolCallId: 'q1' } as never);
    await new Promise((r) => setTimeout(r, 5));
    expect(s.status).toBe('waiting_for_user');
    expect(s.events.since(0).find((e) => e.type === 'ask_user')).toMatchObject({ callId: 'q1', question: 'Enter the 2FA code' });
    answer('q1', { answer: '123456' });
    await expect(result).resolves.toEqual({ answer: '123456' });
    expect(s.status).toBe('running');
  });
});

describe('asking a user who cannot see the desktop', () => {
  it('carries quick replies and a secret request to the Inbox', async () => {
    const s = await createSession({});
    s.run = { abort: new AbortController(), startedAt: Date.now() };
    const { summarize } = await import('@/lib/steps');
    void askUser(s).execute!({ question: 'Skip the two "not now" leads?', choices: ['Skip them', 'Softer template'] }, { toolCallId: 'q-choices' } as never);
    void askUser(s).execute!({ question: 'I need your LinkedIn password', secretName: 'linkedin_password' }, { toolCallId: 'q-secret' } as never);
    await new Promise((r) => setTimeout(r, 0));
    expect(summarize(s.events.since(0)).pending).toMatchObject([
      { kind: 'ask', callId: 'q-choices', choices: ['Skip them', 'Softer template'] },
      { kind: 'ask', callId: 'q-secret', secretName: 'linkedin_password' },
    ]);
    answer('q-choices', { answer: 'Skip them' }); answer('q-secret', { answer: 'saved' });
  });
  it('tells the agent the user cannot use the desktop and should get quick replies', async () => {
    const { BASE_PROMPT } = await import('@/lib/prompt-base');
    expect(BASE_PROMPT).toContain('watches your screen live but cannot operate it');
    // How to show things on screen is in the computer-use skill, always attached on desktops (lib/skills/builtins.ts).
    const { BUILTIN_SKILLS } = await import('@/lib/skills/builtins');
    expect(BUILTIN_SKILLS.find((x) => x.name === 'computer-use')!.body).toContain("Printing a file's contents in a shell command is not showing it");
    expect(BASE_PROMPT).toMatch(/whole computer, not just a browser/);
    expect(BASE_PROMPT).toContain('quick replies');
    expect(BASE_PROMPT).not.toMatch(/ask the user to take over/i);
  });
});
