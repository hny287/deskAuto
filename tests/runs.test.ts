import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/sandbox/docker', () => ({
  DockerDesktopSandbox: class { containerId = 'c'; constructor(public o: unknown) {} async start() {} async destroy() {} async streamUrl() { return 'u'; } },
  dockerClient: () => ({}),
}));
const streams: { abort?: AbortSignal; resolve?: () => void }[] = [];
vi.mock('@/lib/agent', () => ({
  buildAgent: async () => ({
    stream: async (_text: string, o: { abortSignal: AbortSignal }) => {
      const s: { abort?: AbortSignal; resolve?: () => void } = { abort: o.abortSignal };
      streams.push(s);
      return {
        fullStream: new ReadableStream({
          start(c) {
            c.enqueue({ type: 'text-delta', payload: { text: 'working' } });
            s.resolve = () => c.close();
            o.abortSignal.addEventListener('abort', () => c.error(Object.assign(new Error('aborted'), { name: 'AbortError' })));
          },
        }),
      };
    },
  }),
}));

import { createSession, killSession, listSessions } from '@/lib/sessions';
import { startRun, stopRun } from '@/lib/runs';

const tick = () => new Promise((r) => setTimeout(r, 10));

beforeEach(async () => { for (const s of listSessions()) await killSession(s.id); streams.length = 0; });

describe('runs', () => {
  it('refuses a second run on the same desktop with 409', async () => {
    const s = await createSession({});
    await startRun(s.id, 'one');
    await expect(startRun(s.id, 'two')).rejects.toMatchObject({ status: 409 });
    expect(s.status).toBe('running');
  });
  it('stops within one tick and frees the session', async () => {
    const s = await createSession({});
    await startRun(s.id, 'go');
    stopRun(s.id);
    await tick();
    expect(s.status).toBe('stopped');
    expect(s.run).toBeUndefined();
  });
  it('ends idle when the model finishes without a tool call', async () => {
    const s = await createSession({});
    await startRun(s.id, 'go');
    await tick();
    streams[0].resolve!();
    await tick();
    expect(s.status).toBe('idle');
    expect(s.events.since(0).some((e) => e.type === 'text')).toBe(true);
  });
  it('404s for an unknown session', async () => {
    await expect(startRun('nope', 'x')).rejects.toMatchObject({ status: 404 });
  });
});
