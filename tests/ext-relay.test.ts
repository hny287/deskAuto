import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createExtRelay } from '../server/ext-relay.mjs';
import { createRouter } from '../extension/router.js';

// A headless Chromium stands in for the person's tab: the fake extension below talks to its page target the way
// the real one talks to chrome.debugger. Any installed Playwright headless shell will do (or CHROME_PATH).
function findChrome(): string | undefined {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const root = join(homedir(), '.cache/ms-playwright');
  if (!existsSync(root)) return undefined;
  for (const d of readdirSync(root).filter((n) => n.startsWith('chromium_headless_shell-')).sort().reverse()) {
    const p = join(root, d, 'chrome-headless-shell-linux64/chrome-headless-shell');
    if (existsSync(p)) return p;
  }
}
const chromePath = findChrome();

type Msg = Record<string, unknown> & { type?: string };
const users: Record<string, { id: string; name: string }> = { dka_good: { id: 'u1', name: 'Ana' }, dka_other: { id: 'u2', name: 'Bo' } };
let server: Server;
let relay: ReturnType<typeof createExtRelay>;
let port = 0;
const open: { close(): void }[] = [];

beforeAll(async () => {
  server = createServer((_req, res) => res.writeHead(404).end());
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as { port: number }).port;
  relay = createExtRelay({ userForKey: async (k: string) => { if (k === 'dka_boom') throw new Error('db down'); return users[k] ?? null; }, port, requestMs: 300 });
  server.on('upgrade', (req, socket, head) => { if (!relay.upgrade(req, socket, head)) socket.destroy(); });
});
afterEach(() => { for (const o of open.splice(0)) o.close(); });
afterAll(async () => { relay.close(); await new Promise((r) => server.close(r)); });

const until = async (ok: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!ok()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); }
};

/** A stand-in extension. tab: a page target's WebSocket URL to drive on attach (omit when the test drives nothing). */
function fakeExtension(key: string, o: { tab?: { ws: string; id: string }; hello?: boolean; answer?: 'allow' | 'deny' | 'ignore' } = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ext/connect`);
  const seen: Msg[] = [];
  const st = { closed: 0 as number, shareId: '' };
  let page: WebSocket | undefined;
  let router: ReturnType<typeof createRouter> | undefined;
  let queue: Msg[] = [];
  const send = (m: Msg) => ws.send(JSON.stringify(m));
  ws.onopen = () => { if (o.hello !== false) send({ type: 'hello', key, version: 'test' }); };
  ws.onclose = (e) => { st.closed = e.code || 1005; };
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as Msg;
    seen.push(m);
    if (m.type === 'ready' && m.shareId) st.shareId = String(m.shareId);
    if (m.type === 'attach' && o.tab) {
      const pending = new Map<number, (v: Msg) => void>();
      let n = 0;
      page = new WebSocket(o.tab.ws);
      page.onmessage = (pe) => {
        const pm = JSON.parse(String(pe.data)) as Msg & { id?: number; method?: string; params?: object; sessionId?: string; error?: { message: string } };
        if (pm.id !== undefined) pending.get(pm.id)?.(pm);
        else router?.onTabEvent(pm.method!, pm.params!, pm.sessionId);
      };
      page.onopen = () => {
        router = createRouter({
          targetId: o.tab!.id, title: 'Test', url: 'about:blank', // the real target id: Playwright uses it as the main frame's id
          emit: (data) => send({ type: 'cdp', data }),
          sendToTab: (method, params, sessionId) => new Promise((res, rej) => {
            const id = ++n;
            pending.set(id, (r) => (r.error ? rej(new Error((r.error as { message: string }).message)) : res(r.result as object)));
            page!.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
          }),
        });
        for (const q of queue) void router.handle(q as never);
        queue = [];
      };
    }
    if (m.type === 'detach') { page?.close(); page = undefined; router = undefined; }
    if (m.type === 'cdp') { if (router) void router.handle(m.data as never); else queue.push(m.data as Msg); }
    if (m.type === 'request-share' && o.answer !== 'ignore') {
      send({ type: 'share-answer', requestId: m.requestId, allowed: o.answer === 'allow' });
      if (o.answer === 'allow') send({ type: 'share', tabId: 9, title: 'Asked', url: 'https://asked.example/', requestId: m.requestId });
    }
  };
  const ext = {
    ws, seen, st, send,
    ready: () => until(() => seen.some((m) => m.type === 'ready')),
    share: async (tabId = 1, title = 'Test', url = 'about:blank') => {
      const before = st.shareId;
      send({ type: 'share', tabId, title, url });
      await until(() => !!st.shareId && st.shareId !== before);
      return st.shareId;
    },
    close: () => { page?.close(); ws.close(); },
  };
  open.push(ext);
  return ext;
}

describe('the extension socket', () => {
  it('refuses a bad key, and a socket that never says hello', async () => {
    const bad = fakeExtension('dka_nope');
    await until(() => bad.st.closed !== 0);
    expect(bad.st.closed).toBe(4401);
    const quiet = fakeExtension('dka_good', { hello: false });
    await until(() => quiet.ws.readyState === 1);
    await new Promise((r) => setTimeout(r, 20));
    relay.sweep(Date.now() + 11_000);
    await until(() => quiet.st.closed !== 0);
    expect(quiet.st.closed).toBe(4400); // not 4401: the extension keeps its key and tries again
  });

  it('a key lookup that fails (database down, server still starting) says try again, not signed out', async () => {
    const e = fakeExtension('dka_boom');
    await until(() => e.st.closed !== 0);
    expect(e.st.closed).toBe(1013);
  });

  it('a signed-in socket with no share stays open and lists nothing', async () => {
    const e = fakeExtension('dka_good');
    await e.ready();
    await new Promise((r) => setTimeout(r, 50));
    expect(e.st.closed).toBe(0);
    expect(relay.tabs('u1')).toEqual([]);
  });

  it('lists a share only to its own user', async () => {
    const e = fakeExtension('dka_good');
    await e.ready();
    const id = await e.share(1, 'Inbox', 'https://mail.example/');
    expect(relay.tabs('u1')).toEqual([{ shareId: id, title: 'Inbox', url: 'https://mail.example/' }]);
    expect(relay.tabs('u2')).toEqual([]);
    e.send({ type: 'tab', title: 'Sent', url: 'https://mail.example/sent' });
    await until(() => relay.tabs('u1')[0]?.title === 'Sent');
  });

  it('two browsers of one user get two shares', async () => {
    const a = fakeExtension('dka_good');
    const b = fakeExtension('dka_good');
    await a.ready(); await b.ready();
    const ia = await a.share(1); const ib = await b.share(1);
    expect(ia).not.toBe(ib);
    expect(relay.tabs('u1').map((t) => t.shareId).sort()).toEqual([ia, ib].sort());
  });

  it('a revoked key drops its socket at once', async () => {
    const e = fakeExtension('dka_good');
    await e.ready();
    relay.revoked(createHash('sha256').update('dka_good').digest('hex'));
    await until(() => e.st.closed !== 0);
    expect(e.st.closed).toBe(4401);
  });

  it('refuses another user, and an unknown share', async () => {
    const e = fakeExtension('dka_good');
    await e.ready();
    const id = await e.share();
    expect(() => relay.connect('u2', id)).toThrow(expect.objectContaining({ status: 404, message: 'That Chrome tab is no longer shared.' }));
    expect(() => relay.connect('u1', 'nope')).toThrow(expect.objectContaining({ status: 404 }));
  });

  const upgradeTo = (url: string, headers: Record<string, string> = {}) => {
    let written = '';
    const socket = { write: (x: string) => { written += x; }, destroy: () => {}, end: (x?: string) => { written += x ?? ''; } };
    relay.upgrade({ url, headers, socket: { remoteAddress: '127.0.0.1', localAddress: '127.0.0.1' } } as never, socket as never, Buffer.alloc(0));
    return written;
  };

  it('the CDP endpoint refuses anything that came through a proxy (nginx connects from 127.0.0.1 too)', async () => {
    const e = fakeExtension('dka_good');
    await e.ready();
    const id = await e.share();
    const url = new URL(relay.connect('u1', id)).pathname;
    expect(upgradeTo(url, { 'x-forwarded-for': '203.0.113.9' })).toContain('403');
    expect(upgradeTo(url, { 'x-real-ip': '203.0.113.9' })).toContain('403');
  });

  it('a CDP secret expires after 30 s, and when its share ends', async () => {
    const e = fakeExtension('dka_good');
    await e.ready();
    const id = await e.share();
    const old = new URL(relay.connect('u1', id)).pathname;
    relay.sweep(Date.now() + 31_000);
    expect(upgradeTo(old)).toContain('404');
    const next = new URL(relay.connect('u1', id)).pathname;
    e.send({ type: 'unshare', reason: 'taken-back' });
    await until(() => relay.tabs('u1').length === 0);
    const id2 = await e.share();
    expect(id2).not.toBe(id);
    expect(upgradeTo(next)).toContain('404');
  });

  it('the CDP endpoint refuses connections from other machines', () => {
    const req = { url: '/ext/cdp/abcdefghijklmnopqrstuvwx', headers: {}, socket: { remoteAddress: '10.0.0.5', localAddress: '10.0.0.1' } };
    let written = '';
    const socket = { write: (s: string) => { written += s; }, destroy: () => {}, end: (s?: string) => { written += s ?? ''; } };
    expect(relay.upgrade(req as never, socket as never, Buffer.alloc(0))).toBe(true);
    expect(written).toContain('403');
  });
});

describe('commands the tab never answers', () => {
  it('are reported with their method after 8 seconds', async () => {
    const e = fakeExtension('dka_good'); // answers nothing
    await e.ready();
    const id = await e.share();
    const ws = new WebSocket(relay.connect('u1', id));
    await new Promise((r) => { ws.onopen = r; });
    ws.send(JSON.stringify({ id: 7, method: 'Runtime.evaluate', sessionId: 'deskauto-tab', params: {} }));
    await until(() => e.seen.some((m) => m.type === 'cdp'));
    expect(relay.stalled(Date.now() + 9_000)).toEqual([{ shareId: id, method: 'Runtime.evaluate', seconds: 9 }]);
    expect(relay.stalled(Date.now() + 1_000)).toEqual([]);
    ws.close();
  });
});

describe('share requests from the dashboard', () => {
  it('resolves with the share the browser allowed', async () => {
    const e = fakeExtension('dka_good', { answer: 'allow' });
    await e.ready();
    const id = await relay.requestShare('u1');
    expect(relay.tabs('u1')).toEqual([{ shareId: id, title: 'Asked', url: 'https://asked.example/' }]);
  });

  it('deny → 403, silence → 403, no extension → 404', async () => {
    await expect(relay.requestShare('u2')).rejects.toMatchObject({ status: 404, message: 'The DeskAuto extension is not connected' });
    const d = fakeExtension('dka_good', { answer: 'deny' });
    await d.ready();
    await expect(relay.requestShare('u1')).rejects.toMatchObject({ status: 403, message: 'Not allowed in Chrome' });
    d.close();
    await until(() => d.st.closed !== 0);
    const q = fakeExtension('dka_good', { answer: 'ignore' });
    await q.ready();
    await expect(relay.requestShare('u1')).rejects.toMatchObject({ status: 403, message: 'Not allowed in Chrome' }); // requestMs: 300 here
  });
});

describe.skipIf(!chromePath)('Playwright through the relay into a real tab', () => {
  let chrome: ChildProcess;
  let browserWs = '';
  const pageWs = async () => {
    const http = browserWs.replace(/^ws:\/\/([^/]+).*/, 'http://$1');
    const list = await (await fetch(`${http}/json/list`)).json() as { id: string; type: string; webSocketDebuggerUrl: string }[];
    return list.filter((t) => t.type === 'page');
  };
  beforeAll(async () => {
    chrome = spawn(chromePath!, ['--remote-debugging-port=0', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'ext-relay-'))}`, '--no-sandbox', 'about:blank']);
    browserWs = await new Promise<string>((res, rej) => {
      let err = '';
      chrome.stderr!.on('data', (d) => { err += d; const m = /DevTools listening on (ws:\S+)/.exec(err); if (m) res(m[1]); });
      chrome.on('exit', () => rej(new Error(err)));
    });
  });
  afterAll(() => { chrome?.kill(); });

  async function sharedTab() {
    const t = (await pageWs())[0];
    const e = fakeExtension('dka_good', { tab: { ws: t.webSocketDebuggerUrl, id: t.id } });
    await e.ready();
    const id = await e.share();
    return { e, id };
  }

  it('drives the shared tab: open a page, click, read', async () => {
    const { e, id } = await sharedTab();
    const browser = await chromium.connectOverCDP(relay.connect('u1', id), { timeout: 10_000 });
    const page = browser.contexts()[0].pages()[0];
    await page.goto('data:text/html,<button onclick="document.title=\'hit\'">b</button>');
    await page.click('button');
    expect(await page.title()).toBe('hit');
    expect(e.seen.map((m) => m.type)).toContain('attach');
    expect(() => relay.connect('u1', id)).toThrow(expect.objectContaining({ status: 409, message: 'That tab is already in use by another task.' }));
    await browser.close();
    await until(() => e.seen.some((m) => m.type === 'detach'));
    const types = e.seen.map((m) => m.type);
    expect(types.indexOf('attach')).toBeLessThan(types.indexOf('detach'));
    expect(await pageWs()).toHaveLength(1); // Browser.close did not close the tab
  }, 20_000);

  it.each([
    ['unshare taken-back', { type: 'unshare', reason: 'taken-back' }, 'You took your Chrome tab back.'],
    ['detached (chrome:// navigation)', { type: 'detached', reason: 'target_closed' }, 'Your Chrome went away.'],
    ['socket closed', null, 'Your Chrome went away.'],
  ])('%s ends the task connection with a reason', async (_n, msg, reason) => {
    const { e, id } = await sharedTab();
    const browser = await chromium.connectOverCDP(relay.connect('u1', id), { timeout: 10_000 });
    let gone = false;
    browser.on('disconnected', () => { gone = true; });
    if (msg) e.send(msg); else e.ws.close();
    await until(() => gone);
    expect(relay.reason(id)).toBe(reason);
  }, 20_000);

  it('60 s of silence counts as gone', async () => {
    const { id } = await sharedTab();
    const browser = await chromium.connectOverCDP(relay.connect('u1', id), { timeout: 10_000 });
    let gone = false;
    browser.on('disconnected', () => { gone = true; });
    relay.sweep(Date.now() + 61_000);
    await until(() => gone);
    expect(relay.reason(id)).toBe('Your Chrome went away.');
  }, 20_000);
});

describe('the agent running in the extension', () => {
  it('messages reach the extension that shares the tab, and only for its owner', async () => {
    const e = fakeExtension('dka_good');
    await e.ready();
    const id = await e.share();
    expect(relay.toShare('u2', id, { type: 'agent-run' })).toBe(false);
    expect(relay.toShare('u1', 'no-such-share', { type: 'agent-run' })).toBe(false);
    expect(relay.toShare('u1', id, { type: 'agent-run', runId: 'r1' })).toBe(true);
    await until(() => e.seen.some((m) => m.type === 'agent-run' && m.runId === 'r1'));
  });

  it('agent-* messages from the extension are handed on with its share and person; others are not', async () => {
    const got: unknown[] = [];
    relay.onAgent = (shareId: string, userId: string, m: Msg) => { got.push([shareId, userId, m.type]); };
    try {
      const e = fakeExtension('dka_good');
      await e.ready();
      e.send({ type: 'agent-part', runId: 'r1' }); // not sharing yet: dropped
      const id = await e.share();
      e.send({ type: 'agent-part', runId: 'r1' });
      e.send({ type: 'something-else' });
      await until(() => got.length > 0);
      await new Promise((r) => setTimeout(r, 50));
      expect(got).toEqual([[id, 'u1', 'agent-part']]);
    } finally { relay.onAgent = undefined; }
  });

  it('a share that ends is reported with its reason', async () => {
    const ended: unknown[] = [];
    relay.onEnd = (shareId: string, reason: string) => { ended.push([shareId, reason]); };
    try {
      const e = fakeExtension('dka_good');
      await e.ready();
      const id = await e.share();
      e.send({ type: 'unshare', reason: 'taken-back' });
      await until(() => ended.some((x) => (x as string[])[0] === id));
      expect(ended.filter((x) => (x as string[])[0] === id)).toEqual([[id, 'You took your Chrome tab back.']]);
    } finally { relay.onEnd = undefined; }
  });
});
