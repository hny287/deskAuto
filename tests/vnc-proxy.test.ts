import http from 'node:http';
import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createVncProxy } from '../server/vnc-proxy.mjs';

let upstream: http.Server; let front: http.Server; let up = 0; let port = 0;
beforeAll(async () => {
  upstream = http.createServer((req, res) => {
    // Like websockify's file server: validators, and a 304 when the browser says it has the file.
    if (req.headers['if-none-match'] === '"v1"') { res.writeHead(304).end(); return; }
    res.writeHead(200, { etag: '"v1"', 'last-modified': 'Mon, 01 Dec 2025 00:00:00 GMT', 'cache-control': 'max-age=3600' }).end(`ok-${req.url}`);
  });
  upstream.on('upgrade', (req, socket, head) => {
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    socket.write(`path=${req.url};`);
    if (head.length) socket.write(head); // bytes that arrived with the handshake
    socket.pipe(socket); // echo
  });
  await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r));
  up = (upstream.address() as net.AddressInfo).port;
  const proxy = createVncProxy((id: string) => (id === 's1' ? up : undefined));
  front = http.createServer((req, res) => { if (!proxy.request(req, res)) res.end('next'); });
  front.on('upgrade', (req, socket, head) => { if (!proxy.upgrade(req, socket, head)) socket.destroy(); });
  await new Promise<void>((r) => front.listen(0, '127.0.0.1', r));
  port = (front.address() as net.AddressInfo).port;
});
afterAll(() => { front.close(); upstream.close(); });

const get = (path: string) => fetch(`http://127.0.0.1:${port}${path}`).then(async (r) => [r.status, await r.text()] as const);

describe('noVNC through the app port', () => {
  it('forwards page requests to the session desktop, stripping the prefix', async () => {
    expect(await get('/live/s1/vnc.html?autoconnect=1')).toEqual([200, 'ok-/vnc.html?autoconnect=1']);
  });
  it('never lets the browser cache the viewer (desktops of different versions share its URLs)', async () => {
    const r = await fetch(`http://127.0.0.1:${port}/live/s1/app/ui.js`, { headers: { 'if-none-match': '"v1"' } });
    expect(r.status).toBe(200); // the browser's "I have it" is not passed on
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('etag')).toBeNull();
    expect(r.headers.get('last-modified')).toBeNull();
  });
  it('the old /vnc/ addresses are no longer served (browsers cached an older noVNC there)', async () => {
    expect(await get('/vnc/s1/vnc.html')).toEqual([200, 'next']);
  });
  it('leaves other paths to Next.js', async () => {
    expect(await get('/api/sessions')).toEqual([200, 'next']);
  });
  it('404s for an unknown session', async () => {
    expect((await get('/live/nope/vnc.html'))[0]).toBe(404);
  });
  it('tunnels the WebSocket upgrade both ways', async () => {
    const got = await new Promise<string>((resolve, reject) => {
      const s = net.connect(port, '127.0.0.1', () => {
        s.write('GET /live/s1/websockify HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n');
        s.write('ping');
      });
      let buf = '';
      s.on('data', (d) => { buf += d; if (buf.includes('ping')) { s.destroy(); resolve(buf); } });
      s.on('error', reject);
      setTimeout(() => reject(new Error(`timeout: ${buf}`)), 3000);
    });
    expect(got).toContain('101 Switching Protocols');
    expect(got).toContain('path=/websockify;');
    expect(got).toContain('ping');
  });
});
