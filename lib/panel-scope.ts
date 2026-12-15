/**
 * What a Chrome side panel token (lib/panel-auth.ts) may do: chat about the person's own sessions, nothing else.
 * Pure and edge-safe: the middleware checks every bearer request against it.
 */
export const PANEL_ALLOW: [method: string, path: RegExp][] = [
  ['GET', /^\/api\/sessions\/?$/],
  ['POST', /^\/api\/sessions\/?$/], // the route also requires a Your Chrome session (kind browser, ext:<share>)
  ['GET', /^\/api\/sessions\/[^/]+\/?$/],
  ['PATCH', /^\/api\/sessions\/[^/]+\/?$/],
  ['DELETE', /^\/api\/sessions\/[^/]+\/?$/], // New chat closes the current one (only the person's own: ownSession)
  ['POST', /^\/api\/sessions\/[^/]+\/messages\/?$/],
  ['GET', /^\/api\/sessions\/[^/]+\/events\/?$/],
  ['POST', /^\/api\/sessions\/[^/]+\/stop\/?$/],
  ['POST', /^\/api\/sessions\/[^/]+\/reopen\/?$/], // a follow-up after the task ended: same history and memory
  ['GET', /^\/api\/sessions\/[^/]+\/screenshots\/[^/]+\/?$/],
  ['POST', /^\/api\/approvals\/[^/]+\/?$/],
  ['GET', /^\/api\/skills\/?$/],
  ['POST', /^\/api\/skills\/?$/], // saving a recipe the person recorded and read (a team skill, like the Skills page)
  ['POST', /^\/api\/skills\/recording\/?$/], // turning a recording into a recipe draft (nothing saved)
  ['GET', /^\/api\/ext\/tabs\/?$/],
  // the extension's settings page: what it can pick (no secrets: credentials and integration secrets are left out)
  ['GET', /^\/api\/configs\/?$/],
  ['GET', /^\/api\/prompts\/?$/],
  ['GET', /^\/api\/integrations\/?$/],
];

export const panelAllowed = (method: string, path: string) =>
  PANEL_ALLOW.some(([m, re]) => m === method.toUpperCase() && re.test(path));

export const PANEL_DENIED = 'The Chrome panel cannot do this.';
