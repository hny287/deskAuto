import { now, type Decider, type Fetch } from './types';

const URL_ = 'https://api.typesafe.ai/v1/systemone';
const MAX_CHOICES = 8;

/** TypeSafe Jev (System 1 spec 5): Choice for `choose`, a yes/no for `check`. Called directly; the key is added by Rust. */
export function jevDecider(f: Fetch): Decider {
  const post = async (body: object) => {
    const r = await f(URL_, { provider: 'jev', method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: 'jev-latest', ...body }) });
    if (!r.ok) throw new Error(`Jev answered ${r.status}`);
    return (await r.json()) as Record<string, unknown>;
  };
  return {
    async choose({ evidence, question, choices }) {
      const t = now();
      const j = await post({ type: 'choice', question, input: evidence, choices: choices.slice(0, MAX_CHOICES) });
      return { value: String(j.value ?? ''), confidence: Number(j.confidence ?? 0), ms: now() - t };
    },
    async check({ evidence, statement }) {
      const t = now();
      const j = await post({ type: 'predicate', statement, input: evidence });
      return { probability: Number(j.probability ?? j.confidence ?? 0), ms: now() - t };
    },
  };
}
