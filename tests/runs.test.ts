import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/sandbox/docker', () => ({
  DockerDesktopSandbox: class { containerId = 'c'; constructor(public o: unknown) {} async start() {} async destroy() {} async streamUrl() { return 'u'; } info() { return { containerId: 'c', novncPort: 1, cdpPort: 2 }; } },
  dockerClient: () => ({}),
}));
const streams: { abort?: AbortSignal; resolve?: () => void }[] = [];
const flags = { failSave: false, slowBuild: 0 };
vi.mock('@/lib/persist', async (orig) => {
  const real = await orig<typeof import('@/lib/persist')>();
  return { ...real, saveRun: async (...a: Parameters<typeof real.saveRun>) => { if (flags.failSave) throw new Error('disk full'); return real.saveRun(...a); } };
});
vi.mock('@/lib/agent', () => ({
  buildAgent: async () => { if (flags.slowBuild) await new Promise((r) => setTimeout(r, flags.slowBuild)); return ({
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
  }); },
}));

import { createSession, killSession, listSessions } from '@/lib/sessions';
import { startRun, stopRun } from '@/lib/runs';
import { loadRun } from '@/lib/persist';

const tick = () => new Promise((r) => setTimeout(r, 10));

beforeEach(async () => { for (const s of listSessions()) await killSession(s.id); streams.length = 0; flags.failSave = false; flags.slowBuild = 0; });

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
    for (let i = 0; i < 50 && s.status !== 'stopped'; i++) await tick(); // bounded: a stop must land within 500 ms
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

  it('a desktop closed while its run is starting stays closed (no resurrection on restart)', async () => {
    flags.slowBuild = 50;
    const s = await createSession({});
    const run = startRun(s.id, 'go');
    await new Promise((r) => setTimeout(r, 5));
    await killSession(s.id);
    await expect(run).rejects.toMatchObject({ status: 409 });
    expect((await loadRun(s.id))?.status ?? 'stopped').toBe('stopped');
    expect(streams).toHaveLength(0);
  });
  it('a failed database write does not leave the desktop refusing every message', async () => {
    const s = await createSession({});
    flags.failSave = true;
    await expect(startRun(s.id, 'one')).rejects.toBeTruthy();
    expect(s.run).toBeUndefined();
    flags.failSave = false;
    await expect(startRun(s.id, 'two')).resolves.toBeUndefined();
  });
});

describe('usage per model call', () => {
  it('records the model, cached and reasoning tokens, and how long the call took', async () => {
    const { mapChunk } = await import('@/lib/runs');
    const ctx = { step: 1, saveImage: () => 'x', model: 'anthropic:claude-haiku-5-5', stepStartedAt: Date.now() - 1500 };
    const ev = mapChunk({ type: 'step-finish', payload: { output: { usage: { inputTokens: 900, outputTokens: 40, cachedInputTokens: 600, reasoningTokens: 12 } } } }, ctx);
    expect(ev).toMatchObject({ type: 'usage', inputTokens: 900, outputTokens: 40, cachedTokens: 600, reasoningTokens: 12, model: 'anthropic:claude-haiku-5-5' });
    expect((ev as { ms: number }).ms).toBeGreaterThanOrEqual(1500);
    expect(ctx.stepStartedAt).toBeGreaterThan(Date.now() - 100); // the next call is timed from here
  });
});

describe('thinking', () => {
  it('keeps the model’s reasoning as thinking events', async () => {
    const { mapChunk } = await import('@/lib/runs');
    const ctx = { step: 0, saveImage: () => 'x' };
    expect(mapChunk({ type: 'reasoning-delta', payload: { text: 'The login page wants the root email.' } }, ctx)).toEqual({ type: 'thinking', delta: 'The login page wants the root email.' });
    expect(mapChunk({ type: 'reasoning-delta', payload: { text: '' } }, ctx)).toBeNull();
  });
});

describe('prompt cache usage', () => {
  it('records cache reads and writes from the step usage', async () => {
    const { mapChunk } = await import('@/lib/runs');
    const ev = mapChunk({ type: 'step-finish', payload: { output: { usage: { inputTokens: 3000, outputTokens: 10, cachedInputTokens: 2000, cacheCreationInputTokens: 900 } } } }, { step: 1, saveImage: () => 'x' });
    expect(ev).toMatchObject({ type: 'usage', inputTokens: 3000, cachedTokens: 2000, cacheWriteTokens: 900 });
  });
});
