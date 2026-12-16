import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MockLanguageModelV4, convertArrayToReadableStream } from 'ai/test';
import { chromeRun, leanPrompt } from '../lib/ext-agent';
import { answer } from '../lib/approvals';
import type { Session } from '../lib/sessions';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

type Msg = Record<string, unknown> & { type: string };
let sent: Msg[];
let relay: { toShare: (u: string, s: string, m: Msg) => boolean; onAgent?: (shareId: string, userId: string, m: Msg) => void; onEnd?: (shareId: string, reason: string) => void };
const g = globalThis as { __ext?: unknown };
beforeEach(() => { sent = []; relay = { toShare: (u, s, m) => { if (u !== 'u1' || s !== 'sh1') return false; sent.push(m); return true; } }; g.__ext = relay; });
afterEach(() => { delete g.__ext; });

const session = () => ({ id: 's1', userId: 'u1', browserId: 'ext:sh1', events: [], run: { abort: new AbortController(), startedAt: 0 }, status: 'running' } as unknown as Session);
const until = async (f: () => boolean) => { for (let i = 0; i < 1000 && !f(); i++) await new Promise((r) => setTimeout(r, 5)); expect(f()).toBe(true); };
const model = () => new MockLanguageModelV4({
  doStream: async () => ({ stream: convertArrayToReadableStream([
    { type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'Hi' }, { type: 'text-end', id: 't' },
    { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: { inputTokens: { total: 5 }, outputTokens: { total: 1 } } },
  ] as never) }),
});
async function readAll(stream: ReadableStream<{ type: string; payload?: Record<string, unknown> }>) {
  const out: { type: string; payload?: Record<string, unknown> }[] = [];
  const r = stream.getReader();
  for (;;) { const { done, value } = await r.read(); if (done) return out; out.push(value); }
}

describe('a run in your Chrome, its agent loop in the extension', () => {
  it('asks the extension to run, with the instructions, the history and the server tools', () => {
    const s = session();
    chromeRun(s, { model: model() as never, instructions: 'Be good.', text: 'What is here?', abort: new AbortController().signal });
    expect(sent[0]).toMatchObject({ type: 'agent-run', instructions: 'Be good.', text: 'What is here?', history: [] });
    expect(Object.keys(sent[0].tools as object).sort()).toEqual(['ask_user', 'notebook_read', 'notebook_update']);
  });

  it("sends each server tool's own JSON Schema, a connection's included, and the tools the preset turns off", () => {
    const search = createTool({ id: 'web_search', description: 'Search the web', inputSchema: z.object({ query: z.string().describe('What to look for') }), execute: async () => [] });
    chromeRun(session(), { model: model() as never, instructions: '', text: 'x', abort: new AbortController().signal, tools: { web_search: search } as never, disabled: ['browser_screenshot'] });
    const tools = sent[0].tools as Record<string, { description: string; inputSchema: Record<string, unknown> }>;
    expect(tools.web_search).toEqual({ description: 'Search the web', inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'What to look for' } }, required: ['query'], additionalProperties: false } });
    expect(sent[0].disabled).toEqual(['browser_screenshot']);
  });

  it('the default server tools carry their schemas too', () => {
    chromeRun(session(), { model: model() as never, instructions: '', text: 'x', abort: new AbortController().signal });
    const tools = sent[0].tools as Record<string, { inputSchema: { required?: string[] } }>;
    expect(tools.ask_user.inputSchema.required).toEqual(['question']);
    expect(tools.notebook_update.inputSchema.required).toEqual(['markdown']);
  });

  it('refuses when the tab is no longer shared', () => {
    const s = { ...session(), browserId: 'ext:gone' } as Session;
    expect(() => chromeRun(s, { model: model() as never, instructions: '', text: 'x', abort: new AbortController().signal })).toThrow(/no longer shared/);
  });

  it("answers the extension's model calls with the session's model, part by part", async () => {
    const m = model();
    chromeRun(session(), { model: m as never, instructions: '', text: 'x', abort: new AbortController().signal });
    const runId = sent[0].runId;
    relay.onAgent!('sh1', 'u1', { type: 'agent-model', runId, callId: 'c1', options: { prompt: [{ role: 'user', content: [{ type: 'text', text: 'x' }] }] } });
    await until(() => sent.some((x) => x.type === 'agent-model-end'));
    expect(sent.filter((x) => x.type === 'agent-model-part').map((x) => (x.part as Msg).type)).toEqual(['text-start', 'text-delta', 'text-end', 'finish']);
    expect(m.doStreamCalls).toHaveLength(1);
  });

  it('ignores messages from another share or person', async () => {
    const m = model();
    chromeRun(session(), { model: m as never, instructions: '', text: 'x', abort: new AbortController().signal });
    const runId = sent[0].runId;
    relay.onAgent!('other', 'u1', { type: 'agent-model', runId, callId: 'c1', options: { prompt: [] } });
    relay.onAgent!('sh1', 'u2', { type: 'agent-model', runId, callId: 'c2', options: { prompt: [] } });
    await new Promise((r) => setTimeout(r, 30));
    expect(m.doStreamCalls).toHaveLength(0);
  });

  it("turns the extension's progress into run chunks, and keeps the conversation for the next message", async () => {
    const s = session();
    const stream = chromeRun(s, { model: model() as never, instructions: '', text: 'Find jobs', abort: new AbortController().signal });
    const runId = sent[0].runId;
    const part = (p: Msg) => relay.onAgent!('sh1', 'u1', { type: 'agent-part', runId, part: p });
    part({ type: 'tool-call', toolCallId: 't1', toolName: 'browser_read', input: {} });
    part({ type: 'tool-result', toolCallId: 't1', toolName: 'browser_read', output: { url: 'u' } });
    part({ type: 'text-delta', id: 'a', text: 'Done.' });
    part({ type: 'finish-step', finishReason: 'stop', usage: { inputTokens: 10, outputTokens: 2 } });
    relay.onAgent!('sh1', 'u1', { type: 'agent-end', runId, messages: [{ role: 'assistant', content: 'Done.' }] });
    const chunks = await readAll(stream as never);
    expect(chunks.map((c) => c.type)).toEqual(['tool-call', 'tool-result', 'text-delta', 'step-finish']);
    expect(chunks[0].payload).toEqual({ toolCallId: 't1', toolName: 'browser_read', args: {} });
    expect(chunks[3].payload).toMatchObject({ usage: { inputTokens: 10, outputTokens: 2 } });
    expect(s.chromeMessages).toEqual([{ role: 'user', content: 'Find jobs' }, { role: 'assistant', content: 'Done.' }]);
  });

  it('runs ask_user on the server and sends the answer back', async () => {
    const s = session();
    chromeRun(s, { model: model() as never, instructions: '', text: 'x', abort: new AbortController().signal });
    const runId = sent[0].runId;
    relay.onAgent!('sh1', 'u1', { type: 'agent-tool', runId, callId: 'q1', name: 'ask_user', args: { question: 'Which city?' } });
    await until(() => (s.events as unknown as { type: string }[]).some((e) => e.type === 'ask_user'));
    answer('q1', { answer: 'Hyderabad' });
    await until(() => sent.some((x) => x.type === 'agent-tool-result'));
    expect(sent.find((x) => x.type === 'agent-tool-result')).toEqual({ type: 'agent-tool-result', callId: 'q1', result: { answer: 'Hyderabad' } });
  });

  it('ends with an error when the tab stops being shared, and stops the extension when the run is stopped', async () => {
    const abort = new AbortController();
    const stream = chromeRun(session(), { model: model() as never, instructions: '', text: 'x', abort: abort.signal });
    relay.onEnd!('sh1', 'You took your Chrome tab back.');
    const chunks = await readAll(stream as never);
    expect(chunks).toEqual([{ type: 'error', payload: { error: 'You took your Chrome tab back.' } }]);
    const stream2 = chromeRun(session(), { model: model() as never, instructions: '', text: 'x', abort: abort.signal });
    void stream2;
    const ac = new AbortController();
    chromeRun(session(), { model: model() as never, instructions: '', text: 'x', abort: ac.signal });
    const runId = sent.at(-1)!.runId;
    ac.abort();
    expect(sent.at(-1)).toEqual({ type: 'agent-stop', runId });
  });
});

describe("a step's picture, for the chat", () => {
  it('becomes the step screenshot, and its text stays the summary', async () => {
    const stream = chromeRun(session(), { model: model() as never, instructions: '', text: 'x', abort: new AbortController().signal });
    const runId = sent.at(-1)!.runId;
    relay.onAgent!('sh1', 'u1', { type: 'agent-part', runId, part: { type: 'tool-result', toolCallId: 't1', toolName: 'browser_click', output: { ok: true, change: 'A dialog opened.', __view: 'AAAA' } } });
    relay.onAgent!('sh1', 'u1', { type: 'agent-end', runId, messages: [] });
    const [c] = await readAll(stream as never);
    expect(c.payload?.result).toEqual({ __workspaceMedia: true, text: '{"ok":true,"change":"A dialog opened."}', mediaType: 'image/jpeg', data: 'AAAA' });
  });
});

describe('step timing forensics', () => {
  it('a step’s timing goes into the step, not into its summary', async () => {
    const stream = chromeRun(session(), { model: model() as never, instructions: '', text: 'x', abort: new AbortController().signal });
    const runId = sent.at(-1)!.runId;
    relay.onAgent!('sh1', 'u1', { type: 'agent-part', runId, part: { type: 'tool-result', toolCallId: 't1', toolName: 'browser_click', output: { line: '[ok] click', __timing: { act: 300, settle: 90, total: 600 }, __pointer: { x: 10, y: 20, vw: 800, vh: 600 }, __view: 'AAAA' } } });
    relay.onAgent!('sh1', 'u1', { type: 'agent-part', runId, part: { type: 'tool-result', toolCallId: 't2', toolName: 'browser_find', output: { matches: 'x', __timing: { total: 40 } } } });
    relay.onAgent!('sh1', 'u1', { type: 'agent-end', runId, messages: [] });
    const [a, b] = await readAll(stream as never);
    const { mapChunk } = await import('../lib/runs');
    expect(a.payload?.timing).toEqual({ act: 300, settle: 90, total: 600 });
    expect(JSON.stringify(a.payload?.result)).not.toContain('__timing');
    expect(a.payload?.pointer).toEqual({ x: 10, y: 20, vw: 800, vh: 600 });
    expect(JSON.stringify(a.payload?.result)).not.toContain('__pointer');
    expect(mapChunk(a as never, { step: 0, saveImage: () => 'i' })).toMatchObject({ type: 'tool_result', screenshotId: 'i', pointer: { x: 10, y: 20 } });
    expect(b.payload).toMatchObject({ timing: { total: 40 }, result: { matches: 'x' } });
    expect(mapChunk(b as never, { step: 0, saveImage: () => 'i' })).toMatchObject({ type: 'tool_result', timing: { total: 40 } });
  });
});

describe('a model that ends its turn without a reply', () => {
  it('says so instead of showing nothing (a refusal, or an empty answer)', async () => {
    for (const [finishReason, rawFinishReason, want] of [['content-filter', 'refusal', /declined/], ['stop', 'end_turn', /without a reply/]] as const) {
      sent.length = 0;
      const stream = chromeRun(session(), { model: model() as never, instructions: '', text: 'x', abort: new AbortController().signal });
      const runId = sent[0].runId;
      relay.onAgent!('sh1', 'u1', { type: 'agent-part', runId, part: { type: 'finish-step', finishReason, rawFinishReason, usage: { inputTokens: 3868, outputTokens: 0 } } });
      relay.onAgent!('sh1', 'u1', { type: 'agent-end', runId, messages: [] });
      const chunks = await readAll(stream as never);
      expect(chunks.map((c) => c.type)).toEqual(['step-finish', 'error']);
      expect(String(chunks[1].payload?.error)).toMatch(want);
    }
  });

  it('a step that only calls tools is fine', async () => {
    const stream = chromeRun(session(), { model: model() as never, instructions: '', text: 'x', abort: new AbortController().signal });
    const runId = sent.at(-1)!.runId;
    relay.onAgent!('sh1', 'u1', { type: 'agent-part', runId, part: { type: 'finish-step', finishReason: 'tool-calls', usage: { inputTokens: 5, outputTokens: 20 } } });
    relay.onAgent!('sh1', 'u1', { type: 'agent-end', runId, messages: [] });
    expect((await readAll(stream as never)).map((c) => c.type)).toEqual(['step-finish']);
  });
});

describe('lean context', () => {
  const look = (id: string, tool: string, line: string) => ({ role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: tool, output: { type: 'text', value: `${line}\n[state] Jobs | https://x\n[12] button "Apply"\n[/state]` } }] });
  it('keeps the page state of the two newest steps; older steps keep only their outcome line', () => {
    const out = leanPrompt([look('a', 'browser_read', ''), look('b', 'browser_click', '[ok] click [12] button "Apply" -> page changed'), look('c', 'browser_fill', '[ok] type [3] textbox -> no change'), look('d', 'browser_read', '')] as never) as unknown as { content: { output: { type: string; value: string } }[] }[];
    expect(out[0].content[0].output.value).toBe('(an earlier look at the page, left out to keep the conversation short)');
    expect(out[1].content[0].output.value).toBe('[ok] click [12] button "Apply" -> page changed\n(the page state then is left out; the newest one is below)');
    expect(out[2].content[0].output.value).toContain('[state]');
    expect(out[3].content[0].output.value).toContain('[state]');
  });

  it('keeps only the newest screenshot', () => {
    const shot = (id: string) => ({ role: 'tool', content: [{ type: 'tool-result', toolCallId: id, toolName: 'browser_screenshot', output: { type: 'content', value: [{ type: 'image-data', data: 'AAAA', mediaType: 'image/jpeg' }] } }] });
    const out = leanPrompt([shot('a'), shot('b')] as never) as unknown as { content: { output: { type: string } }[] }[];
    expect(out[0].content[0].output).toEqual({ type: 'text', value: 'An earlier screenshot, left out to keep the conversation short. Take another for what is there now.' });
    expect(out[1].content[0].output.type).toBe('content');
  });
});
