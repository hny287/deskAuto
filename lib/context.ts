/**
 * What the model sees of past tool results, trimmed on the final prompt right before each
 * model call (Mastra's processLLMRequest): only the newest screenshots stay as images, and big
 * outputs become a file path plus a preview. Stored history is untouched; Observational Memory
 * compacts the rest.
 */
export const KEEP_SCREENSHOTS = 3;
/**
 * Screenshots leave the window in steps of this many, not one per new screenshot: every change to an
 * earlier message breaks the prompt cache from that point on, so the model sees 3-6 screenshots and the
 * cache breaks once per 4 screenshots instead of on every step.
 */
export const SCREENSHOT_STEP = 4;
const LIMIT = 4096;
const PREVIEW = 1024;
const OUT = '/home/user/.agent/out';

type Part = { type: string; text?: string; [k: string]: unknown };
type Output = { type: string; value: unknown };
type ToolResult = { type: 'tool-result'; toolCallId: string; output: Output; [k: string]: unknown };
type Message = { role: string; content: unknown };
export type Prompt = Message[];

const isImageOutput = (o: Output) =>
  o?.type === 'content' && Array.isArray(o.value) && (o.value as Part[]).some((p) => p.type === 'file' || p.type === 'media' || p.type === 'image-data');

/** Rebuild the prompt with fn applied to every tool result (oldest first). Inputs are not mutated. */
function mapResults(prompt: Prompt, fn: (r: ToolResult) => Output): Prompt {
  return prompt.map((m) => {
    if (m.role !== 'tool' || !Array.isArray(m.content)) return m;
    let changed = false;
    const content = (m.content as Part[]).map((p) => {
      if (p.type !== 'tool-result') return p;
      const r = p as unknown as ToolResult;
      const output = fn(r);
      if (output === r.output) return p;
      changed = true;
      return { ...r, output };
    });
    return changed ? { ...m, content } : m;
  });
}

export function pruneScreenshots<P extends Prompt>(prompt: P, keep = KEEP_SCREENSHOTS, step = SCREENSHOT_STEP): P {
  let total = 0;
  mapResults(prompt, (r) => { if (isImageOutput(r.output)) total++; return r.output; });
  const drop = total > keep ? Math.floor((total - keep) / step) * step : 0; // moves only every `step` screenshots
  if (!drop) return prompt;
  let seen = 0;
  return mapResults(prompt, (r) => {
    if (!isImageOutput(r.output) || ++seen > drop) return r.output;
    const caption = (r.output.value as Part[]).filter((p) => p.type === 'text').map((p) => p.text).join(' ');
    return { type: 'text', value: `[earlier screenshot, no longer shown] ${caption}`.trim() };
  }) as P;
}

/** For a result over 4 KB: where it is saved and what the model sees instead. */
export function previewOf(text: string, callId: string): { path: string; text: string } | null {
  if (text.length <= LIMIT) return null;
  const path = `${OUT}/${callId.replace(/[^\w.-]/g, '_').slice(0, 80)}.txt`; // ids come from the provider: keep them shell-safe
  return { path, text: `[output was ${text.length.toLocaleString('en')} characters; saved to ${path}. Read more with run_command, e.g. sed -n '1,200p' ${path}]\n${text.slice(0, PREVIEW)}` };
}

/** Skill instructions reach the model whole: never offloaded (lib/skills). */
const SKILL_TOOLS = new Set(['skill', 'skill_read', 'skill_search']);

/** Replace big text/json results with a preview; each is written to the desktop once (seen = callIds already written). */
export async function offloadLarge<P extends Prompt>(
  prompt: P, write: (path: string, text: string) => Promise<void>, seen: Set<string>,
): Promise<P> {
  const pending: Promise<void>[] = [];
  const out = mapResults(prompt, (r) => {
    if (isImageOutput(r.output) || r.output?.type === 'content' || SKILL_TOOLS.has((r as { toolName?: string }).toolName ?? '')) return r.output;
    const text = typeof r.output?.value === 'string' ? r.output.value : JSON.stringify(r.output?.value ?? null);
    const p = previewOf(text, r.toolCallId);
    if (!p) return r.output;
    if (!seen.has(r.toolCallId)) {
      seen.add(r.toolCallId);
      pending.push(write(p.path, text));
    }
    return { type: 'text', value: p.text };
  });
  await Promise.all(pending);
  return out as P;
}

/**
 * Mastra keeps a copy of each tool's model output on tool-call and tool-result parts
 * (providerOptions.mastra.modelOutput). Providers ignore it, but it carries every old
 * screenshot and full output in the request body, so the final prompt drops it.
 */
export function stripModelOutputCopies<P extends Prompt>(prompt: P): P {
  return prompt.map((m) => {
    if (!Array.isArray(m.content)) return m;
    let changed = false;
    const content = (m.content as Part[]).map((p) => {
      const po = p.providerOptions as { mastra?: Record<string, unknown> } | undefined;
      if (!po?.mastra || !('modelOutput' in po.mastra)) return p;
      changed = true;
      const mastra = { ...po.mastra };
      delete mastra.modelOutput;
      return { ...p, providerOptions: { ...po, mastra } };
    });
    return changed ? { ...m, content } : m;
  }) as P;
}

/** A screenshot with no bytes (captured before the screenshot fix) is rejected by the provider on every later call: send text instead. */
export function dropEmptyImages<P extends Prompt>(prompt: P): P {
  return mapResults(prompt, (r) =>
    isImageOutput(r.output) && (r.output.value as Part[]).some((p) => p.type !== 'text' && !p.data)
      ? { type: 'text', value: '[screenshot failed]' }
      : r.output) as P;
}

export const WITHHELD = '[screenshot withheld after type_secret]';

/** Screens taken right after type_secret may show the secret: the model sees a notice instead. */
export function withheldResults<P extends Prompt>(prompt: P, callIds: Set<string>): P {
  if (!callIds.size) return prompt;
  return mapResults(prompt, (r) => (callIds.has(r.toolCallId) ? { type: 'text', value: WITHHELD } : r.output)) as P;
}

/**
 * Providers (Claude) sign thinking blocks against the system prompt they were written under. The system
 * prompt changes between runs (notebook, session instructions), so replaying thinking from earlier
 * exchanges is rejected. Keep thinking only after the latest user message (the exchange in progress,
 * which tool use requires); drop it from everything before.
 */
export function dropEarlierReasoning<P extends Prompt>(prompt: P): P {
  let lastUser = -1;
  prompt.forEach((m, i) => { if (m.role === 'user') lastUser = i; });
  if (lastUser < 0) return prompt;
  const out: Message[] = [];
  prompt.forEach((m, i) => {
    if (i > lastUser || m.role !== 'assistant' || !Array.isArray(m.content)) { out.push(m); return; }
    const content = (m.content as Part[]).filter((p) => p.type !== 'reasoning' && p.type !== 'redacted-reasoning');
    if (content.length === (m.content as Part[]).length) out.push(m);
    else if (content.length) out.push({ ...m, content });
  });
  return out as P;
}

const EPHEMERAL = { anthropic: { cacheControl: { type: 'ephemeral' } } };

/**
 * Prompt caching (Anthropic): a cache breakpoint after the leading system messages (tools + instructions,
 * fixed for the run). The growing conversation is cached by the request's automatic breakpoint
 * (providerOptions.anthropic.cacheControl in lib/runs.ts). Other providers ignore the marker.
 */
export function markCache<P extends Prompt>(prompt: P): P {
  let last = -1;
  while (prompt[last + 1]?.role === 'system') last++;
  if (last < 0) return prompt;
  return prompt.map((m, i) => (i === last ? { ...m, providerOptions: { ...(m as { providerOptions?: object }).providerOptions, ...EPHEMERAL } } : m)) as P;
}
