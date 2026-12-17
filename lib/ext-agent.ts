/**
 * Your Chrome: the agent loop runs in the extension, next to the tab, and acts on it directly (no Playwright). The
 * server stays in charge of everything else: the model (its keys never leave the server; the extension's model calls
 * come here over its socket and are made with the session's model), the instructions and skills, the tools that need
 * the server (ask_user, the notebook), and the session itself. The extension's progress comes back as the same chunks
 * the run loop reads from Mastra (lib/runs.ts drive), so the step log, costs, budgets and status work unchanged.
 *
 * Messages, over the extension's socket (server/ext-relay.mjs):
 *   server → extension  agent-run { runId, instructions, history, text, tools, maxSteps }, agent-stop { runId },
 *                       agent-model-part / -end / -error { callId }, agent-tool-result { callId, result | error }
 *   extension → server  agent-model { runId, callId, options }, agent-model-abort { callId },
 *                       agent-tool { runId, callId, name, args }, agent-part { runId, part }, agent-end { runId, messages, error? }
 */
import { randomUUID } from 'node:crypto';
import { askUser } from './tools/ask-user';
import { notebookTools } from './agent';
import { redact, secretValues } from './secrets';
import { markCache } from './context';
import { HttpError } from './http';
import type { Session } from './sessions';

type Msg = Record<string, unknown> & { type: string };
type Chunk = { type: string; payload?: Record<string, unknown> };
type Relay = {
  toShare: (userId: string, shareId: string, m: Msg) => boolean;
  onAgent?: (shareId: string, userId: string, m: Msg) => void;
  onEnd?: (shareId: string, reason: string) => void;
};
type ServerTool = { description?: string; inputSchema?: unknown; execute?: (args: unknown, ctx: unknown) => Promise<unknown> };
/** The AI SDK language model (v4): only doStream is used. */
type Model = { doStream: (o: Record<string, unknown>) => PromiseLike<{ stream: ReadableStream<Record<string, unknown>> }> };
type Run = {
  onEnd?: (messages: unknown[]) => void;
  s: Session; shareId: string; userId: string; model: Model; text: string; history: unknown[]; tools: Record<string, ServerTool>;
  providerOptions?: Record<string, unknown>; out: ReadableStreamDefaultController<Chunk>; calls: Map<string, AbortController>; ended: boolean;
};

const g = globalThis as { __ext?: Relay; __extRuns?: Map<string, Run> };
const runs = (g.__extRuns ??= new Map()); // on globalThis: Next may load this module more than once
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const HISTORY_MAX = 200; // messages kept for follow-ups

/** A Mastra tool's input as JSON Schema (Mastra keeps every tool's schema as a Standard Schema that can say so). */
export function schemaOf(t: { inputSchema?: unknown }): object {
  const std = (t.inputSchema as { '~standard'?: { jsonSchema?: { input?: (o: { target: string }) => Record<string, unknown> } } } | undefined)?.['~standard'];
  try {
    const j = std?.jsonSchema?.input?.({ target: 'draft-07' });
    if (j) { const { $schema: _drop, ...rest } = j; void _drop; return rest; }
  } catch { /* a schema that cannot say: any object */ }
  return { type: 'object' };
}

/**
 * Lean context: a long session would otherwise resend every old page on every step. Every page action answers with
 * the page state ([state] … [/state]); only the two newest stay in full, older ones keep their outcome line. Only the
 * newest screenshot stays.
 */
const KEEP_STATES = 2;
/**
 * Older page states and screenshots are shortened in batches, not one per step: the conversation so far then stays the
 * same from one model call to the next and the prompt cache holds (shortening one per step changed the middle of the
 * prompt on every call: 34% cache hits, against 94% for the other browsers). Up to KEEP + BATCH - 1 stay whole.
 */
const BATCH = 4;
const cutAt = (n: number, keep: number) => (n <= keep ? 0 : Math.floor((n - keep) / BATCH) * BATCH);
const SHOT_NOTE = 'An earlier screenshot, left out to keep the conversation short. Take another for what is there now.';
export function leanPrompt<T extends { role: string; content: unknown }>(prompt: T[]): T[] {
  type Part = { type: string; toolName?: string; output?: { type: string; value?: unknown } };
  const states: Part[] = [], shots: Part[] = [];
  for (const m of prompt) if (m.role === 'tool' && Array.isArray(m.content)) {
    for (const p of m.content as Part[]) {
      if (p.type !== 'tool-result') continue;
      if (p.toolName === 'browser_screenshot') shots.push(p);
      else if (p.output?.type === 'text' && typeof p.output.value === 'string' && p.output.value.includes('[state]')) states.push(p);
    }
  }
  const old = new Map<Part, Part['output']>();
  for (const p of shots.slice(0, cutAt(shots.length, 1))) old.set(p, { type: 'text', value: SHOT_NOTE });
  for (const p of states.slice(0, cutAt(states.length, KEEP_STATES))) {
    const line = String(p.output!.value).split('[state]')[0].trim();
    old.set(p, { type: 'text', value: line ? `${line}\n(the page state then is left out; the newest one is below)` : '(an earlier look at the page, left out to keep the conversation short)' });
  }
  if (!old.size) return prompt;
  return prompt.map((m) => (m.role === 'tool' && Array.isArray(m.content)
    ? { ...m, content: (m.content as Part[]).map((p) => (old.has(p) ? { ...p, output: old.get(p) } : p)) }
    : m));
}

/** An AI SDK stream part from the extension → the chunk lib/runs.ts reads (null for parts the run does not show). */
function toChunk(p: Msg): Chunk | null {
  switch (p.type) {
    case 'text-delta': return { type: 'text-delta', payload: { text: p.text } };
    case 'reasoning-delta': return { type: 'reasoning-delta', payload: { text: p.text } };
    case 'tool-call': return { type: 'tool-call', payload: { toolCallId: p.toolCallId, toolName: p.toolName, args: p.input ?? {} } };
    case 'tool-result': {
      // the step's timing (where its time went) goes into the step; a picture of the tab after it (never sent to the
      // model) becomes the step's screenshot in the chat
      let o = p.output as Record<string, unknown> | undefined;
      let timing: unknown;
      let pointer: unknown;
      if (o && typeof o === 'object' && '__timing' in o) { const { __timing, ...rest } = o; timing = __timing; o = rest; }
      if (o && typeof o === 'object' && '__pointer' in o) { const { __pointer, ...rest } = o; pointer = __pointer; o = rest; }
      const extra = { ...(timing && typeof timing === 'object' ? { timing } : {}), ...(pointer && typeof pointer === 'object' ? { pointer } : {}) };
      if (o && typeof o === 'object' && typeof o.__view === 'string') {
        const { __view: data, ...rest } = o;
        return { type: 'tool-result', payload: { toolCallId: p.toolCallId, result: { __workspaceMedia: true, text: JSON.stringify(rest), mediaType: 'image/jpeg', data }, ...extra } };
      }
      return { type: 'tool-result', payload: { toolCallId: p.toolCallId, result: o, ...extra } };
    }
    case 'tool-error': return { type: 'tool-error', payload: { toolCallId: p.toolCallId, error: p.error } };
    case 'finish-step': return { type: 'step-finish', payload: { usage: p.usage, stepResult: { reason: p.finishReason } } };
    case 'error': return { type: 'error', payload: { error: p.error } };
    default: return null;
  }
}

/**
 * A step where the model said nothing: a refusal (some models decline pages such as attack tooling by ending their turn
 * with no text), or an empty answer. Without this the panel shows nothing at all; with it, the person knows to rephrase
 * or pick another model in Settings.
 */
function silence(p: Msg): string | null {
  if (p.type !== 'finish-step' || p.finishReason === 'tool-calls') return null;
  const out = Number((p.usage as { outputTokens?: number } | undefined)?.outputTokens ?? 0);
  if (p.finishReason === 'content-filter' || p.rawFinishReason === 'refusal') return 'The model declined to answer this. Rephrase it, or pick another model in the extension’s Settings.';
  if (out === 0) return `The model ended its turn without a reply (${String(p.rawFinishReason ?? p.finishReason ?? 'no reason given')}). Try again, or pick another model in the extension’s Settings.`;
  return null;
}

function end(runId: string, error?: string) {
  const r = runs.get(runId);
  if (!r || r.ended) return;
  r.ended = true;
  runs.delete(runId);
  for (const c of r.calls.values()) c.abort();
  try {
    if (error) r.out.enqueue({ type: 'error', payload: { error } });
    r.out.close();
  } catch { /* the reader went away */ }
}

async function modelCall(runId: string, r: Run, callId: string, options: Record<string, unknown>) {
  const send = (m: Msg) => g.__ext?.toShare(r.userId, r.shareId, m);
  const ac = new AbortController();
  r.calls.set(callId, ac);
  try {
    const secrets = await secretValues(r.s.userId).catch(() => [] as string[]); // stored secrets never reach the model
    const prompt = markCache(redact(leanPrompt((options.prompt ?? []) as { role: string; content: unknown }[]), secrets) as never); // the instructions: a cache breakpoint, as in lib/agent.ts
    const { stream } = await r.model.doStream({
      ...options, prompt, abortSignal: ac.signal,
      providerOptions: { ...r.providerOptions, ...(options.providerOptions as object | undefined) },
    });
    for await (const part of stream as unknown as AsyncIterable<Record<string, unknown>>) {
      if (!runs.has(runId)) break;
      send({ type: 'agent-model-part', callId, part: part.type === 'error' ? { type: 'error', error: message(part.error) } : part });
    }
    send({ type: 'agent-model-end', callId });
  } catch (e) {
    send({ type: 'agent-model-error', callId, message: message(e) });
  } finally {
    r.calls.delete(callId);
  }
}

async function toolCall(r: Run, callId: string, name: string, args: unknown) {
  const send = (m: Msg) => g.__ext?.toShare(r.userId, r.shareId, m);
  const t = r.tools[name];
  try {
    if (!t?.execute) throw new Error(`No tool ${name}.`);
    send({ type: 'agent-tool-result', callId, result: await t.execute(args, { toolCallId: callId, agent: { toolCallId: callId } }) });
  } catch (e) {
    send({ type: 'agent-tool-result', callId, error: message(e) });
  }
}

function onAgent(shareId: string, userId: string, m: Msg) {
  if (m.type === 'agent-model-abort') { for (const r of runs.values()) if (r.shareId === shareId) r.calls.get(String(m.callId))?.abort(); return; }
  const runId = String(m.runId);
  const r = runs.get(runId);
  if (!r || r.shareId !== shareId || r.userId !== userId) return; // only the extension that runs it
  switch (m.type) {
    case 'agent-model': void modelCall(runId, r, String(m.callId), (m.options ?? {}) as Record<string, unknown>); return;
    case 'agent-tool': void toolCall(r, String(m.callId), String(m.name), m.args); return;
    case 'agent-part': {
      const part = (m.part ?? {}) as Msg;
      const c = toChunk(part);
      if (!c || r.ended) return;
      r.out.enqueue(c);
      const silent = silence(part);
      if (silent) r.out.enqueue({ type: 'error', payload: { error: silent } });
      return;
    }
    case 'agent-end':
      r.s.chromeMessages = [...r.history, { role: 'user', content: r.text }, ...((m.messages as unknown[]) ?? [])].slice(-HISTORY_MAX);
      try { r.onEnd?.((m.messages as unknown[]) ?? []); } catch { /* memory is best effort: the chat goes on */ }
      end(runId, typeof m.error === 'string' ? m.error : undefined);
      return;
  }
}

function install(relay: Relay) {
  if (relay.onAgent === onAgent) return;
  relay.onAgent = onAgent;
  relay.onEnd = (shareId, reason) => { for (const [id, r] of runs) if (r.shareId === shareId) end(id, reason); };
}

/**
 * Start a run in the extension that shares the session's tab. Returns the run's chunks for lib/runs.ts; it ends when
 * the extension says so, the tab stops being shared, or the run is stopped (abort).
 */
export function chromeRun(s: Session, o: { model: Model; instructions: string; text: string; abort: AbortSignal; maxSteps?: number; providerOptions?: Record<string, unknown>; tools?: Record<string, ServerTool>; disabled?: string[]; onEnd?: (messages: unknown[]) => void }): ReadableStream<Chunk> {
  const relay = g.__ext;
  const shareId = s.browserId?.slice(4) ?? '';
  if (!relay || !s.userId) throw new HttpError(409, 'Your Chrome tab is no longer shared.');
  install(relay);
  const tools = o.tools ?? { ask_user: askUser(s), ...notebookTools(s) } as unknown as Record<string, ServerTool>;
  const runId = randomUUID();
  const history = s.chromeMessages ?? [];
  let out!: ReadableStreamDefaultController<Chunk>;
  const stream = new ReadableStream<Chunk>({ start(c) { out = c; } });
  runs.set(runId, { onEnd: o.onEnd, s, shareId, userId: s.userId, model: o.model, text: o.text, history, tools, providerOptions: o.providerOptions, out, calls: new Map(), ended: false });
  const sent = relay.toShare(s.userId, shareId, {
    type: 'agent-run', runId, sessionId: s.id, instructions: o.instructions, history, text: o.text, maxSteps: o.maxSteps, disabled: o.disabled ?? [],
    tools: Object.fromEntries(Object.entries(tools).map(([name, t]) => [name, { description: t.description ?? '', inputSchema: schemaOf(t) }])),
  });
  if (!sent) { runs.delete(runId); throw new HttpError(409, 'Your Chrome tab is no longer shared.'); }
  o.abort.addEventListener('abort', () => { relay.toShare(s.userId!, shareId, { type: 'agent-stop', runId }); end(runId); }, { once: true });
  return stream;
}
