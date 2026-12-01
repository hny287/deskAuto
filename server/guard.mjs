// Request guards shared by middleware.ts (Next routes) and server.mjs (live-view proxy).
// The app is local-only: refuse foreign Host headers (DNS rebinding) and cross-site writes (CSRF).

const LOCAL = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;

/** @param {string | null | undefined} host @param {string | undefined} extra comma-separated ALLOWED_HOSTS */
export function hostAllowed(host, extra) {
  if (!host) return false;
  if (LOCAL.test(host)) return true;
  const name = host.replace(/:\d+$/, '').toLowerCase();
  return (extra ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean).includes(name);
}

/**
 * True when a state-changing request (or a WebSocket upgrade) comes from another site.
 * @param {string} method @param {(name: string) => string | null | undefined} header
 */
export function crossSite(method, header) {
  const site = header('sec-fetch-site');
  if (site) return site !== 'same-origin' && site !== 'none';
  const origin = header('origin');
  if (!origin) return false; // non-browser clients (curl, scripts) send neither
  try { return new URL(origin).host.toLowerCase() !== (header('host') ?? '').toLowerCase(); } catch { return true; }
}

export const writes = (method) => !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
