/**
 * The sliding window (spec 7.3): the two newest full reads stay whole, older ones shrink to their first line; only the
 * newest screenshot stays. Both shrink in batches of 4, so the start of the conversation stays identical between
 * calls and the provider's prompt cache holds.
 */
import type { ModelMessage } from 'ai';

const READS = new Set(['mac_read', 'mac_find']);
const SHOTS = new Set(['mac_screenshot']);

type Part = { type: string; toolCallId?: string; toolName?: string; output?: { type: string; value?: unknown } };

function shrinkCount(n: number, keep: number, batch: number) {
  return Math.floor(Math.max(0, n - keep) / batch) * batch;
}

export function shrinkReads(msgs: ModelMessage[], o: { keepFull?: number; batch?: number; keepShots?: number } = {}): ModelMessage[] {
  const keep = o.keepFull ?? 2, batch = o.batch ?? 4, keepShots = o.keepShots ?? 1;
  const parts = msgs.flatMap((m) => (m.role === 'tool' ? (m.content as Part[]) : []));
  const reads = parts.filter((p) => p.type === 'tool-result' && READS.has(p.toolName ?? ''));
  const shots = parts.filter((p) => p.type === 'tool-result' && SHOTS.has(p.toolName ?? ''));
  const old = new Set([...reads.slice(0, shrinkCount(reads.length, keep, batch)), ...shots.slice(0, shrinkCount(shots.length, keepShots, batch))]);
  if (!old.size) return msgs;
  return msgs.map((m) => {
    if (m.role !== 'tool') return m;
    return {
      ...m,
      content: (m.content as Part[]).map((p) => {
        if (!old.has(p)) return p;
        const first = firstLine(p.output);
        const note = SHOTS.has(p.toolName ?? '') ? `(screenshot taken earlier: ${first})` : `(read earlier: ${first}; read again for the current state)`;
        return { ...p, output: { type: 'text', value: note } };
      }),
    } as ModelMessage;
  });
}

function firstLine(out: Part['output']): string {
  if (!out) return '';
  if (typeof out.value === 'string') return out.value.split('\n')[0];
  if (Array.isArray(out.value)) {
    const t = (out.value as { type: string; text?: string }[]).find((x) => x.type === 'text');
    return (t?.text ?? '').split('\n')[0];
  }
  return '';
}

/** Fold older steps away above `soft`; the model's context must never pass `hard`. */
export function budgetFor(contextTokens: number): { soft: number; hard: number } {
  return { soft: Math.round(contextTokens * 0.6), hard: Math.round(contextTokens * 0.8) };
}
