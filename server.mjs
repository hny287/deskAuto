// The app server: Next.js plus each desktop's live view under /live/<sessionId>/ on the same port.
// Listens on 127.0.0.1 unless HOST says otherwise. Usage: node server.mjs [--dev]   (PORT default 3000, HOST default 127.0.0.1)
import { createServer } from 'node:http';
import next from 'next';
import { createVncProxy } from './server/vnc-proxy.mjs';
import { createExtRelay } from './server/ext-relay.mjs';
import { createMacRelay } from './server/mac-relay.mjs';
import { crossSite, hostAllowed } from './server/guard.mjs';
import { readCookie, verifyToken } from './server/token.mjs';

// Read .env first (Node's built-in loader; variables already set win), so PORT, HOST and APP_PASSWORD apply here.
try { process.loadEnvFile('.env'); } catch { /* no .env file */ }
// No telemetry: Next.js and Mastra both report usage by default (Mastra to PostHog) unless told not to.
process.env.NEXT_TELEMETRY_DISABLED ??= '1';
process.env.MASTRA_TELEMETRY_DISABLED ??= '1';

const dev = process.argv.includes('--dev');
const port = Number(process.env.PORT) || 3000;
const hostname = process.env.HOST || '127.0.0.1';

// This app controls desktops and can run commands on this machine: never expose it without a password.
if (!/^(127\.0\.0\.1|localhost|::1)$/.test(hostname) && !process.env.APP_PASSWORD) {
  console.error(`Refusing to listen on ${hostname}: set APP_PASSWORD (the owner setup code) before exposing the app beyond localhost.`);
  process.exit(1);
}

const app = next({ dev, hostname, port });
await app.prepare();
const handle = app.getRequestHandler();

// Sessions live in this process (lib/sessions keeps them on globalThis.__cua).
const proxy = createVncProxy((id) => {
  const s = globalThis.__cua?.sessions?.get(id);
  try { return s?.sandbox.info().novncPort; } catch { return undefined; }
});

// The Chrome extension's sockets (server/ext-relay.mjs). API keys are checked by Next's code, which hands its
// lookup over at startup (instrumentation-node.ts); lib/ reaches the relay as globalThis.__ext.
const ext = createExtRelay({
  userForKey: async (key) => {
    if (!globalThis.__extUserForKey) throw new Error('Not ready yet.'); // Next is still starting: the extension retries
    return globalThis.__extUserForKey(key);
  },
  port, host: hostname,
});
globalThis.__ext = ext;
// DeskAuto for Mac's optional link (server/mac-relay.mjs): the same API keys; import through Next's hook.
const mac = createMacRelay({
  userForKey: (key) => {
    if (!globalThis.__extUserForKey) throw new Error('Not ready yet.');
    return globalThis.__extUserForKey(key);
  },
  onImport: (userId) => (globalThis.__macImport ? globalThis.__macImport(userId) : Promise.resolve(null)),
});
globalThis.__mac = mac;

// Live-view requests skip Next's middleware, so they get the same checks here, plus: only your own desktops.
// ponytail: the cookie's signature and expiry are checked here, not "sign out everywhere"; API routes check that.
const header = (req) => (n) => req.headers[n] ?? null;
async function vncRefusal(req, upgrade) {
  if (!hostAllowed(req.headers.host, process.env.ALLOWED_HOSTS)) return [403, 'Unknown host.'];
  if (upgrade && crossSite(req.method ?? 'GET', header(req))) return [403, 'Cross-site request refused.'];
  const who = await verifyToken(readCookie(req.headers.cookie), process.env.APP_SECRET);
  if (!who) return [401, 'Sign in required.'];
  const id = /^\/live\/([^/?]+)/.exec(req.url ?? '')?.[1];
  const s = id ? globalThis.__cua?.sessions?.get(decodeURIComponent(id)) : undefined;
  if (s && s.userId && s.userId !== who.u) return [404, 'No such desktop.'];
  return null;
}

const server = createServer((req, res) => {
  if (req.url?.startsWith('/live/')) {
    void vncRefusal(req, false).then((no) => {
      if (no) res.writeHead(no[0]).end(no[1]);
      else if (!proxy.request(req, res)) handle(req, res);
    });
    return;
  }
  if (!proxy.request(req, res)) handle(req, res);
});
// WebSocket upgrades for the live view: host, origin and password checks as for pages.
server.on('upgrade', (req, socket, head) => {
  // The extension's socket comes from a chrome-extension:// page (no cross-site check: its API key is the auth).
  if (req.url?.startsWith('/ext/')) {
    if (!hostAllowed(req.headers.host, process.env.ALLOWED_HOSTS)) socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    else if (!ext.upgrade(req, socket, head)) socket.destroy();
    return;
  }
  // The Mac app's socket: like the extension's, its API key (first message) is the auth.
  if (req.url?.startsWith('/mac/')) {
    if (!hostAllowed(req.headers.host, process.env.ALLOWED_HOSTS)) socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    else if (!mac.upgrade(req, socket, head)) socket.destroy();
    return;
  }
  if (req.url?.startsWith('/live/')) {
    void vncRefusal(req, true).then((no) => {
      if (no) socket.end(`HTTP/1.1 ${no[0]} ${no[0] === 401 ? 'Unauthorized' : 'Forbidden'}\r\n\r\n`);
      else if (!proxy.upgrade(req, socket, head)) socket.destroy();
    });
    return;
  }
  if (!proxy.upgrade(req, socket, head)) {
    const upgradeHandler = app.getUpgradeHandler?.();
    if (upgradeHandler) upgradeHandler(req, socket, head); else socket.destroy();
  }
});
server.listen(port, hostname, () => console.log(`> Ready on http://${hostname}:${port}`));
