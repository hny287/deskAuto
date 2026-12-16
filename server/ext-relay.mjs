// The Chrome extension's relay. Plain JS: loaded by server.mjs before Next.
//
// /ext/connect      the extension's socket, opened from the person's browser while it is signed in. First message
//                   { type: 'hello', key } (an API key, never in the URL). It may share one tab at a time.
// /ext/cdp/<secret> a one-time, loopback-only CDP endpoint that Playwright (the 'extension' browser provider)
//                   connects to; its frames are relayed to and from the extension, which drives the tab.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';

const TAKEN = 'You took your Chrome tab back.';
const GONE = 'Your Chrome went away.';
const SILENCE_MS = 60_000; // the extension pings every 20 s: three missed pings and it is gone
const HELLO_MS = 10_000;
const SECRET_MS = 30_000; // a CDP URL is for the task starting now
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const fail = (status, message) => Object.assign(new Error(message), { status });
const sha256 = (s) => createHash('sha256').update(s).digest('hex');

/**
 * @param {{ userForKey: (key: string) => Promise<{ id: string } | null>, port: number, host?: string, requestMs?: number }} o
 *   host: where Playwright reaches this server (the address it listens on; 0.0.0.0 and :: mean 127.0.0.1).
 */
export function createExtRelay({ userForKey, port, host = '127.0.0.1', requestMs = 60_000 }) {
  const loop = !host || host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host.includes(':') ? `[${host}]` : host;
  const wss = new WebSocketServer({ noServer: true });
  /** @type {Set<{ ws: import('ws').WebSocket, opened: number, seen: number, userId?: string, keyHash?: string, share?: Share }>} */
  const exts = new Set();
  /** @typedef {{ shareId: string, tabId: number, title: string, url: string, cdp?: import('ws').WebSocket }} Share */
  const shares = new Map(); // shareId → ext
  const secrets = new Map(); // secret → { shareId, until }
  const reasons = new Map(); // shareId → why its last task connection ended
  const requests = new Map(); // requestId → { userId, waiting: Set<ext>, resolve, reject, timer }
  const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };

  /** End the task's connection to a share (the reason is recorded first, so the provider can read it on disconnect). */
  function closeCdp(s, reason) {
    const c = s.cdp;
    if (!c) return;
    s.cdp = undefined;
    reasons.set(s.shareId, reason);
    c.close(1000, reason.slice(0, 120));
  }
  function endShare(ext, reason) {
    const s = ext.share;
    if (!s) return;
    ext.share = undefined;
    shares.delete(s.shareId);
    for (const [k, v] of secrets) if (v.shareId === s.shareId) secrets.delete(k);
    closeCdp(s, reason);
    relay.onEnd?.(s.shareId, reason);
  }
  function settle(id, err, shareId) {
    const r = requests.get(id);
    if (!r) return;
    requests.delete(id);
    clearTimeout(r.timer);
    if (err) r.reject(err); else r.resolve(shareId);
  }

  function onExt(ws) {
    const ext = { ws, opened: Date.now(), seen: Date.now() };
    exts.add(ext);
    ws.on('message', async (raw) => {
      ext.seen = Date.now();
      let m;
      try { m = JSON.parse(String(raw)); } catch { return; }
      if (!ext.userId) {
        if (m?.type !== 'hello' || typeof m.key !== 'string') return ws.close(4400, 'Say hello first.');
        // 4401 tells the extension to forget its key: only for a key that is really unknown. A lookup that fails
        // (database down, server still starting) is 1013 "try again later", and it reconnects with the same key.
        let user;
        try { user = await userForKey(m.key); } catch { return ws.close(1013, 'Try again shortly.'); }
        if (!user) { send(ws, { type: 'error', message: 'That key is not valid any more: connect again.' }); return ws.close(4401, 'Unknown key.'); }
        ext.userId = user.id;
        ext.keyHash = sha256(m.key);
        return send(ws, { type: 'ready' });
      }
      switch (m?.type) {
        case 'ping': return send(ws, { type: 'pong' });
        case 'share': {
          endShare(ext, GONE);
          const s = { shareId: randomUUID(), tabId: Number(m.tabId), title: String(m.title ?? '').slice(0, 300), url: String(m.url ?? '').slice(0, 2000) };
          ext.share = s;
          shares.set(s.shareId, ext);
          send(ws, { type: 'ready', shareId: s.shareId });
          if (m.requestId && requests.get(m.requestId)?.userId === ext.userId) settle(m.requestId, null, s.shareId);
          return;
        }
        case 'tab':
          if (ext.share) { if (typeof m.title === 'string') ext.share.title = m.title.slice(0, 300); if (typeof m.url === 'string') ext.share.url = m.url.slice(0, 2000); }
          return;
        case 'unshare': return endShare(ext, m.reason === 'taken-back' ? TAKEN : GONE);
        case 'detached': if (ext.share) closeCdp(ext.share, GONE); return;
        case 'cdp':
          if (typeof m.data?.id === 'number') ext.share?.pending?.delete(m.data.id);
          if (ext.share?.cdp?.readyState === 1) ext.share.cdp.send(JSON.stringify(m.data));
          return;
        default:
          // the agent running in the extension (lib/ext-agent.ts): its model calls, tool calls and progress
          if (typeof m.type === 'string' && m.type.startsWith('agent-') && ext.share) relay.onAgent?.(ext.share.shareId, ext.userId, m);
          return;
        case 'share-answer': {
          const r = requests.get(m.requestId);
          if (!r || r.userId !== ext.userId || m.allowed) return; // an Allow is settled by the share that follows it
          r.waiting.delete(ext);
          if (!r.waiting.size) settle(m.requestId, fail(403, 'Not allowed in Chrome'));
          return;
        }
      }
    });
    ws.on('close', () => {
      exts.delete(ext);
      endShare(ext, GONE);
      for (const [id, r] of requests) if (r.waiting.delete(ext) && !r.waiting.size) settle(id, fail(403, 'Not allowed in Chrome'));
    });
    ws.on('error', () => {});
  }

  function onCdp(ws, s, ext) {
    s.cdp = ws;
    s.pending = new Map(); // id → { method, at, told }: commands sent into the tab, not yet answered
    reasons.delete(s.shareId);
    send(ext.ws, { type: 'attach' });
    ws.on('message', (raw) => {
      let data;
      try { data = JSON.parse(String(raw)); } catch { return; }
      if (typeof data.id === 'number') s.pending.set(data.id, { method: String(data.method), at: Date.now(), told: false });
      send(ext.ws, { type: 'cdp', data });
    });
    ws.on('close', () => {
      if (s.cdp !== ws) return; // ended from the extension's side
      s.cdp = undefined;
      send(ext.ws, { type: 'detach' });
    });
    ws.on('error', () => {});
  }

  const refuse = (socket, code, text) => { socket.write(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\n\r\n`); socket.destroy(); };

  const sweeper = setInterval(() => relay.sweep(Date.now()), 5_000);
  sweeper.unref?.();

  const relay = {
    /** true when the request was for /ext/ (handled or refused here). */
    upgrade(req, socket, head) {
      const path = (req.url ?? '').split('?')[0];
      if (path === '/ext/connect') {
        wss.handleUpgrade(req, socket, head, onExt);
        return true;
      }
      const m = /^\/ext\/cdp\/([\w-]{16,})$/.exec(path);
      if (!m) return false;
      // Only this machine: the loopback, or this server's own address when it listens on one interface. A reverse
      // proxy (nginx) connects from 127.0.0.1 too, so anything carrying proxy headers came from outside.
      const { remoteAddress, localAddress } = req.socket ?? {};
      const proxied = req.headers?.['x-forwarded-for'] || req.headers?.['x-real-ip'] || req.headers?.forwarded;
      if (proxied || (!LOOPBACK.has(remoteAddress) && remoteAddress !== localAddress)) { refuse(socket, 403, 'Forbidden'); return true; }
      const secret = secrets.get(m[1]);
      secrets.delete(m[1]);
      const shareId = secret && secret.until > Date.now() ? secret.shareId : undefined;
      const ext = shareId && shares.get(shareId);
      if (!ext?.share || ext.share.cdp) { refuse(socket, ext?.share ? 409 : 404, ext?.share ? 'Conflict' : 'Not Found'); return true; }
      const s = ext.share;
      wss.handleUpgrade(req, socket, head, (ws) => onCdp(ws, s, ext));
      return true;
    },

    tabs(userId) {
      return [...shares.values()].filter((e) => e.userId === userId && e.share).map((e) => ({ shareId: e.share.shareId, title: e.share.title, url: e.share.url }));
    },

    /** A one-time CDP URL for Playwright to drive that share. */
    connect(userId, shareId) {
      const ext = shares.get(shareId);
      if (!ext?.share || ext.userId !== userId) throw fail(404, 'That Chrome tab is no longer shared.');
      if (ext.share.cdp) throw fail(409, 'That tab is already in use by another task.');
      const secret = randomBytes(24).toString('base64url');
      secrets.set(secret, { shareId, until: Date.now() + SECRET_MS });
      return `ws://${loop}:${port}/ext/cdp/${secret}`;
    },

    reason: (shareId) => reasons.get(shareId),

    /** Send a message to the extension that shares this tab (false when it is not shared, or not this person's). */
    toShare(userId, shareId, m) {
      const ext = shares.get(shareId);
      if (!ext?.share || ext.userId !== userId || ext.ws.readyState !== 1) return false;
      send(ext.ws, m);
      return true;
    },
    /** Set by lib/ext-agent.ts: (shareId, userId, message) for agent-* messages, and (shareId, reason) when a share ends. */
    /** @type {((shareId: string, userId: string, m: { type: string } & Record<string, unknown>) => void) | undefined} */
    onAgent: undefined,
    /** @type {((shareId: string, reason: string) => void) | undefined} */
    onEnd: undefined,

    revoked(keyHash) {
      for (const e of exts) if (e.keyHash === keyHash) e.ws.close(4401, 'Key revoked.');
    },

    /** Ask the person's browsers to share a tab; resolves with the shareId they allowed. */
    requestShare(userId) {
      const mine = [...exts].filter((e) => e.userId === userId && e.ws.readyState === 1);
      if (!mine.length) return Promise.reject(fail(404, 'The DeskAuto extension is not connected'));
      const requestId = randomUUID();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => settle(requestId, fail(403, 'Not allowed in Chrome')), requestMs);
        timer.unref?.();
        requests.set(requestId, { userId, waiting: new Set(mine), resolve, reject, timer });
        for (const e of mine) send(e.ws, { type: 'request-share', requestId });
      });
    },

    /** Commands into a tab that have had no answer for 8 s or more (logged by the sweep, once each). */
    stalled(now = Date.now()) {
      const out = [];
      for (const e of exts) for (const p of e.share?.pending?.values() ?? []) {
        if (now - p.at >= 8_000) out.push({ shareId: e.share.shareId, method: p.method, seconds: Math.round((now - p.at) / 1000) });
      }
      return out;
    },

    /** Drop sockets that never said hello, or went silent (also run every 5 s). */
    sweep(now) {
      // a command the tab never answers is the usual reason a task "hangs": say which one
      for (const e of exts) for (const p of e.share?.pending?.values() ?? []) {
        if (!p.told && now - p.at >= 8_000) { p.told = true; console.warn(`[ext-relay] the shared tab has not answered ${p.method} for ${Math.round((now - p.at) / 1000)} s (share ${e.share.shareId.slice(0, 8)})`); }
      }
      for (const [k, v] of secrets) if (v.until <= now) secrets.delete(k);
      for (const e of exts) {
        if (!e.userId && now - e.opened > HELLO_MS) e.ws.close(4400, 'Say hello first.');
        else if (e.userId && now - e.seen > SILENCE_MS) { endShare(e, GONE); e.ws.terminate(); }
      }
    },

    close() {
      clearInterval(sweeper);
      for (const e of exts) e.ws.terminate();
      wss.close();
    },
  };
  return relay;
}
