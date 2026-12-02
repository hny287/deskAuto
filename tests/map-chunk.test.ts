import { describe, expect, it } from 'vitest';
import { mapChunk, layerOf } from '@/lib/runs';

const ctx = () => {
  const saved: Buffer[] = [];
  return { saved, c: { step: 3, saveImage: (b: Buffer) => { saved.push(b); return `s${saved.length}`; } } };
};

describe('mapChunk', () => {
  it('streams model text', () => {
    expect(mapChunk({ type: 'text-delta', payload: { text: 'hi' } }, ctx().c)).toEqual({ type: 'text', delta: 'hi' });
  });
  it('turns a tool call into a tool event', () => {
    expect(mapChunk({ type: 'tool-call', payload: { toolCallId: 'c1', toolName: 'run_command', args: { command: 'ls' } } }, ctx().c))
      .toEqual({ type: 'tool', callId: 'c1', name: 'run_command', args: { command: 'ls' } });
  });
  it('stores a screenshot result and points the event at it', () => {
    const { saved, c } = ctx();
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const e = mapChunk({ type: 'tool-result', payload: { toolCallId: 'c2', toolName: 'mastra_workspace_computer_click', result: { __workspaceMedia: true, text: 'Clicked at 10, 20', mediaType: 'image/png', data: png.toString('base64') } } }, c);
    expect(e).toEqual({ type: 'tool_result', callId: 'c2', ok: true, summary: 'Clicked at 10, 20', screenshotId: 's1' });
    expect(saved[0]).toEqual(png);
  });
  it('summarises plain results and keeps them short', () => {
    const e = mapChunk({ type: 'tool-result', payload: { toolCallId: 'c3', toolName: 'run_command', result: 'x'.repeat(1000) } }, ctx().c);
    expect(e).toMatchObject({ type: 'tool_result', callId: 'c3', ok: true });
    expect((e as { summary: string }).summary.length).toBeLessThanOrEqual(301);
  });
  it('marks failed tool results', () => {
    expect(mapChunk({ type: 'tool-error', payload: { toolCallId: 'c4', toolName: 'run_command', error: new Error('boom') } }, ctx().c))
      .toEqual({ type: 'tool_result', callId: 'c4', ok: false, summary: 'boom' });
  });
  it('reports token usage per step', () => {
    expect(mapChunk({ type: 'step-finish', payload: { output: { usage: { inputTokens: 120, outputTokens: 7 } } } }, ctx().c))
      .toEqual({ type: 'usage', inputTokens: 120, outputTokens: 7, step: 3 });
  });
  it('passes errors through', () => {
    expect(mapChunk({ type: 'error', payload: { error: new Error('rate limited') } }, ctx().c)).toEqual({ type: 'error', message: 'rate limited' });
  });
  it('ignores chunk types the UI does not show', () => {
    expect(mapChunk({ type: 'reasoning-delta', payload: { text: 'hmm' } }, ctx().c)).toEqual({ type: 'thinking', delta: 'hmm' }); // thinking is kept for the trace
    expect(mapChunk({ type: 'start' }, ctx().c)).toBeNull();
  });
});

describe('layerOf', () => {
  it('tags each tool with its layer', () => {
    expect(layerOf('run_command')).toBe('shell');
    expect(layerOf('mastra_workspace_get_process_output')).toBe('shell');
    expect(layerOf('browser_read')).toBe('browser');
    expect(layerOf('mastra_workspace_computer_click')).toBe('screen');
    expect(layerOf('notebook_update')).toBe('other');
  });
});
