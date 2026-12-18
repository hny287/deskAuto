// DeskAuto for Mac's link (optional; spec 13). Plain JS: loaded by server.mjs before Next.
//
// /mac/connect  the Mac app's socket. First message { type: 'hello', key, device, version } (an API key made in
//               Account › Mac app, never in the URL). The Mac sends its session events (one way), approvals waiting on
//               a person, its state (locked, asleep) and import requests; the server sends runs started from the
//               dashboard or the phone, and approval answers. A deleted key is refused (4401): that is how a Mac is revoked.
import { WebSocketServer } from 'ws';

const SILENCE_MS = 60_000;
const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };

/**
 * @param {{ userForKey: (key: string) => Promise<{ id: string } | null>,
 *           onEvent?: (userId: string, m: Record<string, unknown>) => Promise<void>,
 *           onImport?: (userId: string) => Promise<unknown> }} o
 */
export function createMacRelay({ userForKey, onEvent, onImport }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });
  /** @type {Set<{ ws: import('ws').WebSocket, userId?: string, device?: string, version?: string, state?: Record<string, boolean>, seen: number }>} */
  const macs = new Set();
  /** @type {Map<string, { userId: string, mac: object, id: number, summary: string, detail: string, at: number }>} */
  const approvals = new Map();
  const akey = (userId, id) => `${userId}:${id}`;

  function onMac(ws) {
    const mac = { ws, seen: Date.now() };
    macs.add(mac);
    ws.on('message', async (raw) => {
      mac.seen = Date.now();
      let m;
      try { m = JSON.parse(String(raw)); } catch { return; }
      if (!mac.userId) {
        if (m?.type !== 'hello' || typeof m.key !== 'string') return ws.close(4400, 'Say hello first.');
        let user;
        try { user = await userForKey(m.key); } catch { return ws.close(1013, 'Try again shortly.'); }
        if (!user) { send(ws, { type: 'error', message: 'That key is not valid any more: link this Mac again.' }); return ws.close(4401, 'Unknown key.'); }
        mac.userId = user.id;
        mac.device = String(m.device ?? 'Mac').slice(0, 80);
        mac.version = String(m.version ?? '').slice(0, 20);
        return send(ws, { type: 'ready', device: mac.device });
      }
      switch (m?.type) {
        case 'ping': return send(ws, { type: 'pong' });
        case 'state': mac.state = { locked: Boolean(m.locked), asleep: Boolean(m.asleep), display_off: Boolean(m.display_off) }; return;
        case 'session-event': case 'picture': case 'session-end':
          try { await onEvent?.(mac.userId, m); } catch { /* recording must never break the Mac's run */ }
          return;
        case 'approval':
          approvals.set(akey(mac.userId, Number(m.id)), { userId: mac.userId, mac, id: Number(m.id), summary: String(m.summary ?? ''), detail: String(m.detail ?? ''), at: Date.now() });
          try { await onEvent?.(mac.userId, m); } catch { /* the dashboard and phone read approvals() */ }
          return;
        case 'approval-done': approvals.delete(akey(mac.userId, Number(m.id))); return;
        case 'import-request': {
          let data = null;
          try { data = await onImport?.(mac.userId); } catch (e) { return send(ws, { type: 'error', message: `Import failed: ${e instanceof Error ? e.message : e}` }); }
          return send(ws, { type: 'import', data });
        }
      }
    });
    ws.on('close', () => {
      macs.delete(mac);
      for (const [k, a] of approvals) if (a.mac === mac) approvals.delete(k);
    });
  }
  wss.on('connection', onMac);
  const sweep = setInterval(() => { for (const m of macs) if (Date.now() - m.seen > SILENCE_MS) m.ws.terminate(); }, SILENCE_MS / 2);
  sweep.unref?.();

  const mine = (userId) => [...macs].filter((m) => m.userId === userId);
  return {
    upgrade(req, socket, head) {
      if (!req.url?.startsWith('/mac/connect')) return false;
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
      return true;
    },
    /** This person's linked Macs that are online. */
    devices(userId) {
      return mine(userId).map((m) => ({ device: m.device, version: m.version, state: m.state ?? null, seen: m.seen }));
    },
    /**
     * Start a task on this person's Mac (the first online one, or the named device). False when none is online.
     * @param {string} userId
     * @param {{ text: string, mode?: string, device?: string }} task
     */
    run(userId, { text, mode = 'do', device }) {
      const m = mine(userId).find((x) => !device || x.device === device);
      if (!m || typeof text !== 'string' || !text.trim()) return false;
      send(m.ws, { type: 'run', text: text.slice(0, 4000), mode: ['do', 'show', 'confirm'].includes(mode) ? mode : 'do' });
      return true;
    },
    stop(userId) {
      for (const m of mine(userId)) send(m.ws, { type: 'stop' });
    },
    approvals(userId) {
      return [...approvals.values()].filter((a) => a.userId === userId).map(({ id, summary, detail, at }) => ({ id, summary, detail, at }));
    },
    /** The person's answer from the dashboard or the phone, back to the Mac that asked. */
    answer(userId, id, yes) {
      const a = approvals.get(akey(userId, Number(id)));
      if (!a) return false;
      approvals.delete(akey(userId, Number(id)));
      send(a.mac.ws, { type: 'approval-answer', id: Number(id), yes: Boolean(yes) });
      return true;
    },
    close() {
      clearInterval(sweep);
      for (const m of macs) m.ws.terminate();
      wss.close();
    },
  };
}
