// The app server: Next.js plus each desktop's live view under /vnc/<sessionId>/ on the same port.
// Listens on 127.0.0.1 unless HOST says otherwise. Usage: node server.mjs [--dev]   (PORT default 3000, HOST default 127.0.0.1)
import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import next from 'next';
import { createVncProxy } from './server/vnc-proxy.mjs';
import { crossSite, hostAllowed } from './server/guard.mjs';

// Read .env first (Node's built-in loader; variables already set win), so PORT, HOST and APP_PASSWORD apply here.
try { process.loadEnvFile('.env'); } catch { /* no .env file */ }

const dev = process.argv.includes('--dev');
const port = Number(process.env.PORT) || 3000;
const hostname = process.env.HOST || '127.0.0.1';

// This app controls desktops and can run commands on this machine: never expose it without a password.
if (!/^(127\.0\.0\.1|localhost|::1)$/.test(hostname) && !process.env.APP_PASSWORD) {
  console.error(`Refusing to listen on ${hostname}: set APP_PASSWORD before exposing the app beyond localhost.`);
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

// Same rule as middleware.ts, which does not run for requests handled here.
const digest = (s) => createHash('sha256').update(s).digest();
function authorized(req) {
  const pw = process.env.APP_PASSWORD;
  if (!pw) return true;
  const m = /^basic\s+(\S+)$/i.exec(req.headers.authorization ?? '');
  if (!m) return false;
  let decoded;
  try { decoded = Buffer.from(m[1], 'base64').toString('utf8'); } catch { return false; }
  const i = decoded.indexOf(':');
  return i >= 0 && timingSafeEqual(digest(decoded.slice(i + 1)), digest(pw));
}

// Live-view requests skip Next's middleware, so they get the same checks here.
const header = (req) => (n) => req.headers[n] ?? null;
function vncRefusal(req, upgrade) {
  if (!hostAllowed(req.headers.host, process.env.ALLOWED_HOSTS)) return [403, 'Unknown host.'];
  if (upgrade && crossSite(req.method ?? 'GET', header(req))) return [403, 'Cross-site request refused.'];
  if (!authorized(req)) return [401, 'Sign in required.'];
  return null;
}

const server = createServer((req, res) => {
  if (req.url?.startsWith('/vnc/')) {
    const no = vncRefusal(req, false);
    if (no) { res.writeHead(no[0], no[0] === 401 ? { 'www-authenticate': 'Basic realm="cua"' } : {}).end(no[1]); return; }
  }
  if (!proxy.request(req, res)) handle(req, res);
});
// WebSocket upgrades for the live view: host, origin and password checks as for pages.
server.on('upgrade', (req, socket, head) => {
  if (req.url?.startsWith('/vnc/')) {
    const no = vncRefusal(req, true);
    if (no) { socket.end(`HTTP/1.1 ${no[0]} ${no[0] === 401 ? 'Unauthorized' : 'Forbidden'}\r\n\r\n`); return; }
  }
  if (!proxy.upgrade(req, socket, head)) {
    const upgradeHandler = app.getUpgradeHandler?.();
    if (upgradeHandler) upgradeHandler(req, socket, head); else socket.destroy();
  }
});
server.listen(port, hostname, () => console.log(`> Ready on http://${hostname}:${port}`));
