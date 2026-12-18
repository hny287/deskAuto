import { now, type Decider, type Fetch } from './types';

const URL_ = 'https://api.openai.com/v1/decisions';

/** OpenAI Decisions (System 1 spec 5): `choice` and `predicate`. Called directly; the key is added by Rust. */
export function decisionsDecider(f: Fetch): Decider {
  const post = async (body: object) => {
    const r = await f(URL_, { provider: 'openai', method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'gpt-6-luna', ...body }) });
    if (!r.ok) throw new Error(`Decisions answered ${r.status}`);
    return (await r.json()) as Record<string, unknown>;
  };
  return {
    async choose({ evidence, question, choices }) {
      const t = now();
      const j = await post({ type: 'choice', question, input: evidence, choices: choices.slice(0, 8) });
      return { value: String(j.value ?? ''), confidence: Number(j.confidence ?? 0), ms: now() - t };
    },
    async check({ evidence, statement }) {
      const t = now();
      const j = await post({ type: 'predicate', statement, input: evidence });
      return { probability: Number(j.probability ?? 0), ms: now() - t };
    },
  };
}
