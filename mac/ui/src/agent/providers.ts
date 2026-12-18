/**
 * The AI the person chose, called straight from the app (spec 2, 7): Anthropic, OpenAI, Gemini, or any
 * OpenAI-compatible server (Ollama, LM Studio, vLLM, OpenRouter). The key is added in Rust; the SDKs get a placeholder.
 */
import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAI } from '@ai-sdk/openai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { generateText, jsonSchema, tool, type LanguageModel } from 'ai';
import type { MacIo } from './io';

export type ModelChoice = { provider: 'anthropic' | 'openai' | 'google' | 'compatible'; model: string; baseUrl?: string; name?: string; contextTokens?: number };
export type Setup =
  | { kind: 'one'; model: ModelChoice }
  | { kind: 'decoupled'; planner: ModelChoice; decider: 'jev' | 'decisions' | 'rules'; grounder: 'ax' | ModelChoice };

const PLACEHOLDER = 'added-by-deskauto';

export function providerId(m: ModelChoice): string {
  return m.provider === 'compatible' ? `compatible:${m.name ?? 'local'}` : m.provider;
}

export function modelFor(m: ModelChoice, io: Pick<MacIo, 'fetch'>): LanguageModel {
  const fetch = io.fetch(providerId(m)) as typeof globalThis.fetch;
  switch (m.provider) {
    case 'anthropic': return createAnthropic({ apiKey: PLACEHOLDER, fetch })(m.model);
    case 'openai': return createOpenAI({ apiKey: PLACEHOLDER, fetch })(m.model);
    case 'google': return createGoogleGenerativeAI({ apiKey: PLACEHOLDER, fetch })(m.model);
    case 'compatible': return createOpenAICompatible({ name: m.name ?? 'local', baseURL: m.baseUrl ?? 'http://localhost:11434/v1', apiKey: PLACEHOLDER, fetch })(m.model);
  }
}

const DOT = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** One call that tells whether a model can use tools and see pictures (onboarding, Settings › Check). */
export async function checkModel(m: ModelChoice, io: Pick<MacIo, 'fetch'>): Promise<{ tools: boolean; images: boolean; ms: number; warning?: string }> {
  const t = performance.now();
  let called = false;
  const r = await generateText({
    model: modelFor(m, io),
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Call the ping tool once, with the color of this one-pixel image.' }, { type: 'image', image: DOT, mediaType: 'image/png' }] }],
    tools: { ping: tool({ description: 'Answer with a color.', inputSchema: jsonSchema<{ color: string }>({ type: 'object', properties: { color: { type: 'string' } }, required: ['color'] }), execute: async () => { called = true; return 'ok'; } }) },
    maxRetries: 0,
  }).catch((e: unknown) => ({ error: e instanceof Error ? e.message : String(e) }));
  const ms = Math.round(performance.now() - t);
  if ('error' in r) return { tools: false, images: false, ms, warning: r.error };
  const images = !/cannot see|can't see|no image|unable to view/i.test(r.text);
  return { tools: called, images, ms, warning: called ? undefined : 'This model did not use a tool: DeskAuto needs one that can.' };
}
