/**
 * DeskAuto's built-in skills: know-how for doing work on a desktop, in a browser and in the person's own Chrome. The
 * agent sees every skill's name and description and loads a body with the skill tool when it fits; each session type
 * also has one attached from the start (`default`). Team skills are added on the Skills page (lib/skills/index.ts).
 */
export type SessionKindForSkills = 'desktop' | 'e2b' | 'browser' | 'chrome';
export type BuiltinSkill = { name: string; description: string; body: string; files?: Record<string, string>; kinds: SessionKindForSkills[]; default?: SessionKindForSkills };

const ALL: SessionKindForSkills[] = ['desktop', 'e2b', 'browser', 'chrome'];

export const BUILTIN_SKILLS: BuiltinSkill[] = [
  { name: 'computer-use', kinds: ['desktop'], default: 'desktop', description: 'How to work on a DeskAuto desktop: screen, keyboard, apps, files, the shell and Chrome. Loaded for every desktop task.', body: '# Computer use\n(written in Task 2)' },
  { name: 'computer-use-e2b', kinds: ['e2b'], default: 'e2b', description: 'How to work on an E2B desktop (Ubuntu XFCE, 1280x720): screen, keyboard and the shell, no browser tools. Loaded for every E2B desktop task.', body: '# Computer use on E2B\n(written in Task 2)' },
  { name: 'browser-use', kinds: ['browser', 'chrome'], default: 'browser', description: 'How to drive a web page with the browser tools: read, click and fill by ref, verify every action, screenshots when layout matters. Loaded for every browser-only task.', body: '# Browser use\n(written in Task 2)' },
  { name: 'chrome-use', kinds: ['chrome'], default: 'chrome', description: 'How to work in a tab the user shared from their own Chrome: start from that page, use that site with their accounts, never leave it for a search engine. Loaded for every Your Chrome task.', body: '# Chrome use\n(written in Task 2)' },
  { name: 'site-search', kinds: ALL, description: 'Use when finding things on a website (jobs, products, posts, messages): use the site\'s own search, filters and sort before any search engine.', body: '# Site search\n(written in Task 2)' },
  { name: 'research-and-compare', kinds: ALL, description: 'Use when collecting and comparing results across several pages: open each, extract the same fields, track them, present a table with links.', body: '# Research and compare\n(written in Task 2)' },
  { name: 'sign-in', kinds: ALL, description: 'Use when a page needs signing in: Vault secrets by name, or asking the user, never guessing.', body: '# Sign in\n(written in Task 2)' },
  { name: 'fill-forms', kinds: ALL, description: 'Use when filling in or submitting a form: field by field by ref, check each value, ask before anything irreversible.', body: '# Fill forms\n(written in Task 2)' },
];
