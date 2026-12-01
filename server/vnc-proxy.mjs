// Serves each desktop's noVNC (page + WebSocket) under /live/<sessionId>/ on the app's own port,
// so one port (or one SSH tunnel) carries the whole app. Plain JS: loaded by server.mjs before Next.
import http from 'node:http';
import net from 'node:net';

const PREFIX = /^\/live\/([\w-]{1,64})(\/.*)?$/;

/** @param {(sessionId: string) => number | undefined} portOf */
export function createVncProxy(portOf) {
  /** Returns the upstream port and the path to forward, or null when this isn't a /live/ path. */
  const route = (url) => {
    const m = PREFIX.exec((url ?? '').split('?')[0]);
    if (!m) return null;
    const query = url.includes('?') ? url.slice(url.indexOf('?')) : '';
    const path = new URL(m[2] ?? '/', 'http://x').pathname; // normalises ../ away
    return { port: portOf(m[1]), path: path + query };
  };

  return {
    /** @returns {boolean} whether the request was handled */
    request(req, res) {
      const r = route(req.url);
      if (!r) return false;
      if (!r.port) { res.writeHead(404, { 'content-type': 'text/plain' }).end('No such desktop.'); return true; }
      // Never cached: desktops of different image versions share these URLs (a reopened session keeps its id),
      // and a cached page from one noVNC version breaks the next one's scripts.
      const { 'if-none-match': _inm, 'if-modified-since': _ims, ...fwd } = req.headers;
      void _inm; void _ims;
      const up = http.request({ host: '127.0.0.1', port: r.port, path: r.path, method: req.method, headers: { ...fwd, host: `127.0.0.1:${r.port}` } }, (u) => {
        const { etag: _e, 'last-modified': _lm, ...headers } = u.headers;
        void _e; void _lm;
        res.writeHead(u.statusCode ?? 502, { ...headers, 'cache-control': 'no-store' });
        u.pipe(res);
      });
      up.on('error', () => { if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' }); res.end('Desktop not reachable.'); });
      req.pipe(up);
      return true;
    },
    /** WebSocket upgrade: raw TCP tunnel to websockify. @returns {boolean} whether it was handled */
    upgrade(req, socket, head) {
      const r = route(req.url);
      if (!r) return false;
      if (!r.port) { socket.end('HTTP/1.1 404 Not Found\r\n\r\n'); return true; }
      const up = net.connect(r.port, '127.0.0.1', () => {
        const headers = Object.entries({ ...req.headers, host: `127.0.0.1:${r.port}` }).map(([k, v]) => `${k}: ${v}`).join('\r\n');
        up.write(`${req.method} ${r.path} HTTP/1.1\r\n${headers}\r\n\r\n`);
        if (head?.length) up.write(head);
        up.pipe(socket);
        socket.pipe(up);
      });
      const close = () => { up.destroy(); socket.destroy(); };
      up.on('error', close);
      socket.on('error', close);
      return true;
    },
  };
}
