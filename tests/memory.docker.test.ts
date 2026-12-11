import { afterAll, describe, expect, it, vi } from 'vitest';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';


const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } };
const tool = (id: string, name: string, input: unknown) => [{ type: 'tool-call', toolCallId: id, toolName: name, input: JSON.stringify(input) }];
const calls = [
  tool('n1', 'notebook_update', { markdown: '# Goal\nTake five screenshots\n# Done\nnothing yet' }),
  ...[1, 2, 3, 4, 5].map((i) => tool(`s${i}`, 'mastra_workspace_computer_screenshot', {})),
  tool('big', 'run_command', { command: 'head -c 6000 /dev/zero | tr "\\\\0" x' }),
  [{ type: 'text-start', id: 'x' }, { type: 'text-delta', id: 'x', delta: 'Done.' }, { type: 'text-end', id: 'x' }],
];
let n = 0;
const model = new MockLanguageModelV4({
  doStream: async () => {
    const parts = calls[Math.min(n++, calls.length - 1)];
    const reason = parts[0].type === 'tool-call' ? 'tool-calls' : 'stop';
    return { stream: simulateReadableStream({ chunks: [{ type: 'stream-start', warnings: [] }, ...parts, { type: 'finish', finishReason: { unified: reason, raw: reason }, usage }] as never[] }) };
  },
});
vi.mock('@/lib/providers/configs', async () => {
  const { HttpError } = await import('@/lib/http');
  return {
    resolveModel: async (role: string) => {
      if (role === 'embedder') throw new HttpError(400, 'no model configured for embedder');
      return { config: { id: 'mock', contextWindow: 1_000_000 }, model };
    },
  };
});

import { createSession, killSession, listSessions } from '@/lib/sessions';
import { startRun } from '@/lib/runs';
import { readNotebook } from '@/lib/notebook';
import { DockerDesktopSandbox } from '@/lib/sandbox/docker';

const profile = `mem${Date.now()}`;
afterAll(async () => {
  for (const s of listSessions()) await killSession(s.id);
  await DockerDesktopSandbox.removeProfile(profile).catch(() => {}); // don't leave a test profile behind
}, 60_000);

describe.skipIf(!process.env.DOCKER_TESTS)('memory and context on a real desktop (scripted model)', () => {
  it('keeps the notebook, shows at most 3 screenshots, and offloads big outputs', async () => {
    const s = await createSession({ title: 'memory smoke', profile });
    await startRun(s.id, 'take five screenshots');
    for (let i = 0; i < 600 && s.status !== 'idle' && s.status !== 'error'; i++) await new Promise((r) => setTimeout(r, 100));
    expect(s.events.since(0).filter((e) => e.type === 'error')).toEqual([]);
    expect(s.status).toBe('idle');

    expect(await readNotebook(s.id)).toContain('Take five screenshots');
    expect(s.events.since(0).some((e) => e.type === 'notebook')).toBe(true);

    // The system prompt stays the same for the whole run (providers bind thinking signatures to it).
    const systems = model.doStreamCalls.map((c) => JSON.stringify((c.prompt as { role: string }[]).filter((m) => m.role === 'system')));
    expect(new Set(systems).size).toBe(1);
    // Claude: thinking signed against content we later trim is dropped by the API instead of failing the request
    expect((model.doStreamCalls[0] as { providerOptions?: { anthropic?: unknown } }).providerOptions?.anthropic)
      .toMatchObject({ thinking: { blockBinding: { prefixMismatchBehavior: 'drop_block' } } });
    const prompt = model.doStreamCalls.at(-1)!.prompt as { role: string; content: unknown }[];
    const last = JSON.stringify(prompt);
    const images = prompt.flatMap((m) => (Array.isArray(m.content) ? m.content : []))
      .flatMap((p: { type?: string; output?: { type?: string; value?: unknown } }) => (p.type === 'tool-result' && p.output?.type === 'content' && Array.isArray(p.output.value) ? p.output.value : []))
      .filter((p: { type?: string }) => p.type === 'file' || p.type === 'media');
    expect(last).toContain('Take five screenshots'); // the notebook the agent wrote is still in view
    expect(images).toHaveLength(3);
    expect(last).toContain('earlier screenshot, no longer shown');
    expect(last).toContain('/home/user/.agent/out/big.txt');
    expect(last).not.toContain('x'.repeat(2000));

    const saved = await s.sandbox!.executeCommand!('wc', ['-c', '/home/user/.agent/out/big.txt']);
    expect(Number(saved.stdout.trim().split(" ")[0])).toBe(6000);
  }, 180_000);
});
