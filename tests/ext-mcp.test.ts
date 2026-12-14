import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { createExtRelay } from '../server/ext-relay.mjs';
import type { User } from '@/lib/auth';

// The side panel starts tasks through the MCP tools with its own key: a share id alone must not let anyone else in.
let server: Server;
let relay: ReturnType<typeof createExtRelay>;
let shareId = '';
let ws: WebSocket;
const user = (id: string) => ({ id, email: `${id}@x.io`, name: id, role: 'member', disabled: false, invited: false, lastSeenAt: null, createdAt: '' }) as User;

beforeAll(async () => {
  server = createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  relay = createExtRelay({ userForKey: async (k: string) => (k === 'dka_a' ? { id: 'mcpA' } : null), port });
  server.on('upgrade', (req, socket, head) => { if (!relay.upgrade(req, socket, head)) socket.destroy(); });
  (globalThis as { __ext?: unknown }).__ext = relay;
  ws = new WebSocket(`ws://127.0.0.1:${port}/ext/connect`);
  await new Promise<void>((res) => {
    ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', key: 'dka_a' }));
    ws.onmessage = (e) => {
      const m = JSON.parse(String(e.data));
      if (m.type === 'ready' && !m.shareId) ws.send(JSON.stringify({ type: 'share', tabId: 1, title: 'A', url: 'about:blank' }));
      if (m.shareId) { shareId = m.shareId; res(); }
    };
  });
});
afterAll(async () => { ws.close(); relay.close(); delete (globalThis as { __ext?: unknown }).__ext; await new Promise((r) => server.close(r)); });

describe('start_task in a shared Chrome tab', () => {
  it("is refused with another user's ext: id", async () => {
    const { deskTools } = await import('@/lib/mcp/tools');
    const tools = deskTools(user('mcpB'), 'http://127.0.0.1:3100');
    const err = await tools.start_task.execute!({ task: 'x', runs_on: 'browser', browser_id: `ext:${shareId}` } as never, {} as never).catch((e: Error) => e.message);
    expect(String(err)).toContain('That Chrome tab is no longer shared.');
  }, 20_000); // the first import of the MCP tools is slow when the whole suite runs
});
