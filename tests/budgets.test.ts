import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/sandbox/docker', () => ({
  DockerDesktopSandbox: class { containerId = 'c'; constructor(public o: unknown) {} async start() {} async destroy() {} async streamUrl() { return 'http://127.0.0.1:1/vnc.html?p=1'; } info() { return { containerId: 'c', novncPort: 1, cdpPort: 2 }; } },
  dockerClient: () => ({}),
}));
const seen: { maxSteps?: number; aborted: () => boolean }[] = [];
vi.mock('@/lib/agent', () => ({
  buildAgent: async () => ({
    stream: async (_t: string, o: { maxSteps: number; abortSignal: AbortSignal }) => {
      seen.push({ maxSteps: o.maxSteps, aborted: () => o.abortSignal.aborted });
      let step = 0;
      return {
        fullStream: new ReadableStream({
          async pull(c) {
            if (o.abortSignal.aborted) { c.error(new Error('aborted')); return; }
            if (step++ >= 5) { c.close(); return; } // the model would stop after 5 steps on its own
            await new Promise((r) => setTimeout(r, 2));
            c.enqueue({ type: 'step-finish', payload: { stepResult: { reason: 'tool-calls' }, output: { usage: { inputTokens: 50, outputTokens: 10 } } } });
          },
        }),
      };
    },
  }),
}));

import { createSession, killSession, listSessions } from '@/lib/sessions';
import { startRun } from '@/lib/runs';
import { savePreset } from '@/lib/prompts';

const settle = async (s: { status: string }) => { for (let i = 0; i < 200 && s.status === 'running'; i++) await new Promise((r) => setTimeout(r, 5)); };
beforeEach(async () => { for (const s of listSessions()) await killSession(s.id); seen.length = 0; });

describe('budgets', () => {
  it('a step budget ends the run as budget_exhausted after that many steps', async () => {
    const p = await savePreset({ name: 'Two steps', instructions: '', budgets: { steps: 2 } });
    const s = await createSession({ presetId: p.id });
    await startRun(s.id, 'go');
    await settle(s);
    expect(s.status).toBe('budget_exhausted');
    expect(seen[0].maxSteps).toBe(2);
    expect(s.events.since(0).filter((e) => e.type === 'usage')).toHaveLength(2);
  });
  it('a token budget stops the run once usage passes it', async () => {
    const p = await savePreset({ name: 'Cheap', instructions: '', budgets: { tokens: 100 } });
    const s = await createSession({ presetId: p.id });
    await startRun(s.id, 'go');
    await settle(s);
    expect(s.status).toBe('budget_exhausted');
    expect(s.events.since(0).filter((e) => e.type === 'usage').length).toBe(2); // 60 + 60 > 100
  });
  it('without budgets a run is not capped', async () => {
    const s = await createSession({});
    await startRun(s.id, 'go');
    await settle(s);
    expect(s.status).toBe('idle');
    expect(seen[0].maxSteps).toBe(Number.MAX_SAFE_INTEGER);
    expect(s.events.since(0).filter((e) => e.type === 'usage')).toHaveLength(5);
  });
});
