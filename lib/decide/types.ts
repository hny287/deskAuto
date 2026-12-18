export type Evidence = { text?: string; image?: { mediaType: string; data: string } };

export interface Decider {
  choose(q: { evidence: Evidence; question: string; choices: { value: string; description: string }[] }): Promise<{ value: string; confidence: number; ms: number }>;
  check(q: { evidence: Evidence; statement: string }): Promise<{ probability: number; ms: number }>;
}

/** A fetch whose key is added outside the caller (the Mac app's Rust side), named by provider. */
export type Fetch = (url: string, init: RequestInit & { provider: string }) => Promise<Response>;

/** A step of a plan (mac_do / browser_do): the tool and its args, the target in words, what should be true after. */
export type PlanStep = { tool: string; args: Record<string, unknown>; target?: string; expect?: string };

/** Thresholds tuned on the labelled steps (start values from the System 1 spec). */
export const THRESHOLDS = { choose: 0.8, check: 0.85 };

/** Fixed question wording: deciders are wording-sensitive, so questions are never free text. */
export const TEMPLATES = {
  target: 'Which element is "{target}"?',
  done: 'Is this true now: {expect}?',
  risk: 'Does this action send, submit, pay, post or permanently delete something?',
  replan: 'Did something unexpected appear that the plan did not account for?',
} as const;

/** A template with its fields filled; a missing field is an error, not a vaguer question. */
export function ask(t: keyof typeof TEMPLATES, fields: Record<string, string>): string {
  return TEMPLATES[t].replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = fields[k];
    if (v === undefined || v === '') throw new Error(`The ${t} question needs ${k}.`);
    return v;
  });
}

export const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
