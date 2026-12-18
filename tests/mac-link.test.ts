import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { createMacRelay } from '../server/mac-relay.mjs';

type Msg = Record<string, unknown> & { type?: string };
const users: Record<string, { id: string }> = { dka_ana: { id: 'u1' }, dka_bo: { id: 'u2' } };
const events: { userId: string; m: Msg }[] = [];
let server: Server;
let relay: ReturnType<typeof createMacRelay>;
let port = 0;
const open: WebSocket[] = [];

beforeAll(async () => {
  server = createServer((_q, r) => r.writeHead(404).end());
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as { port: number }).port;
  relay = createMacRelay({
    userForKey: async (k: string) => users[k] ?? null,
    onEvent: async (userId: string, m: Msg) => { events.push({ userId, m }); },
    onImport: async (userId: string) => ({ models: [{ name: 'Sonnet', key: userId === 'u1' ? 'sk-allowed' : undefined }] }),
  });
  server.on('upgrade', (req, socket, head) => { if (!relay.upgrade(req, socket, head)) socket.destroy(); });
});
afterEach(() => { for (const w of open.splice(0)) w.close(); events.length = 0; });
afterAll(async () => { relay.close(); await new Promise((r) => server.close(r)); });

const until = async (ok: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!ok()) { if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); }
};
async function mac(key: string, device = 'Ana’s MacBook') {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/mac/connect`);
  open.push(ws);
  const got: Msg[] = [];
  let closed: number | undefined;
  ws.addEventListener('message', (e) => got.push(JSON.parse(String(e.data))));
  ws.addEventListener('close', (e) => { closed = e.code; });
  await new Promise((r) => ws.addEventListener('open', r));
  ws.send(JSON.stringify({ type: 'hello', key, device, version: '0.1.0' }));
  await until(() => got.length > 0 || closed !== undefined);
  return { ws, got, closed: () => closed, send: (m: Msg) => ws.send(JSON.stringify(m)) };
}

describe('the Mac relay', () => {
  it('a Mac connects with its key and is listed', async () => {
    const m = await mac('dka_ana');
    expect(m.got[0]).toMatchObject({ type: 'ready' });
    m.send({ type: 'state', locked: true, asleep: false, display_off: false });
    await until(() => relay.devices('u1')[0]?.state?.locked === true);
    expect(relay.devices('u1')).toEqual([expect.objectContaining({ device: 'Ana’s MacBook', version: '0.1.0' })]);
    expect(relay.devices('u2')).toEqual([]);
  });
  it('a revoked (unknown) key is refused', async () => {
    const m = await mac('dka_gone');
    await until(() => m.closed() !== undefined);
    expect(m.closed()).toBe(4401);
  });
  it('a run goes only to that person’s Mac', async () => {
    const ana = await mac('dka_ana');
    const bo = await mac('dka_bo', 'Bo’s iMac');
    expect(relay.run('u1', { text: 'export my note', mode: 'do' })).toBe(true);
    await until(() => ana.got.some((x) => x.type === 'run'));
    expect(ana.got.find((x) => x.type === 'run')).toMatchObject({ text: 'export my note', mode: 'do' });
    expect(bo.got.some((x) => x.type === 'run')).toBe(false);
    expect(relay.run('u3', { text: 'x', mode: 'do' })).toBe(false);
  });
  it('session events land with their person', async () => {
    const m = await mac('dka_ana');
    m.send({ type: 'session-event', session: 's1', event: { type: 'tool_result', ok: true, summary: 'Clicked' } });
    await until(() => events.length === 1);
    expect(events[0]).toMatchObject({ userId: 'u1', m: { session: 's1' } });
  });
  it('an approval mirrors to the dashboard and the answer returns to the Mac', async () => {
    const m = await mac('dka_ana');
    m.send({ type: 'approval', id: 9, summary: 'Send “Q4 plan” to Team?', detail: 'It can’t be undone.' });
    await until(() => relay.approvals('u1').length === 1);
    expect(relay.approvals('u2')).toEqual([]);
    expect(relay.answer('u2', 9, true)).toBe(false);
    expect(relay.answer('u1', 9, true)).toBe(true);
    await until(() => m.got.some((x) => x.type === 'approval-answer'));
    expect(m.got.find((x) => x.type === 'approval-answer')).toMatchObject({ id: 9, yes: true });
    expect(relay.approvals('u1')).toEqual([]);
  });
  it('import is answered for that person', async () => {
    const m = await mac('dka_ana');
    m.send({ type: 'import-request' });
    await until(() => m.got.some((x) => x.type === 'import'));
    expect(m.got.find((x) => x.type === 'import')).toMatchObject({ data: { models: [{ key: 'sk-allowed' }] } });
  });
});
