/**
 * Integrations the agent can call beside the desktop: MCP servers, web search, HTTP APIs; and the cloud
 * browsers (Cloudflare Browser Run accounts) that browser-only sessions run on.
 * Secrets are sealed at rest and never returned to the browser. Tools that change something
 * wait for approval unless the integration marks them auto.
 */
import { randomUUID } from 'node:crypto';
import { createTool } from '@mastra/core/tools';
import { MCPClient } from '@mastra/mcp';
import { z } from 'zod';
import type { EventBuffer } from '../events';
import { HttpError } from '../http';
import { db } from '../db';
import { seal, unseal } from '../store';
import { gate, type ApprovalMode } from './gate';
import { httpTool } from './http';
import { readWebpage, webSearch, type SearchProvider } from './web';
import { isWriteTool } from './write-tools';
import { defaultApproval, type Autonomy } from '../autonomy';
import { CloudBrowser } from '../sandbox/cloud-browser';

export type IntegrationKind = 'mcp' | 'search' | 'http' | 'browser';
export type BrowserSettings = { provider: 'cloudflare'; accountId: string; viewport?: { width: number; height: number } };
/** The page size browser-only sessions use unless the integration sets one (the same as the desktops). */
export const DEFAULT_VIEWPORT = { width: 1920, height: 1080 };
export type McpSettings = { transport: 'http'; url: string } | { transport: 'stdio'; command: string; args: string[] };
export type IntegrationConfig = {
  id: string; kind: IntegrationKind; name: string; slug: string; enabled: boolean;
  config: McpSettings | { provider: SearchProvider } | { baseUrl: string; methods: string[]; description: string } | BrowserSettings;
  /** sealed JSON: { headers?, apiKey?, env? } */
  secrets: string;
  disabledTools: string[];
  approval: Record<string, ApprovalMode>;
  updatedAt: string;
};
export type IntegrationInput = Partial<Omit<IntegrationConfig, 'id' | 'secrets' | 'updatedAt'>> & {
  secrets?: { headers?: Record<string, string>; apiKey?: string; env?: Record<string, string> };
};
type Secrets = { headers?: Record<string, string>; apiKey?: string; env?: Record<string, string> };
type AnyTool = ReturnType<typeof createTool>;
type Owner = { events: EventBuffer; run?: { abort: AbortController } };

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'tool';
const secretsOf = (c: IntegrationConfig): Secrets => (c.secrets ? JSON.parse(unseal(c.secrets) ?? '{}') : {});

export const listIntegrations = async (): Promise<IntegrationConfig[]> =>
  (await (await db()).selectFrom('integrations').selectAll().orderBy('created_at').execute()).map((r) => ({
    id: r.id, kind: r.kind as IntegrationKind, name: r.name, slug: r.slug, enabled: r.enabled, config: r.config as IntegrationConfig['config'],
    secrets: r.secrets, disabledTools: r.disabled_tools, approval: r.approval as Record<string, ApprovalMode>, updatedAt: r.updated_at.toISOString(),
  }));

/** What the browser sees: which secrets are set, never their values. */
export function viewIntegration(c: IntegrationConfig) {
  const { secrets: _sealed, ...rest } = c;
  void _sealed;
  const s = secretsOf(c);
  return { ...rest, secretsSet: { headers: Object.keys(s.headers ?? {}), apiKey: !!s.apiKey, env: Object.keys(s.env ?? {}) } };
}

export async function saveIntegration(i: IntegrationInput & { id?: string }): Promise<IntegrationConfig> {
  const all = await listIntegrations();
  const prev = i.id ? all.find((x) => x.id === i.id) : undefined;
  if (i.id && !prev) throw new HttpError(404, 'No such integration.');
  const kind = i.kind ?? prev?.kind;
  if (!kind || !['mcp', 'search', 'http', 'browser'].includes(kind)) throw new HttpError(400, 'kind must be mcp, search, http or browser.');
  const name = i.name?.trim() || prev?.name || kind;
  const slug = slugify(i.slug ?? prev?.slug ?? name);
  if (all.some((x) => x.slug === slug && x.id !== prev?.id)) throw new HttpError(409, `Another integration already uses the name "${slug}".`);
  const config = (i.config ?? prev?.config) as IntegrationConfig['config'] | undefined;
  if (!config) throw new HttpError(400, 'config is required.');
  if (kind === 'browser') {
    const accountId = String((config as BrowserSettings).accountId ?? '').trim();
    if (!/^[0-9a-f]{32}$/i.test(accountId)) throw new HttpError(400, 'The Cloudflare account ID is 32 hex characters (dashboard → Account home → Account ID).');
    if (!prev && !i.secrets?.apiKey?.trim()) throw new HttpError(400, 'An API token with the "Browser Run - Edit" permission is required.');
    const vp = (config as BrowserSettings).viewport ?? (prev?.config as BrowserSettings | undefined)?.viewport ?? DEFAULT_VIEWPORT;
    const width = Math.round(Number(vp.width)), height = Math.round(Number(vp.height));
    if (!(width >= 800 && width <= 2560 && height >= 600 && height <= 1600)) throw new HttpError(400, 'The window size must be 800–2560 × 600–1600.');
    Object.assign(config, { provider: 'cloudflare', accountId, viewport: { width, height } });
  }
  const merged: Secrets = { ...(prev ? secretsOf(prev) : {}) };
  if (i.secrets?.apiKey?.trim()) merged.apiKey = i.secrets.apiKey.trim();
  if (i.secrets?.headers) merged.headers = { ...merged.headers, ...Object.fromEntries(Object.entries(i.secrets.headers).filter(([, v]) => v.trim())) };
  if (i.secrets?.env) merged.env = { ...merged.env, ...Object.fromEntries(Object.entries(i.secrets.env).filter(([, v]) => v.trim())) };
  const saved: IntegrationConfig = {
    id: prev?.id ?? randomUUID(), kind, name, slug, enabled: i.enabled ?? prev?.enabled ?? true, config,
    secrets: seal(JSON.stringify(merged)), disabledTools: i.disabledTools ?? prev?.disabledTools ?? [],
    approval: i.approval ?? prev?.approval ?? {}, updatedAt: new Date().toISOString(),
  };
  const row = {
    kind: saved.kind, name: saved.name, slug: saved.slug, enabled: saved.enabled, config: JSON.stringify(saved.config), secrets: saved.secrets,
    disabled_tools: JSON.stringify(saved.disabledTools), approval: JSON.stringify(saved.approval), updated_at: saved.updatedAt,
  };
  await (await db()).insertInto('integrations').values({ id: saved.id, ...row }).onConflict((oc) => oc.column('id').doUpdateSet(row)).execute()
    .catch((e: { code?: string }) => { throw e.code === '23505' ? new HttpError(409, `Another integration already uses the name "${slug}".`) : e; });
  dropClient(saved.id);
  return saved;
}

export async function deleteIntegration(id: string): Promise<void> {
  dropClient(id);
  await (await db()).deleteFrom('integrations').where('id', '=', id).execute();
}

// MCP clients are kept per integration and rebuilt when its configuration changes.
const g = globalThis as typeof globalThis & { __cuaMcp?: Map<string, MCPClient> };
const clients = (g.__cuaMcp ??= new Map());
function dropClient(id: string) {
  const c = clients.get(id);
  clients.delete(id);
  void c?.disconnect().catch(() => {});
}
function mcpClient(c: IntegrationConfig): MCPClient {
  let client = clients.get(c.id);
  if (client) return client;
  const s = secretsOf(c);
  const m = c.config as McpSettings;
  const server = m.transport === 'http'
    ? { url: new URL(m.url), requestInit: { headers: s.headers ?? {} } }
    : { command: m.command, args: m.args, env: s.env ?? {} };
  client = new MCPClient({ id: `cua-${c.id}-${c.updatedAt}`, servers: { [`mcp_${c.slug}`]: server as never }, timeout: 30_000 });
  clients.set(c.id, client);
  return client;
}

const annotationsOf = (t: unknown) => (t as { mcp?: { annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } } }).mcp?.annotations;

/** The tools one integration contributes, each with whether it changes something. */
async function toolsOf(c: IntegrationConfig): Promise<{ name: string; tool: AnyTool; write: boolean }[]> {
  if (c.kind === 'mcp') {
    const { tools, errors } = await mcpClient(c).listToolsWithErrors();
    const err = Object.values(errors ?? {})[0];
    if (err && !Object.keys(tools).length) throw new Error(String(err));
    return Object.entries(tools).map(([name, tool]) => ({
      name, tool: tool as AnyTool, write: isWriteTool(name.replace(`mcp_${c.slug}_`, ''), annotationsOf(tool)),
    }));
  }
  if (c.kind === 'search') {
    const provider = (c.config as { provider: SearchProvider }).provider ?? 'duckduckgo';
    const apiKey = secretsOf(c).apiKey;
    return [
      { name: 'web_search', write: false, tool: createTool({
        id: 'web_search', description: 'Search the public web. Returns titles, URLs and snippets; open a result with read_webpage or browser_open.',
        inputSchema: z.object({ query: z.string().min(2), limit: z.number().int().min(1).max(10).optional() }),
        execute: async ({ query, limit }) => { try { return { ok: true, results: await webSearch(query, limit ?? 6, { provider, apiKey }) }; } catch (e) { return { ok: false, error: (e as Error).message }; } },
      }) },
      { name: 'read_webpage', write: false, tool: createTool({
        id: 'read_webpage', description: 'Read a public web page as text without opening it on the desktop. Faster than the browser for reading.',
        inputSchema: z.object({ url: z.string().url(), maxChars: z.number().int().min(1000).max(50_000).optional() }),
        execute: async ({ url, maxChars }) => { try { return { ok: true, ...(await readWebpage(url, maxChars)) }; } catch (e) { return { ok: false, error: (e as Error).message }; } },
      }) },
    ];
  }
  const h = c.config as { baseUrl: string; methods: string[]; description: string };
  const tool = httpTool({ slug: c.slug, baseUrl: h.baseUrl, methods: h.methods.map((m) => m.toUpperCase()), description: h.description, headers: secretsOf(c).headers ?? {} });
  return [{ name: tool.id, tool, write: h.methods.some((m) => m.toUpperCase() !== 'GET') }];
}

/** A cloud browser account for a browser-only session: the one asked for, else the first enabled one. */
export async function browserAccount(id?: string): Promise<{ id: string; name: string; accountId: string; token: string; viewport: { width: number; height: number } } | null> {
  const all = (await listIntegrations()).filter((c) => c.kind === 'browser' && c.enabled);
  const c = (id && all.find((x) => x.id === id)) || all[0];
  const token = c && secretsOf(c).apiKey;
  const cfg = c?.config as BrowserSettings | undefined;
  return c && token ? { id: c.id, name: c.name, accountId: cfg!.accountId, token, viewport: cfg!.viewport ?? DEFAULT_VIEWPORT } : null;
}

/** Tools for a session: the chosen integrations (all enabled ones when none were chosen), gated where they change things. */
export async function integrationTools(ids: string[] | undefined, owner: Owner, autonomy: Autonomy = 'blocked'): Promise<Record<string, AnyTool>> {
  // cloud browsers are where a session runs, not tools
  const all = (await listIntegrations()).filter((c) => c.enabled && c.kind !== 'browser' && (!ids || ids.includes(c.id)));
  const out: Record<string, AnyTool> = {};
  for (const c of all) {
    try {
      for (const t of await toolsOf(c)) {
        if (c.disabledTools.includes(t.name)) continue;
        out[t.name] = gate(t.tool, c.approval[t.name] ?? defaultApproval(t.write, autonomy), owner);
      }
    } catch (e) {
      owner.events.push({ type: 'error', message: `Integration "${c.name}" is unavailable this run: ${(e as Error).message}` });
    }
  }
  return out;
}

/** Test an integration: connect and list its tools. */
export async function probe(id: string): Promise<{ ok: boolean; tools: { name: string; description: string; write: boolean }[]; error?: string }> {
  const c = (await listIntegrations()).find((x) => x.id === id);
  if (!c) throw new HttpError(404, 'No such integration.');
  if (c.kind === 'browser') { // open a real browser on the account and close it again
    const a = await browserAccount(c.id);
    if (!a) return { ok: false, tools: [], error: 'Enable this browser and give it an API token.' };
    const cb = new CloudBrowser({ accountId: a.accountId, token: a.token });
    try { await cb.get(); return { ok: true, tools: [] }; } catch (e) { return { ok: false, tools: [], error: (e as Error).message }; } finally { await cb.destroy(); }
  }
  try {
    const tools = await toolsOf(c);
    return { ok: true, tools: tools.map((t) => ({ name: t.name, description: String(t.tool.description ?? '').slice(0, 300), write: t.write })) };
  } catch (e) {
    dropClient(c.id);
    return { ok: false, tools: [], error: (e as Error).message };
  }
}
