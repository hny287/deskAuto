import { describe, expect, it } from 'vitest';
import { simulateReadableStream, type LanguageModel } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { createMacRunner } from '../mac/ui/src/agent/loop';
import type { Call, MacIo, ToolResult } from '../mac/ui/src/agent/io';

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
const finish = (r: string) => ({ type: 'finish', finishReason: { unified: r, raw: r }, usage });
const call = (id: string, name: string, input: object) => ({ type: 'tool-call', toolCallId: id, toolName: name, input: JSON.stringify(input) });
const say = (t: string) => [{ type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: t }, { type: 'text-end', id: 't' }];
function scripted(turns: object[][]) {
  const prompts: unknown[] = [];
  let n = 0;
  const model = new MockLanguageModelV4({ doStream: async (o: { prompt: unknown }) => { prompts.push(o.prompt); return { stream: simulateReadableStream({ chunks: [{ type: 'stream-start', warnings: [] }, ...(turns[n++] ?? [...say('ok'), finish('stop')])] as never[] }) }; } } as never);
  return { model: model as unknown as LanguageModel, prompts };
}
const ok = (text: string, x: Partial<ToolResult> = {}): ToolResult => ({ ok: true, text, timing: { act_ms: 0, settle_ms: 0, look_ms: 0 }, pointer: null, change: '1 item changed', screenshot: null, needs: null, data: null, ...x });
function io(handle: (c: Call) => ToolResult, confirms: string[] = [], answer = true): { io: MacIo; tools: Call[] } {
  const tools: Call[] = [];
  return {
    tools,
    io: {
      toolSpecs: async () => Object.fromEntries(['mac_read', 'mac_click', 'mac_mark', 'mac_do'].map((n) => [n, { description: n, inputSchema: { type: 'object', properties: {} } }])),
      tool: async (_r, c) => { tools.push(c); return c.name === 'mac_read' ? ok('[3] button "Export"', { change: null }) : handle(c); },
      runBegin: async () => ({ run: 'r', target_window: 1, app: 'Notes', unattended: false }), runEnd: async () => {}, stepSave: async () => {}, waitMs: () => new Promise(() => {}),
      approvalWait: async () => 'approved', confirm: async (_r, q) => { confirms.push(q); return answer; }, tell: async () => {}, fetch: () => fetch,
      cacheFind: async () => null, cacheLearn: async () => {}, notesGet: async () => '', notesSet: async () => {}, setting: async () => null, overlay: async () => {},
    },
  };
}

describe('modes', () => {
  it('ask before each step: the OK comes first, then the action', async () => {
    const m = scripted([[call('c', 'mac_click', { id: 3 }), finish('tool-calls')]]);
    const asked: string[] = [];
    const f = io((c) => (c.args._confirmed ? ok('Clicked') : { ...ok('wait'), ok: false, needs: { need: 'confirm', what: 'Click button "Export"' } }), asked);
    await createMacRunner(f.io, { model: () => m.model }).run({ text: 'export', mode: 'confirm', source: 'local' });
    expect(asked).toEqual(['Click button "Export"?']);
    expect(f.tools.filter((t) => t.name === 'mac_click').map((t) => Boolean(t.args._confirmed))).toEqual([false, true]);
  });
  it('a "no" skips the action and the model hears it', async () => {
    const m = scripted([[call('c', 'mac_click', { id: 3 }), finish('tool-calls')], [...say('ok'), finish('stop')]]);
    const f = io(() => ({ ...ok('wait'), ok: false, needs: { need: 'confirm', what: 'Click button "Export"' } }), [], false);
    await createMacRunner(f.io, { model: () => m.model }).run({ text: 'export', mode: 'confirm', source: 'local' });
    expect(JSON.stringify(m.prompts[1])).toContain('You said no');
  });
  it('show me ends after the marks', async () => {
    const m = scripted([[call('c', 'mac_mark', { target: 3, style: 'circle', text: 'Here' }), finish('tool-calls')], [...say('It is the Export button.'), finish('stop')]]);
    const f = io(() => ok('Marked (circle, 1 target).', { change: null }));
    const r = await createMacRunner(f.io, { model: () => m.model }).run({ text: 'where is export', mode: 'show', source: 'local' });
    expect(r.status).toBe('done');
    expect(JSON.stringify(m.prompts[0])).toContain('Show me: do not act');
  });
  it('do it for me continues from the Show me conversation', async () => {
    const m1 = scripted([[...say('It is the Export button.'), finish('stop')]]);
    const f = io(() => ok('Clicked'));
    const first = await createMacRunner(f.io, { model: () => m1.model }).run({ text: 'where is export', mode: 'show', source: 'local' });
    const m2 = scripted([[...say('Done.'), finish('stop')]]);
    await createMacRunner(f.io, { model: () => m2.model }).run({ text: 'Do it for me', mode: 'do', source: 'local', history: [{ role: 'user', content: 'where is export' }, ...first.messages] });
    expect(JSON.stringify(m2.prompts[0])).toContain('It is the Export button.');
  });
});
