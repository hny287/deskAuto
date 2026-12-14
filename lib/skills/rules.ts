/** Skill names and /name attaching. Browser-safe: the chat box and New task use it too. */

/** Mastra's skill name rule: 1-64 chars, lowercase letters, numbers and single hyphens. */
export const SKILL_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const MAX_NAME = 64;

/**
 * Leading `/name` tokens that name a known skill attach it ("/linkedin-jobs find FDE roles"); each counts once.
 * Anything else is left as written: "/tmp is full" is a message, not a skill.
 */
export function parseAttached(text: string, known: (name: string) => boolean): { names: string[]; text: string } {
  const names: string[] = [];
  let rest = text.trimStart();
  for (;;) {
    const m = /^\/([a-z0-9-]{1,64})(?=\s|$)/.exec(rest);
    if (!m || !SKILL_NAME.test(m[1]) || !known(m[1])) break;
    if (!names.includes(m[1])) names.push(m[1]);
    rest = rest.slice(m[0].length).trimStart();
  }
  return names.length ? { names, text: rest } : { names, text };
}
