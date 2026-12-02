/**
 * What model calls cost, in US dollars per million tokens. Built-in list prices for the
 * models Desk offers; a model configuration can set its own (Models page), which wins.
 * ponytail: list prices only (no batch or long-context tiers); edit a configuration's prices for anything else.
 */
export type Price = { input: number; output: number; cached?: number };

const LIST: [RegExp, Price][] = [
  [/claude-haiku-5-5/, { input: 0.1, output: 0.5, cached: 0.01 }],
  [/claude-sonnet-5-5/, { input: 2, output: 10, cached: 0.1 }],
  [/claude-sonnet-5\b|claude-sonnet-5$/, { input: 2, output: 10, cached: 0.2 }],
  [/claude-opus-5-5/, { input: 4, output: 20, cached: 0.2 }],
  [/claude-opus-5\b|claude-opus-5$/, { input: 5, output: 25, cached: 0.5 }],
  [/claude-fable-5-2/, { input: 8, output: 40, cached: 0.2 }],
  [/claude-haiku-4-5/, { input: 1, output: 5, cached: 0.1 }],
  [/claude-sonnet-4/, { input: 3, output: 15, cached: 0.3 }],
  [/gpt-4\.1-nano/, { input: 0.1, output: 0.4, cached: 0.025 }],
  [/gpt-4\.1-mini/, { input: 0.4, output: 1.6, cached: 0.1 }],
  [/gpt-4\.1/, { input: 2, output: 8, cached: 0.5 }],
  [/gpt-4o-mini/, { input: 0.15, output: 0.6, cached: 0.075 }],
  [/gpt-4o/, { input: 2.5, output: 10, cached: 1.25 }],
  [/text-embedding-3-small/, { input: 0.02, output: 0 }],
  [/text-embedding-3-large/, { input: 0.13, output: 0 }],
  [/gemini-2\.5-flash/, { input: 0.3, output: 2.5, cached: 0.075 }],
  [/gemini-2\.5-pro/, { input: 1.25, output: 10, cached: 0.31 }],
];

/** The price for "provider:model", from a configuration's own prices if set, else the list; null when unknown. */
export function priceFor(model: string | undefined, own?: Partial<Price>): Price | null {
  if (own?.input !== undefined && own.output !== undefined) return { input: own.input, output: own.output, cached: own.cached };
  if (!model) return null;
  return LIST.find(([re]) => re.test(model))?.[1] ?? null;
}

/**
 * Dollars for one call. Cache reads and writes are part of the input count: reads at the cached rate,
 * writes at 1.25x input (5-minute cache entries).
 */
export function costOf(p: Price | null, u: { inputTokens: number; outputTokens: number; cachedTokens?: number; cacheWriteTokens?: number }): number | null {
  if (!p) return null;
  const cached = Math.min(u.cachedTokens ?? 0, u.inputTokens);
  const written = Math.min(u.cacheWriteTokens ?? 0, u.inputTokens - cached);
  return ((u.inputTokens - cached - written) * p.input + written * p.input * 1.25 + cached * (p.cached ?? p.input) + u.outputTokens * p.output) / 1e6;
}
