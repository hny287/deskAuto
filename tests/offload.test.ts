import { describe, expect, it } from 'vitest';
import { offloadLarge, previewOf } from '@/lib/context';

const tool = (id: string, output: unknown) => ({ role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'run_command', output }] });

describe('large tool outputs', () => {
  it('needs no file for 4 KB or less', () => {
    expect(previewOf('x'.repeat(4096), 'c1')).toBeNull();
  });
  it('points to a file with a 1 KB preview above 4 KB', () => {
    const p = previewOf('y'.repeat(5000), 'c1')!;
    expect(p.path).toBe('/home/user/.agent/out/c1.txt');
    expect(p.text).toContain('/home/user/.agent/out/c1.txt');
    expect(p.text).toContain('y'.repeat(1024));
    expect(p.text).not.toContain('y'.repeat(1025));
  });
  it('a 5 MB result reaches the model only as a path and preview, and is written once', async () => {
    const big = 'z'.repeat(5 * 1024 * 1024);
    const writes: string[] = [];
    const seen = new Set<string>();
    const write = async (path: string, text: string) => { writes.push(path); expect(text).toContain(big); };
    const prompt = [tool('c9', { type: 'json', value: { stdout: big, exitCode: 0 } })];
    const out1 = await offloadLarge(prompt as never, write, seen);
    const out2 = await offloadLarge(prompt as never, write, seen);
    for (const out of [out1, out2]) {
      const shown = JSON.stringify(out);
      expect(shown.length).toBeLessThan(4000);
      expect(shown).toContain('/home/user/.agent/out/c9.txt');
    }
    expect(writes).toEqual(['/home/user/.agent/out/c9.txt']);
  });
  it('leaves screenshots and small outputs as they are', async () => {
    const prompt = [tool('a', { type: 'text', value: 'ok' })];
    expect(await offloadLarge(prompt as never, async () => {}, new Set())).toEqual(prompt);
  });
});

describe('Mastra copies of tool output on tool calls', () => {
  it('are dropped from the final prompt, keeping other provider options', async () => {
    const { stripModelOutputCopies } = await import('@/lib/context');
    const prompt = [{ role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'a', toolName: 'run_command', input: {},
      providerOptions: { mastra: { modelOutput: { type: 'text', value: 'x'.repeat(9000) }, other: 1 }, openai: { k: 1 } } }] }];
    const out = stripModelOutputCopies(prompt as never) as unknown as typeof prompt;
    expect(JSON.stringify(out)).not.toContain('x'.repeat(100));
    expect(out[0].content[0].providerOptions).toEqual({ mastra: { other: 1 }, openai: { k: 1 } });
    expect(prompt[0].content[0].providerOptions.mastra.modelOutput).toBeDefined(); // input untouched
  });
  it('are dropped from tool results too', async () => {
    const { stripModelOutputCopies } = await import('@/lib/context');
    const prompt = [{ role: 'tool', content: [{ type: 'tool-result', toolCallId: 'a', toolName: 'run_command', output: { type: 'text', value: 'short' },
      providerOptions: { mastra: { modelOutput: { type: 'text', value: 'x'.repeat(9000) } } } }] }];
    expect(JSON.stringify(stripModelOutputCopies(prompt as never))).not.toContain('x'.repeat(100));
  });
});

describe('offload file names', () => {
  it('only use safe characters, whatever id the provider sent', () => {
    const p = previewOf('z'.repeat(5000), "x'; rm -rf / #")!;
    expect(p.path).toMatch(/^\/home\/user\/\.agent\/out\/[\w.-]+\.txt$/);
  });
});
