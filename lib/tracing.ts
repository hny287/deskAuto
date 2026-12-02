import { Mastra } from '@mastra/core/mastra';
import { MastraStorageExporter, Observability } from '@mastra/observability';
import { storage } from './storage';

/*
 * Mastra tracing: every agent run is recorded as spans (run → model step → inference / tool call) with exact
 * start and end times, usage and outcome, in the same Postgres. The trace view is built from these.
 *
 * What is never stored: images (screenshots, in prompts or tool results), model prompts (they hold the whole
 * conversation, screenshots and anything secret the user typed), streaming chunks, and Vault secret values.
 */

const secrets = new Set<string>();
/** Values to blank from every span (the running sessions' Vault secrets). */
export function traceSecrets(values: string[]) { for (const v of values) if (v.length >= 4) secrets.add(v); }

const MAX = 4000;
function clean(v: unknown, depth = 0): unknown {
  if (typeof v === 'string') {
    if (v.length > 200 && /^(data:image\/|[A-Za-z0-9+/=\s]{200,}$)/.test(v.slice(0, 400))) return '[image]';
    let s = v;
    for (const x of secrets) if (s.includes(x)) s = s.split(x).join('[secret]');
    return s.length > MAX ? `${s.slice(0, MAX)}… [${s.length - MAX} more characters]` : s;
  }
  if (v instanceof Uint8Array || (typeof Buffer !== 'undefined' && Buffer.isBuffer(v))) return '[binary]';
  if (!v || typeof v !== 'object' || depth > 8) return v;
  if (Array.isArray(v)) return v.map((x) => clean(x, depth + 1));
  const o = v as Record<string, unknown>;
  if ((o.type === 'image' || o.type === 'file' || o.type === 'image-data' || o.type === 'media') && ('data' in o || 'image' in o || 'base64' in o)) return { type: o.type, data: '[image]' };
  return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, clean(x, depth + 1)]));
}

type Span = { type?: string; input?: unknown; output?: unknown; attributes?: unknown; metadata?: unknown; errorInfo?: unknown };
const filter = {
  name: 'desk-filter',
  process(span?: Span) {
    if (!span) return span;
    // Chunks: the step log already has the words and thinking. Processor runs: each would store the whole prompt again.
    if (span.type === 'model_chunk' || span.type === 'processor_run') return undefined;
    if (span.type === 'model_generation' || span.type === 'model_step' || span.type === 'model_inference' || span.type === 'agent_run') span.input = undefined;
    span.output = clean(span.output);
    span.input = clean(span.input);
    span.attributes = clean(span.attributes);
    span.metadata = clean(span.metadata);
    return span;
  },
  async shutdown() {},
};

const g = globalThis as typeof globalThis & { __deskMastra?: Mastra };
/** The Mastra instance agents register with, so their runs are traced into storage. */
export const tracing = () => (g.__deskMastra ??= new Mastra({
  storage: storage(),
  logger: false,
  observability: new Observability({
    configs: { default: { serviceName: 'desk', exporters: [new MastraStorageExporter()], spanOutputProcessors: [filter as never] } },
  }),
}));
