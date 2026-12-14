import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateText } from 'ai';
import { buildLanguageModel } from '@/lib/providers/catalog';

// A 1×1 red PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');

describe('Ollama Cloud', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('sends a screenshot to the model (its provider used to crash on images: "reading \'replace\'")', async () => {
    const bodies: { messages: { images?: string[] }[] }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ model: 'x', created_at: new Date().toISOString(), message: { role: 'assistant', content: 'Red' }, done: true, done_reason: 'stop', prompt_eval_count: 5, eval_count: 1 }), { headers: { 'content-type': 'application/json' } });
    }));
    const model = buildLanguageModel('ollama', 'qwen3-vl:235b', { apiKey: 'test-key' });
    const r = await generateText({ model, maxOutputTokens: 20, messages: [{ role: 'user', content: [{ type: 'text', text: 'What colour?' }, { type: 'image', image: PNG, mediaType: 'image/png' }] }] });
    expect(r.text).toBe('Red');
    expect(bodies[0].messages.at(-1)?.images).toEqual([PNG.toString('base64')]);
  });
});
