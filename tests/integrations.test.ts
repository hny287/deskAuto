import { describe, expect, it, vi } from 'vitest';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { answer } from '@/lib/approvals';
import { EventBuffer } from '@/lib/events';
import { gate } from '@/lib/integrations/gate';
import { httpTool } from '@/lib/integrations/http';

const tick = () => new Promise((r) => setTimeout(r, 5));
const target = () => {
  const run = vi.fn(async () => ({ ok: true, done: 'sent' }));
  return { run, tool: createTool({ id: 'mcp_crm_create_contact', description: 'x', inputSchema: z.object({ name: z.string() }), execute: run }) };
};
const owner = () => ({ events: new EventBuffer(), run: { abort: new AbortController(), startedAt: 0 } });
const ctx = (id: string) => ({ agent: { toolCallId: id } }) as never;

describe('approval gate for tools that change things', () => {
  it('waits for Allow, then runs the tool', async () => {
    const { run, tool } = target(); const o = owner();
    const p = gate(tool, 'ask', o).execute!({ name: 'Ana' }, ctx('g1'));
    await tick();
    expect(run).not.toHaveBeenCalled();
    expect(o.events.since(0).find((e) => e.type === 'approval')).toMatchObject({ callId: 'g1', name: 'mcp_crm_create_contact', args: { name: 'Ana' } });
    answer('g1', { allow: true });
    await expect(p).resolves.toEqual({ ok: true, done: 'sent' });
  });
  it('returns an error to the model on Deny and never runs the tool', async () => {
    const { run, tool } = target(); const o = owner();
    const p = gate(tool, 'ask', o).execute!({ name: 'Ana' }, ctx('g2'));
    await tick();
    answer('g2', { allow: false });
    await expect(p).resolves.toEqual({ ok: false, error: 'denied by user' });
    expect(run).not.toHaveBeenCalled();
  });
  it('runs at once when set to auto', async () => {
    const { run, tool } = target();
    expect(gate(tool, 'auto', owner())).toBe(tool);
    await tool.execute!({ name: 'x' }, ctx('g3'));
    expect(run).toHaveBeenCalledOnce();
  });
});

describe('HTTP integration tool', () => {
  const cfg = { slug: 'billing', baseUrl: 'https://api.example.com/v1/', methods: ['GET', 'POST'], description: 'Billing API', headers: { authorization: 'Bearer t' } };
  it('refuses paths outside the base URL', async () => {
    const t = httpTool(cfg);
    await expect(t.execute!({ method: 'GET', path: '../admin' }, {} as never)).resolves.toMatchObject({ ok: false });
    await expect(t.execute!({ method: 'GET', path: 'https://evil.example/x' }, {} as never)).resolves.toMatchObject({ ok: false });
  });
  it('refuses methods that were not allowed', async () => {
    await expect(httpTool(cfg).execute!({ method: 'DELETE', path: 'invoices/1' }, {} as never)).resolves.toMatchObject({ ok: false, error: expect.stringContaining('DELETE') });
  });
  it('calls the API with the stored headers', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"id":1}', { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.spyOn(await import('@/lib/integrations/web'), 'assertPublicUrl').mockImplementation(async (u: string) => new URL(u));
    const r = await httpTool(cfg).execute!({ method: 'GET', path: 'invoices/1' }, {} as never);
    expect(r).toMatchObject({ ok: true, status: 200, body: '{"id":1}' });
    expect(fetchMock.mock.calls[0][0].toString()).toBe('https://api.example.com/v1/invoices/1');
    expect((fetchMock.mock.calls[0][1] as RequestInit).headers).toMatchObject({ authorization: 'Bearer t' });
    vi.restoreAllMocks();
  });
});

describe('integration store and tools', () => {
  it('seals secrets and shows only which ones are set', async () => {
    const { saveIntegration, viewIntegration, listIntegrations } = await import('@/lib/integrations');
    const c = await saveIntegration({ kind: 'http', name: 'Billing', config: { baseUrl: 'https://api.example.com/v1', methods: ['GET'], description: 'Billing' }, secrets: { headers: { authorization: 'Bearer top-secret' } } });
    expect(JSON.stringify(await listIntegrations())).not.toContain('top-secret');
    const v = viewIntegration(c);
    expect(JSON.stringify(v)).not.toContain('top-secret');
    expect(v.secretsSet.headers).toEqual(['authorization']);
    expect(v.slug).toBe('billing');
  });
  it('rejects two integrations with the same name', async () => {
    const { saveIntegration } = await import('@/lib/integrations');
    await saveIntegration({ kind: 'search', name: 'Web', config: { provider: 'duckduckgo' } });
    await expect(saveIntegration({ kind: 'search', name: 'web', config: { provider: 'duckduckgo' } })).rejects.toMatchObject({ status: 409 });
  });
  it('gates HTTP integrations that can change things, and not read-only ones', async () => {
    const { saveIntegration, integrationTools } = await import('@/lib/integrations');
    const ro = await saveIntegration({ kind: 'http', name: 'Status', config: { baseUrl: 'https://status.example.com', methods: ['GET'], description: 's' } });
    const rw = await saveIntegration({ kind: 'http', name: 'Orders', config: { baseUrl: 'https://orders.example.com', methods: ['GET', 'POST'], description: 'o' } });
    const tools = await integrationTools([ro.id, rw.id], owner());
    expect(Object.keys(tools).sort()).toEqual(['http_orders_request', 'http_status_request']);
    const o = owner();
    // A fully autonomous session runs it without asking; one that asks before irreversible actions waits.
    const free = owner();
    void (await integrationTools([rw.id], free, 'blocked')).http_orders_request.execute!({ method: 'GET', path: 'x' }, ctx('h0')).catch(() => {});
    await tick();
    expect(free.events.since(0).some((e) => e.type === 'approval')).toBe(false);
    const gated = (await integrationTools([rw.id], o, 'irreversible')).http_orders_request;
    void gated.execute!({ method: 'GET', path: 'x' }, ctx('h1'));
    await tick();
    expect(o.events.since(0).some((e) => e.type === 'approval')).toBe(true);
    answer('h1', { allow: false });
  });
  it('connects to a real MCP server over stdio, lists and gates its tools', async () => {
    const { saveIntegration, integrationTools, probe } = await import('@/lib/integrations');
    const c = await saveIntegration({ kind: 'mcp', name: 'Demo', config: { transport: 'stdio', command: 'npx', args: ['tsx', `${process.cwd()}/tests/fixtures/mcp-server.mts`] } });
    const p = await probe(c.id);
    expect(p.error).toBeUndefined();
    expect(p.tools.map((t) => [t.name, t.write]).sort()).toEqual([['mcp_demo_create_note', true], ['mcp_demo_get_greeting', false]]);
    const o = owner();
    const tools = await integrationTools([c.id], o, 'irreversible');
    expect(JSON.stringify(await tools.mcp_demo_get_greeting.execute!({ name: 'Ana' }, ctx('m1')))).toContain('hello Ana');
    const write = tools.mcp_demo_create_note.execute!({ text: 'hi' }, ctx('m2'));
    await tick();
    answer('m2', { allow: true });
    expect(JSON.stringify(await write)).toContain('saved');
  }, 60_000);
});
