import { randomUUID } from 'node:crypto';
import { buildAgent, notebookTools, runInstructions } from './agent';
import { integrationTools } from './integrations';
import { gate } from './integrations/gate';
import { askUser } from './tools/ask-user';
import { chromeRun } from './ext-agent';
import { saveFrame } from './frames';
import { chatHistory, longTerm, saveExchange, updateLongTerm } from './chrome-memory';
import { clipboardTools, clipSummary } from './clipboard';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { resolveModel } from './providers/configs';
import { closeBrowser } from './tools/browser';
import { HttpError } from './http';
import { getSession, killSession, sessionKindForSkills, setStatus, type Session } from './sessions';
import { builtinRow, checkAttach, listSkills } from './skills';
import { BUILTIN_SKILLS } from './skills/builtins';
import { parseAttached } from './skills/rules';
import { saveRun, updateRun } from './persist';
import { WITHHELD } from './context';
import { redact, secretValues } from './secrets';
import { resourceFor } from './memory';
import { defaultPreset, getPreset } from './prompts';
import type { Budgets } from './types';
import type { NewEvent } from './types';
export { layerOf } from './layers';

type Chunk = { type: string; payload?: Record<string, unknown> };
type Ctx = { step: number; saveImage: (png: Buffer) => string; model?: string; stepStartedAt?: number };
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
    case 'reasoning-delta':
      return p.text ? { type: 'thinking', delta: String(p.text) } : null;
    case 'tool-call':
      return { type: 'tool', callId: String(p.toolCallId), name: String(p.toolName), args: p.args ?? {} };
    case 'tool-result': {
      const r = p.result;
      const timing = { // Your Chrome: the step's timing, and where it clicked (for the replay)
        ...(p.timing && typeof p.timing === 'object' ? { timing: p.timing as Record<string, number> } : {}),
        ...(p.pointer && typeof p.pointer === 'object' ? { pointer: p.pointer as { x: number; y: number; vw: number; vh: number } } : {}),
      };
      if (isMedia(r)) {
        const screenshotId = ctx.saveImage(Buffer.from(r.data, 'base64'));
        return { type: 'tool_result', callId: String(p.toolCallId), ok: true, summary: short(r.text), screenshotId, ...timing };
      }
      return { type: 'tool_result', callId: String(p.toolCallId), ok: true, summary: short(typeof r === 'string' ? r : JSON.stringify(r ?? null)), ...timing };
    }
    case 'tool-error':
      return { type: 'tool_result', callId: String(p.toolCallId), ok: false, summary: short(message(p.error)) };
    case 'step-finish': {
      const u = ((p.output as { usage?: Record<string, number> } | undefined)?.usage ?? p.usage ?? {}) as Record<string, number> & { inputTokenDetails?: { cacheReadTokens?: number; cacheWriteTokens?: number } };
      const cacheRead = u.inputTokenDetails?.cacheReadTokens ?? u.cachedInputTokens ?? 0;
      const cacheWrite = u.inputTokenDetails?.cacheWriteTokens ?? u.cacheCreationInputTokens ?? 0;
      const now = Date.now();
      const ev: NewEvent = {
        type: 'usage', inputTokens: u.inputTokens ?? 0, outputTokens: u.outputTokens ?? 0, step: ctx.step,
        ...(cacheRead ? { cachedTokens: cacheRead } : {}),
        ...(cacheWrite ? { cacheWriteTokens: cacheWrite } : {}),
        ...(u.reasoningTokens ? { reasoningTokens: u.reasoningTokens } : {}),
        ...(ctx.model ? { model: ctx.model } : {}),
        ...(ctx.stepStartedAt ? { ms: now - ctx.stepStartedAt } : {}),
      };
      ctx.stepStartedAt = now; // the next call starts when this one ends (tools included)
      return ev;
    }
    case 'error':
      return { type: 'error', message: message(p.error) };
    default:
      return null;
  }
}

// Claude signs thinking against everything before it; we trim old screenshots and outputs,
// so let the API drop blocks whose history changed instead of rejecting the request.
// display 'summarized': Claude's reasoning comes back as readable summaries (for the trace); same cost.
// cacheControl: automatic prompt caching of the conversation (the breakpoint moves forward each step).
const PROVIDER_OPTIONS = { anthropic: { cacheControl: { type: 'ephemeral' }, thinking: { type: 'adaptive', display: 'summarized', blockBinding: { prefixMismatchBehavior: 'drop_block' } } } } as const;

const MAX_SCREENSHOTS = 50;
function saver(s: Session) {
  return (png: Buffer) => {
    const id = randomUUID().slice(0, 8);
    s.screenshots.set(id, png);
    void saveFrame({ id, sessionId: s.id, userId: s.userId, data: png }).catch(() => {}); // kept for the replay
    while (s.screenshots.size > MAX_SCREENSHOTS) s.screenshots.delete(s.screenshots.keys().next().value!);
    return id;
  };
}

/**
 * Start a run on a session's desktop. Returns once the agent is built and streaming;
 * the run itself continues in the background, detached from the request.
 */
/**
 * Leading /name tokens attach skills to the session for good (lib/skills); a built-in that does not fit is refused.
 * Attached skills deleted since are dropped with a note. Returns the text without the names, and what was newly attached.
 */
async function attachSkills(s: Session, text: string): Promise<{ text: string; added: string[] }> {
  let fromDb = true;
  const all = await listSkills().catch(() => { fromDb = false; return BUILTIN_SKILLS.map(builtinRow); }); // the database is down: built-ins still attach
  const known = new Set(all.map((x) => x.name));
  const parsed = parseAttached(text, (n) => known.has(n));
  if (parsed.names.length) checkAttach(parsed.names, sessionKindForSkills(s), all);
  // Only a real list can say a skill is gone: with the database down, team skills stay attached.
  if (fromDb) for (const n of (s.skills ?? []).filter((x) => !known.has(x))) s.events.push({ type: 'error', message: `Skill "${n}" no longer exists.` });
  const kept = (s.skills ?? []).filter((x) => !fromDb || known.has(x));
  const added = parsed.names.filter((n) => !kept.includes(n));
  s.skills = [...kept, ...added];
  return { text: parsed.names.length ? parsed.text || 'Continue with the attached skills.' : text, added };
}

export async function startRun(sessionId: string, text: string, o: { goal?: string } = {}): Promise<void> {
  const s = getSession(sessionId);
  if (!s) throw new HttpError(404, 'No such session.');
  if (s.run) throw new HttpError(409, 'A run is already active on this desktop. Stop it or wait for it to finish.');
  const abort = new AbortController();
  s.run = { abort, startedAt: Date.now() }; // reserve before any await
  s.lastActiveAt = Date.now();
  let stream: ReadableStream<Chunk>;
  let budgets: Budgets = {};
  let added: string[] = [];
  try {
    ({ text, added } = await attachSkills(s, text));
    const preset = (await getPreset(s.presetId)) ?? (await defaultPreset());
    budgets = { ...preset?.budgets, steps: preset?.budgets?.steps ?? (Number(process.env.MAX_STEPS) || undefined) };
    const closed = () => abort.signal.aborted || getSession(s.id) !== s;
    if (s.browserId?.startsWith('ext:')) {
      // Your Chrome: the agent loop runs in the extension, next to the tab (lib/ext-agent.ts); the model stays here.
      const { config, model } = await resolveModel('agent', { configId: s.modelConfigId, preset });
      s.model = `${config.provider}:${config.model}`;
      // DeskAuto's memory: the person's long-term memory (shared with every task), and this chat's history after a restart
      const memory = await longTerm(s).catch(() => '');
      if (!s.chromeMessages) s.chromeMessages = await chatHistory(s).catch(() => []);
      const instructions = `${await runInstructions(s, preset)}${memory.trim() ? `\n\n## Long-term memory about the user (shared with all of DeskAuto; keep it current with memory_update)\n${memory}` : ''}${s.clipboard && (s.clipboard.rows.length || s.clipboard.text) ? `\n\n## Your clipboard\n${clipSummary(s.clipboard)}: read it with clipboard_read.` : ''}`;
      if (closed()) throw new HttpError(409, 'The desktop was closed before the run started.');
      // The tools that run here: the session's connections (MCP, search, HTTP), ask_user and the notebook, with the
      // preset's rules (off, or ask first) as on the dashboard; browser tools it turns off are left out in the extension.
      const autonomy = s.autonomy ?? preset?.autonomy ?? 'blocked';
      const overrides = preset?.toolOverrides ?? {};
      const ids = s.integrationIds ?? (preset?.integrations?.length ? preset.integrations : undefined);
      const memoryUpdate = createTool({
        id: 'memory_update',
        description: 'Replace your long-term memory about the user (the whole Markdown text, keeping its sections): durable facts worth knowing in every future task, like their name, their company and product, their preferences, the sites they use. Never secrets or passwords. It is shared with all of DeskAuto and the user can edit it on the Memory page.',
        inputSchema: z.object({ markdown: z.string().max(20_000) }),
        execute: async ({ markdown }) => { await updateLongTerm(s, markdown); return { ok: true }; },
      });
      const own = { ...(await integrationTools(ids, s, autonomy)), ask_user: askUser(s), ...notebookTools(s), memory_update: memoryUpdate, ...clipboardTools(s) } as Record<string, Parameters<typeof gate>[0]>;
      const tools = Object.fromEntries(Object.entries(own)
        .filter(([name]) => overrides[name]?.enabled !== false)
        .map(([name, t]) => [name, overrides[name]?.requireApproval ? gate(t, 'ask', s) : t]));
      const disabled = Object.entries(overrides).filter(([, o]) => o?.enabled === false).map(([name]) => name);
      const asked = text;
      const onEnd = (messages: unknown[]) => { // this exchange, saved to the chat's thread in DeskAuto's memory
        const answer = (messages as { role?: string; content?: unknown }[]).filter((x) => x.role === 'assistant')
          .flatMap((x) => (typeof x.content === 'string' ? [x.content] : Array.isArray(x.content) ? x.content.filter((p: { type?: string }) => p.type === 'text').map((p: { text?: string }) => p.text ?? '') : []))
          .join('\n').trim();
        void saveExchange(s, asked, answer).catch((e) => console.error('[memory] could not save the Chrome chat:', (e as Error).message));
      };
      stream = chromeRun(s, { model: model as never, instructions, text, abort: abort.signal, maxSteps: budgets.steps, providerOptions: PROVIDER_OPTIONS, tools: tools as never, disabled, onEnd });
    } else {
      const agent = await buildAgent(s, preset);
      // The desktop may have been closed while the agent was being built: never bring a closed run back.
      if (closed()) throw new HttpError(409, 'The desktop was closed before the run started.');
      const out = await agent.stream(text, {
        memory: { thread: s.id, resource: resourceFor(s.userId, s.profile) },
        maxSteps: budgets.steps ?? Number.MAX_SAFE_INTEGER, // no limit unless a budget is set
        abortSignal: abort.signal,
        providerOptions: PROVIDER_OPTIONS,
      });
      stream = (out as unknown as { fullStream: ReadableStream<Chunk> }).fullStream;
    }
    await saveRun({
      sessionId: s.id, userId: s.userId ?? null, title: s.title, profile: s.profile ?? null, presetId: s.presetId ?? null,
      modelConfigId: s.modelConfigId ?? null, goal: o.goal ?? text, status: 'running', steps: 0,
      integrationIds: s.integrationIds ?? null, instructions: s.instructions ?? null, autonomy: s.autonomy ?? null, kind: s.kind, browserId: s.browserId ?? null, desktopId: s.desktopId ?? null, skills: s.skills ?? [],
    });
  } catch (e) {
    // Any failure before the run is going frees the desktop for the next message.
    if (s.run?.abort === abort) s.run = undefined;
    abort.abort();
    throw e instanceof HttpError ? e : new HttpError(502, `Could not start the agent: ${message(e)}`);
  }
  s.events.push({ type: 'user', text: o.goal ?? text });
  for (const name of added) { // shown as a step: "Using skill <name>"
    const callId = `skill-${randomUUID()}`;
    s.events.push({ type: 'tool', callId, name: 'skill', args: { name } });
    s.events.push({ type: 'tool_result', callId, ok: true, summary: 'Attached to this session.' });
  }
  setStatus(s, 'running');
  void drive(s, stream, abort, budgets);
}

async function drive(s: Session, stream: ReadableStream<Chunk>, abort: AbortController, budgets: Budgets) {
  const ctx: Ctx = { step: 0, saveImage: saver(s), model: s.model, stepStartedAt: Date.now() };
  const secrets = await secretValues(s.userId).catch(() => [] as string[]); // never shown in the step log or stored events
  const cap = budgets.steps ?? 0;
  let lastReason: unknown;
  let failed = false;
  let budgetHit = false; // time or token budget used up (only when the preset sets one)
  let tokens = 0;
  const overBudget = () => { budgetHit = true; abort.abort(); };
  const timer = budgets.minutes ? setTimeout(overBudget, budgets.minutes * 60_000) : undefined;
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
      if (ev) s.events.push(redact(ev, s.sensitive?.size ? [...secrets, ...s.sensitive] : secrets));
      if (ev?.type === 'error') failed = true;
      if (ev?.type === 'usage') {
        tokens += ev.inputTokens + ev.outputTokens;
        if (budgets.tokens && tokens > budgets.tokens) overBudget();
        else if (cap && ctx.step >= cap && lastReason === 'tool-calls') overBudget(); // also enforced here, not only via maxSteps
      }
      s.lastActiveAt = Date.now();
    }
  } catch (e) {
    if (!abort.signal.aborted) {
      s.events.push({ type: 'error', message: message(e) });
      failed = true;
    }
  } finally {
    clearTimeout(timer);
    s.run = undefined;
    s.lastActiveAt = Date.now();
    const status = budgetHit ? 'budget_exhausted'
      : abort.signal.aborted ? 'stopped'
      : failed ? 'error'
      : cap && ctx.step >= cap && lastReason === 'tool-calls' ? 'budget_exhausted'
      : 'idle';
    if (getSession(s.id)) setStatus(s, status);
    await endOfTask(s);
  }
}

/** A cloud browser is billed while open, so it closes when its task ends; local ones and Your Chrome stay for follow-ups. */
const CLOUD = new Set(['cloudflare', 'browserbase', 'browseruse']);
export const closesAfterTask = (s: Session): boolean => s.kind === 'browser' && CLOUD.has(s.cloud?.provider ?? '');

/**
 * When a task ends. A cloud browser session ends with it (the browser closes, billing stops; reopening starts a fresh
 * one with the same notebook and memory). A local browser stays open with its pages and logins until the next message
 * or SESSION_IDLE_MINUTES (lib/sessions.ts reapIdle), like a desktop. A Your Chrome session stays open too: it only
 * lets go of the person's tab (the debugger bar, halo and pill go away) and takes it again with the next message.
 */
export async function endOfTask(s: Session): Promise<void> {
  if (s.kind !== 'browser' || getSession(s.id) !== s) return;
  if (s.browserId?.startsWith('ext:')) {
    await s.cloud?.letGo().catch(() => {});
    await closeBrowser(s.id); // the browser tools' cached connection to it
    return;
  }
  if (closesAfterTask(s)) await killSession(s.id).catch(() => {});
}

export function stopRun(sessionId: string): void {
  const s = getSession(sessionId);
  if (!s) throw new HttpError(404, 'No such session.');
  s.run?.abort.abort();
}
