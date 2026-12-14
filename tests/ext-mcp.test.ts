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
  });
});

describe("the side panel's MCP client", () => {
  const reply = (body: string, type: string) => new Response(body, { status: 200, headers: { 'content-type': type } });
  const result = (r: object) => JSON.stringify({ jsonrpc: '2.0', id: 1, result: r });

  it('parses a JSON reply (structuredContent first)', async () => {
    const { mcpCall } = await import('../extension/mcp.js');
    const f = async () => reply(result({ structuredContent: { session_id: 's1' }, content: [{ type: 'text', text: '{"session_id":"s1"}' }] }), 'application/json');
    expect(await mcpCall('http://d', 'dka_k', 'start_task', {}, f)).toEqual({ session_id: 's1' });
  });

  it('parses an SSE reply, from the text content', async () => {
    const { mcpCall } = await import('../extension/mcp.js');
    const f = async () => reply(`event: message\ndata: ${result({ content: [{ type: 'text', text: '{"status":"running"}' }] })}\n\n`, 'text/event-stream');
    expect(await mcpCall('http://d', 'dka_k', 'get_session', { session_id: 's1' }, f)).toEqual({ status: 'running' });
  });

  it("throws a tool error's text, and a JSON-RPC error's message", async () => {
    const { mcpCall } = await import('../extension/mcp.js');
    const toolErr = async () => reply(result({ isError: true, content: [{ type: 'text', text: 'That Chrome tab is no longer shared.' }] }), 'application/json');
    await expect(mcpCall('http://d', 'dka_k', 'start_task', {}, toolErr)).rejects.toThrow('That Chrome tab is no longer shared.');
    const rpcErr = async () => reply(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32602, message: 'Bad params' } }), 'application/json');
    await expect(mcpCall('http://d', 'dka_k', 'x', {}, rpcErr)).rejects.toThrow('Bad params');
    const http401 = async () => new Response('{"error":"Send Authorization"}', { status: 401 });
    await expect(mcpCall('http://d', 'dka_k', 'x', {}, http401)).rejects.toThrow('401');
  });

  it('posts a tools/call with the key as a Bearer header', async () => {
    const { mcpCall } = await import('../extension/mcp.js');
    let url = ''; let init: RequestInit = {};
    const f = async (u: string, i: RequestInit) => { url = u; init = i; return reply(result({ structuredContent: {} }), 'application/json'); };
    await mcpCall('http://desk.example', 'dka_k', 'stop_session', { session_id: 's1' }, f as never);
    expect(url).toBe('http://desk.example/api/mcp');
    const h = init.headers as Record<string, string>;
    expect(h.Authorization).toBe('Bearer dka_k');
    expect(h.Accept).toBe('application/json, text/event-stream');
    expect(JSON.parse(String(init.body))).toMatchObject({ jsonrpc: '2.0', method: 'tools/call', params: { name: 'stop_session', arguments: { session_id: 's1' } } });
  });
});

describe('mcpCall against the real /api/mcp handler', () => {
  it('a stateless tools/call works with the extension key (no initialize needed)', async () => {
    const { db } = await import('@/lib/db');
    const { createKey } = await import('@/lib/api-keys');
    const { default: handler } = await import('@/pages/api/mcp.app');
    const { mcpCall } = await import('../extension/mcp.js');
    await (await db()).insertInto('users').values({ id: 'mcpLive', email: 'live@x.io', name: 'Live', role: 'member', password_hash: 'x' }).execute();
    const { key } = await createKey('mcpLive', 'Chrome extension');
    // Next's res.status().json() helpers, which the handler uses for its 401
    const srv = createServer((req, res) => {
      const r = Object.assign(res, { status: (c: number) => { res.statusCode = c; return r; }, json: (b: unknown) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(b)); } });
      void handler(req as never, r as never);
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    try {
      const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
      const out = await mcpCall(base, key, 'list_sessions', {});
      expect(out).toBeDefined();
      await expect(mcpCall(base, 'dka_wrong', 'list_sessions', {})).rejects.toThrow('401');
    } finally { await new Promise((r) => srv.close(r)); }
  }, 20_000);
});
