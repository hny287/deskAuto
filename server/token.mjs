// Sign-in tokens, shared by middleware.ts (edge), server.mjs (live-view proxy) and lib/auth.ts.
// A token is base64url(JSON { u: user id, v: token version, e: expiry in seconds }) "." HMAC-SHA256.
// Web Crypto only, so it runs everywhere. The key is derived from APP_SECRET.

export const COOKIE = 'desk_session';
export const MAX_AGE = 30 * 24 * 3600; // 30 days

const enc = new TextEncoder();
const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function key(secret) {
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(`desk-auth/${secret}`));
  return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

/** @param {{ u: string; v: number; s?: string; k?: string }} p @param {string} secret @param {number} maxAge seconds (default 30 days) */
export async function signToken(p, secret, now = Date.now(), maxAge = MAX_AGE) {
  const body = b64u(enc.encode(JSON.stringify({ ...p, e: Math.floor(now / 1000) + maxAge })));
  return `${body}.${b64u(await crypto.subtle.sign('HMAC', await key(secret), enc.encode(body)))}`;
}

/** @returns {Promise<{ u: string; v: number; e: number } | null>} null when missing, forged or expired */
export async function verifyToken(token, secret, now = Date.now()) {
  if (!token || !secret) return null;
  const [body, sig] = String(token).split('.');
  if (!body || !sig) return null;
  try {
    if (!(await crypto.subtle.verify('HMAC', await key(secret), unb64u(sig), enc.encode(body)))) return null;
    const p = JSON.parse(new TextDecoder().decode(unb64u(body)));
    return typeof p.u === 'string' && typeof p.e === 'number' && p.e * 1000 > now ? p : null;
  } catch {
    return null;
  }
}

/** The session cookie's value from a Cookie header. */
export function readCookie(header, name = COOKIE) {
  for (const part of String(header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}
