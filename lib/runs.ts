import { randomUUID } from 'node:crypto';
import { buildAgent } from './agent';
import { HttpError } from './http';
import { getSession, setStatus, type Session } from './sessions';
import { saveRun, updateRun } from './persist';
import { WITHHELD } from './context';
import type { NewEvent } from './types';
export { layerOf } from './layers';

type Chunk = { type: string; payload?: Record<string, unknown> };
type Ctx = { step: number; saveImage: (png: Buffer) => string };
type Media = { __workspaceMedia: true; text: string; mediaType: string; data: string };

const SUMMARY = 300;
const short = (s: string) => (s.length > SUMMARY ? `${s.slice(0, SUMMARY)}…` : s);
const isMedia = (v: unknown): v is Media => !!v && typeof v === 'object' && (v as Media).__workspaceMedia === true;
const message = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'string' ? e : JSON.stringify(e));

/** Mastra stream chunk → session event (null for chunks the UI does not show). */
export function mapChunk(chunk: Chunk, ctx: Ctx): NewEvent | null {
  const p = chunk.payload ?? {};
  switch (chunk.type) {
    case 'text-delta':
      return { type: 'text', delta: String(p.text ?? '') };
    case 'tool-call':
      return { type: 'tool', callId: String(p.toolCallId), name: String(p.toolName), args: p.args ?? {} };
    case 'tool-result': {
      const r = p.result;
      if (isMedia(r)) {
        const screenshotId = ctx.saveImage(Buffer.from(r.data, 'base64'));
        return { type: 'tool_result', callId: String(p.toolCallId), ok: true, summary: short(r.text), screenshotId };
      }
      return { type: 'tool_result', callId: String(p.toolCallId), ok: true, summary: short(typeof r === 'string' ? r : JSON.stringify(r ?? null)) };
    }
    case 'tool-error':
      return { type: 'tool_result', callId: String(p.toolCallId), ok: false, summary: short(message(p.error)) };
    case 'step-finish': {
      const u = ((p.output as { usage?: Record<string, number> } | undefined)?.usage ?? p.usage ?? {}) as Record<string, number>;
      return { type: 'usage', inputTokens: u.inputTokens ?? 0, outputTokens: u.outputTokens ?? 0, step: ctx.step };
    }
    case 'error':
      return { type: 'error', message: message(p.error) };
    default:
      return null;
  }
}

const MAX_SCREENSHOTS = 50;
function saver(s: Session) {
  return (png: Buffer) => {
    const id = randomUUID().slice(0, 8);
    s.screenshots.set(id, png);
    while (s.screenshots.size > MAX_SCREENSHOTS) s.screenshots.delete(s.screenshots.keys().next().value!);
    return id;
  };
}

/**
 * Start a run on a session's desktop. Returns once the agent is built and streaming;
 * the run itself continues in the background, detached from the request.
 */
export async function startRun(sessionId: string, text: string, o: { goal?: string } = {}): Promise<void> {
  const s = getSession(sessionId);
  if (!s) throw new HttpError(404, 'No such session.');
  if (s.run) throw new HttpError(409, 'A run is already active on this desktop. Stop it or wait for it to finish.');
  const abort = new AbortController();
  s.run = { abort, startedAt: Date.now() }; // reserve before any await
  s.lastActiveAt = Date.now();
  let stream: ReadableStream<Chunk>;
  try {
    const agent = await buildAgent(s);
    const maxSteps = Number(process.env.MAX_STEPS) || Number.MAX_SAFE_INTEGER; // no limit unless set
    const out = await agent.stream(text, {
      memory: { thread: s.id, resource: s.profile ?? 'default' },
      maxSteps,
      abortSignal: abort.signal,
    });
    stream = (out as unknown as { fullStream: ReadableStream<Chunk> }).fullStream;
  } catch (e) {
    s.run = undefined;
    throw e instanceof HttpError ? e : new HttpError(502, `Could not start the agent: ${message(e)}`);
  }
  await saveRun({
    sessionId: s.id, title: s.title, profile: s.profile ?? null, presetId: s.presetId ?? null,
    modelConfigId: s.modelConfigId ?? null, goal: o.goal ?? text, status: 'running', steps: 0,
  });
  setStatus(s, 'running');
  void drive(s, stream, abort);
}

async function drive(s: Session, stream: ReadableStream<Chunk>, abort: AbortController) {
  const ctx: Ctx = { step: 0, saveImage: saver(s) };
  const cap = Number(process.env.MAX_STEPS) || 0;
  let lastReason: unknown;
  let failed = false;
  const reader = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.type === 'step-finish') {
        ctx.step++;
        void updateRun(s.id, { steps: ctx.step }).catch(() => {});
        lastReason = (value.payload?.stepResult as { reason?: unknown } | undefined)?.reason;
      }
      const result = value.type === 'tool-result' ? value.payload?.result : undefined;
      if (s.withholdNextScreenshot && isMedia(result)) {
        // the screen right after type_secret may show it: keep the image out of the log, storage and the model's view
        s.withholdNextScreenshot = false;
        const callId = String(value.payload?.toolCallId);
        (s.withheld ??= new Set()).add(callId);
        s.events.push({ type: 'tool_result', callId, ok: true, summary: WITHHELD });
        continue;
      }
      const ev = mapChunk(value, ctx);
      if (ev) s.events.push(ev);
      if (ev?.type === 'error') failed = true;
      s.lastActiveAt = Date.now();
    }
  } catch (e) {
    if (!abort.signal.aborted) {
      s.events.push({ type: 'error', message: message(e) });
      failed = true;
    }
  } finally {
    s.run = undefined;
    s.lastActiveAt = Date.now();
    const status = abort.signal.aborted ? 'stopped'
      : failed ? 'error'
      : cap && ctx.step >= cap && lastReason === 'tool-calls' ? 'budget_exhausted'
      : 'idle';
    if (getSession(s.id)) setStatus(s, status);
  }
}

export function stopRun(sessionId: string): void {
  const s = getSession(sessionId);
  if (!s) throw new HttpError(404, 'No such session.');
  s.run?.abort.abort();
}
