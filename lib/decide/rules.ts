import type { Decider } from './types';

/**
 * The decider with no key (spec 7.0, "Rules only"): it never claims to know which element a wording means (so the
 * planner is asked), and checks "is it done?" from the action's own signal only.
 */
export function rulesDecider(): Decider {
  return {
    async choose() {
      return { value: '', confidence: 0, ms: 0 };
    },
    async check({ evidence }) {
      const t = (evidence.text ?? '').toLowerCase();
      const nothing = !t.trim() || /\bno change\b|did not|refused|not done|stuck/.test(t);
      return { probability: nothing ? 0 : 1, ms: 0 };
    },
  };
}
