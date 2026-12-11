import { describe, expect, it } from 'vitest';
import { pruneScreenshots, dropEmptyImages } from '@/lib/context';

const shot = (n: number) => ({ type: 'content', value: [{ type: 'text', text: `Screen ${n}` }, { type: 'file', data: { type: 'data', data: 'AAAA' }, mediaType: 'image/png' }] });
const tool = (id: string, output: unknown) => ({ role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'mastra_workspace_computer_screenshot', output }] });
const outputs = (p: ReturnType<typeof tool>[]) => p.map((m) => m.content[0].output);

describe('pruneScreenshots', () => {
  it('keeps the newest 3 screenshots as images and captions the older ones', () => {
    const out = pruneScreenshots([1, 2, 3, 4, 5].map((n) => tool(`c${n}`, shot(n))) as never, 3, 1) as unknown as ReturnType<typeof tool>[];
    const o = outputs(out);
    expect(o.slice(2)).toEqual([shot(3), shot(4), shot(5)]);
    expect(o[0]).toEqual({ type: 'text', value: '[earlier screenshot, no longer shown] Screen 1' });
    expect(o[1]).toEqual({ type: 'text', value: '[earlier screenshot, no longer shown] Screen 2' });
  });
  it('leaves text results and short histories alone', () => {
    const input = [tool('a', { type: 'text', value: 'ok' }), tool('b', shot(1))];
    expect(outputs(pruneScreenshots(input as never) as never)).toEqual([{ type: 'text', value: 'ok' }, shot(1)]);
  });
  it('does not mutate the prompt it was given', () => {
    const input = [1, 2, 3, 4].map((n) => tool(`c${n}`, shot(n)));
    pruneScreenshots(input as never);
    expect(outputs(input)[0]).toEqual(shot(1));
  });
});

describe('withheldResults', () => {
  it('replaces the named tool results with a notice and leaves others', async () => {
    const { withheldResults } = await import('@/lib/context');
    const prompt = [tool('a', shot(1)), tool('b', shot(2))];
    const out = withheldResults(prompt as never, new Set(['a'])) as unknown as ReturnType<typeof tool>[];
    expect(outputs(out)).toEqual([{ type: 'text', value: '[screenshot withheld after type_secret]' }, shot(2)]);
  });
});

describe('dropEarlierReasoning', () => {
  it('drops thinking from exchanges before the latest user message and keeps the current one', async () => {
    const { dropEarlierReasoning } = await import('@/lib/context');
    const think = (t: string) => ({ type: 'reasoning', text: t, providerOptions: { anthropic: { signature: 'sig' } } });
    const prompt = [
      { role: 'system', content: 'S' },
      { role: 'user', content: [{ type: 'text', text: 'first task' }] },
      { role: 'assistant', content: [think('old'), { type: 'tool-call', toolCallId: 'a', toolName: 'x', input: {} }] },
      { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'a', toolName: 'x', output: { type: 'text', value: 'ok' } }] },
      { role: 'assistant', content: [think('only thinking')] },
      { role: 'user', content: [{ type: 'text', text: 'follow-up' }] },
      { role: 'assistant', content: [think('current'), { type: 'tool-call', toolCallId: 'b', toolName: 'x', input: {} }] },
      { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'b', toolName: 'x', output: { type: 'text', value: 'ok' } }] },
    ];
    const out = dropEarlierReasoning(prompt as never) as unknown as typeof prompt;
    const text = JSON.stringify(out);
    expect(text).not.toContain('"old"');
    expect(text).not.toContain('only thinking');
    expect(text).toContain('"current"');
    expect(out.filter((m) => m.role === 'assistant')).toHaveLength(2); // the thinking-only message is gone
    expect(JSON.stringify(prompt)).toContain('"old"'); // input untouched
  });
});

describe('stepped screenshot window (keeps the prompt cache)', () => {
  const tool = (id: string, n: number) => ({ role: 'tool', content: [{ type: 'tool-result', toolCallId: id, output: { type: 'content', value: [{ type: 'image-data', data: `img${n}` }] } }] });
  const shown = (p: unknown[]) => (p as ReturnType<typeof tool>[]).filter((m) => m.content[0].output.type === 'content').length;
  it('drops the oldest screenshots 4 at a time, so earlier messages change only every 4 screenshots', async () => {
    const { pruneScreenshots } = await import('@/lib/context');
    const counts = [3, 4, 5, 6, 7, 8, 10, 11].map((n) => shown(pruneScreenshots(Array.from({ length: n }, (_, i) => tool(`c${i}`, i)) as never) as never));
    expect(counts).toEqual([3, 4, 5, 6, 3, 4, 6, 3]);
  });
});

describe('cache breakpoint', () => {
  it('marks the last leading system message for Anthropic prompt caching', async () => {
    const { markCache } = await import('@/lib/context');
    const out = markCache([{ role: 'system', content: 'a' }, { role: 'system', content: 'b' }, { role: 'user', content: 'hi' }]) as { providerOptions?: unknown }[];
    expect(out[0].providerOptions).toBeUndefined();
    expect(out[1].providerOptions).toEqual({ anthropic: { cacheControl: { type: 'ephemeral' } } });
    expect(out[2].providerOptions).toBeUndefined();
  });
});

it('an empty screenshot becomes text, so the provider does not reject the whole prompt', () => {
  const img = (data: string) => ({ role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c', output: { type: 'content', value: [{ type: 'text', text: 'x' }, { type: 'media', data, mediaType: 'image/png' }] } }] });
  const [bad] = dropEmptyImages([img('')]) as unknown as { content: { output: unknown }[] }[];
  expect(bad.content[0].output).toEqual({ type: 'text', value: '[screenshot failed]' });
  const ok = [img('AAAA')];
  expect(dropEmptyImages(ok)).toEqual(ok);
});
