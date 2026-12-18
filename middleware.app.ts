import { NextRequest, NextResponse } from 'next/server';
import { crossSite, hostAllowed, writes } from './server/guard.mjs';
import { COOKIE, verifyToken } from './server/token.mjs';
import { PANEL_DENIED, panelAllowed } from './lib/panel-scope';

/** Pages and endpoints that work without signing in (the app's sign-in pages, and the public site). */
// /api/mcp checks its own bearer API keys (other platforms connecting over MCP); so does the Chrome extension's relay
// (/ext/…, server/ext-relay.mjs; /mac/connect, server/mac-relay.mjs): Next's own upgrade listener runs this middleware too, and a login redirect would end those sockets.
// /api/ext/download: the extension's code (open source, no secrets), so people can get it before signing in.
const PUBLIC = /^\/(login|setup|invite\/[^/]+|api\/mcp|api\/ext\/(download|panel-token)|ext\/(connect|cdp\/[\w-]+|panel)|mac\/connect|api\/auth\/(login|logout|setup|invite\/[^/]+))\/?$/;
const SITE = /^\/(welcome|product|use-cases|works-with|security|faq|get-started|benchmarks|chrome-extension|docs(\/[\w-]+)*|site\/[\w.-]+|robots\.txt|sitemap\.xml)\/?$/;

export async function middleware(req: NextRequest) {
  const host = req.headers.get('host') ?? req.nextUrl.host;
  if (!hostAllowed(host, process.env.ALLOWED_HOSTS)) return new NextResponse('Unknown host.', { status: 403 });
  const header = (n: string) => (n === 'host' ? host : req.headers.get(n));
  if (writes(req.method) && crossSite(req.method, header)) return new NextResponse('Cross-site request refused.', { status: 403 });

  const path = req.nextUrl.pathname;
  // The Chrome side panel page: no data until the extension hands it a token; only extension pages may frame it.
  if (path === '/ext/panel' || path === '/ext/panel/') {
    const res = NextResponse.next();
    res.headers.set('content-security-policy', 'frame-ancestors chrome-extension:');
    return res;
  }
  if (PUBLIC.test(path) || SITE.test(path)) return NextResponse.next();
  // A bearer token (not an API key): the side panel's scoped token, on its allow-listed routes only (lib/panel-scope.ts).
  const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  if (bearer && !bearer.startsWith('dka_') && path.startsWith('/api/')) {
    const p = await verifyToken(bearer, process.env.APP_SECRET) as { s?: string } | null;
    if (!p || p.s !== 'panel') return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
    if (!panelAllowed(req.method, path)) return NextResponse.json({ error: PANEL_DENIED }, { status: 403 });
    return NextResponse.next(); // the route checks the person and that the extension's key still exists
  }
  // The signature and expiry are checked here; route handlers also check the person still exists and is enabled.
  if (await verifyToken(req.cookies.get(COOKIE)?.value, process.env.APP_SECRET)) return NextResponse.next();
  // Signed out at "/": the public homepage (signed in, "/" is Mission control).
  if (path === '/') return NextResponse.rewrite(new URL('/welcome', req.url));
  if (path.startsWith('/api/')) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  // From the Host the browser used (validated above), not req.url, which Next may report as localhost.
  const proto = req.headers.get('x-forwarded-proto') ?? req.nextUrl.protocol.replace(':', '');
  const login = new URL(`${proto}://${host}/login`);
  if (path !== '/') login.searchParams.set('next', path + req.nextUrl.search); // e.g. the extension's approval link
  return NextResponse.redirect(login);
}

export const config = { matcher: ['/((?!_next/|favicon.ico).*)'] };
