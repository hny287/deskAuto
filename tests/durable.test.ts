import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'cua-durable-'));

vi.mock('@/lib/sandbox/docker', () => ({
  DockerDesktopSandbox: class { containerId = 'c'; constructor(public o: { sessionId: string; profile?: string }) {} async start() { await (globalThis as { __onStart?: (id: string) => Promise<void> }).__onStart?.(this.o.sessionId); } async destroy() {} async streamUrl() { return 'u'; } },
  dockerClient: () => ({}),
}));
const streamed: { text: string; thread: string }[] = [];
const fail = { build: false };
vi.mock('@/lib/agent', () => ({
  buildAgent: async () => { if (fail.build) { const { HttpError } = await import('@/lib/http'); throw new HttpError(400, 'no model configured for agent'); } return ({
    stream: async (text: string, o: { memory: { thread: string }; abortSignal: AbortSignal }) => {
      streamed.push({ text, thread: o.memory.thread });
      return { fullStream: new ReadableStream({ start(c) { o.abortSignal.addEventListener('abort', () => c.error(new Error('aborted'))); } }) };
    },
  }); },
}));

import { createSession, getSession, killSession, listSessions, shutdownAll } from '@/lib/sessions';
import { startRun, stopRun } from '@/lib/runs';
import { flushEvents, loadEvents, loadRun, saveRun } from '@/lib/persist';
import { resumeRuns, RESUME_PROMPT } from '@/lib/resume';

beforeEach(async () => { for (const s of listSessions()) await killSession(s.id); streamed.length = 0; fail.build = false; });

describe('durable runs', () => {
  it('records the run and every event in the database', async () => {
    const s = await createSession({ title: 'leads', profile: 'sales' });
    await startRun(s.id, 'find 20 leads');
    await flushEvents(s.id);
    expect(await loadRun(s.id)).toMatchObject({ status: 'running', goal: 'find 20 leads', profile: 'sales', title: 'leads' });
    const ev = await loadEvents(s.id);
    expect(ev.map((e) => e.seq)).toEqual(s.events.since(0).map((e) => e.seq));
    stopRun(s.id);
    await new Promise((r) => setTimeout(r, 20));
    expect((await loadRun(s.id))?.status).toBe('stopped');
  });

  it('resumes a run that was running when the app died, on the same session id and profile', async () => {
    await saveRun({ sessionId: 'crashed-1', title: 'leads', profile: 'sales', presetId: null, modelConfigId: null, goal: 'find 20 leads', status: 'running', steps: 7 });
    const ids = await resumeRuns();
    expect(ids).toEqual(['crashed-1']);
    const s = getSession('crashed-1')!;
    expect(s.profile).toBe('sales');
    expect(s.status).toBe('running');
    expect(streamed).toEqual([{ text: `find 20 leads\n\n${RESUME_PROMPT}`, thread: 'crashed-1' }]);
  });

  it('continues the event numbering after a resume', async () => {
    const s = await createSession({ title: 'x' });
    await startRun(s.id, 'go');
    await flushEvents(s.id);
    const lastSeq = s.events.since(0).at(-1)!.seq;
    await killSession(s.id); // like a crash: the run row still says running
    await saveRun({ ...(await loadRun(s.id))!, status: 'running' });
    await resumeRuns();
    const again = getSession(s.id)!;
    expect(again.events.since(0)[0].seq).toBe(1);
    expect(again.events.since(lastSeq)[0].seq).toBe(lastSeq + 1);
  });

  it('leaves finished runs alone', async () => {
    await saveRun({ sessionId: 'done-1', title: 't', profile: null, presetId: null, modelConfigId: null, goal: 'g', status: 'idle', steps: 3 });
    expect(await resumeRuns()).not.toContain('done-1');
  });

  it('a normal shutdown leaves running runs resumable', async () => {
    const s = await createSession({ title: 'long job' });
    await startRun(s.id, 'keep going');
    await shutdownAll();
    await new Promise((r) => setTimeout(r, 20));
    expect((await loadRun(s.id))?.status).toBe('running');
  });

  it('closing a desktop yourself stops its run for good (no resume after restart)', async () => {
    const s = await createSession({ title: 'closed by user' });
    await startRun(s.id, 'something');
    await killSession(s.id);
    await new Promise((r) => setTimeout(r, 20));
    expect((await loadRun(s.id))?.status).toBe('stopped');
    expect(await resumeRuns()).not.toContain(s.id);
  });

  it('a resume that cannot start shows as an error with the reason', async () => {
    fail.build = true;
    await saveRun({ sessionId: 'no-model-1', title: 't', profile: null, presetId: null, modelConfigId: null, goal: 'g', status: 'running', steps: 1 });
    expect(await resumeRuns()).not.toContain('no-model-1');
    const s = getSession('no-model-1')!;
    expect(s.status).toBe('error');
    expect(s.events.since(0).some((e) => e.type === 'error' && e.message.includes('no model configured'))).toBe(true);
  });

  it('a resumed session still keeps withheld screenshots out of the prompt', async () => {
    const history = [{ seq: 1, at: new Date().toISOString(), type: 'tool_result', callId: 'k1', ok: true, summary: '[screenshot withheld after type_secret]' }];
    const s = await createSession({}, { id: 'restored-1', history: history as never });
    expect([...(s.withheld ?? [])]).toEqual(['k1']);
  });

  it('a message sent during a resume does not mark the live run as failed', async () => {
    await saveRun({ sessionId: 'race-1', title: 't', profile: null, presetId: null, modelConfigId: null, goal: 'g', status: 'running', steps: 1 });
    // the user's message lands while resume is bringing the desktop up
    (globalThis as { __onStart?: (id: string) => Promise<void> }).__onStart = async (id) => { if (id === 'race-1') await startRun(id, 'user message'); };
    try {
      expect(await resumeRuns()).not.toContain('race-1');
      const s = getSession('race-1')!;
      expect(s.status).toBe('running');
      expect(s.events.since(0).some((e) => e.type === 'error')).toBe(false);
    } finally { delete (globalThis as { __onStart?: unknown }).__onStart; }
  });

  it('a resumed run keeps the integrations and session instructions it started with', async () => {
    const s = await createSession({ title: 'x', integrationIds: ['int-a'] });
    s.instructions = 'Only accounts A to M.';
    await startRun(s.id, 'go');
    await killSession(s.id, { keepRun: true });
    await resumeRuns();
    const again = getSession(s.id)!;
    expect(again.integrationIds).toEqual(['int-a']);
    expect(again.instructions).toBe('Only accounts A to M.');
  });
});
