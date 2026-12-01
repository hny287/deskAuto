'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

type Kind = 'mcp' | 'search' | 'http';
type View = {
  id: string; kind: Kind; name: string; slug: string; enabled: boolean; config: Record<string, unknown>;
  disabledTools: string[]; approval: Record<string, 'ask' | 'auto'>; secretsSet: { headers: string[]; apiKey: boolean; env: string[] };
};
type ToolInfo = { name: string; description: string; write: boolean };
type Probe = { ok: boolean; tools: ToolInfo[]; error?: string };

const KIND_LABEL: Record<Kind, string> = { mcp: 'MCP server', search: 'Web search', http: 'HTTP API' };

export default function IntegrationsPage() {
  const [items, setItems] = useState<View[]>([]);
  const [adding, setAdding] = useState<Kind | null>(null);
  const [probes, setProbes] = useState<Record<string, Probe | 'running'>>({});
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => setItems(await fetch('/api/integrations').then((r) => r.json())), []);
  useEffect(() => { load().catch((e) => setError(e.message)); }, [load]);

  async function call(url: string, method: string, body?: unknown) {
    const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const data = res.status === 204 ? null : await res.json();
    if (!res.ok) throw new Error(data?.error ?? 'Request failed.');
    return data;
  }

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? '').trim();
    const header = v('headerName') ? { [v('headerName')]: v('headerValue') } : undefined;
    const body =
      adding === 'mcp' ? {
        kind: 'mcp', name: v('name'),
        config: v('transport') === 'stdio' ? { transport: 'stdio', command: v('command'), args: v('args') ? v('args').split(/\s+/) : [] } : { transport: 'http', url: v('url') },
        secrets: v('transport') === 'stdio' ? { env: v('envName') ? { [v('envName')]: v('envValue') } : undefined } : { headers: header },
      } : adding === 'search' ? {
        kind: 'search', name: v('name') || 'Web', config: { provider: v('provider') }, secrets: { apiKey: v('apiKey') || undefined },
      } : {
        kind: 'http', name: v('name'), config: { baseUrl: v('baseUrl'), methods: f.getAll('methods').map(String), description: v('description') }, secrets: { headers: header },
      };
    try { await call('/api/integrations', 'POST', body); setAdding(null); setError(null); await load(); } catch (err) { setError((err as Error).message); }
  }

  async function test(id: string) {
    setProbes((p) => ({ ...p, [id]: 'running' }));
    const result = await call(`/api/integrations/${id}/test`, 'POST');
    setProbes((p) => ({ ...p, [id]: result }));
  }

  async function patch(i: View, change: Partial<View>) {
    await call(`/api/integrations/${i.id}`, 'PATCH', { ...change });
    await load();
  }

  return (
    <div className="mx-auto grid max-w-5xl gap-8 px-4 py-8">
      <header className="flex flex-wrap items-baseline gap-4">
        <h1 className="font-display text-2xl font-semibold">Integrations</h1>
        <Link href="/" className="ml-auto text-sm text-accent underline-offset-2 hover:underline">Back to desktops</Link>
        <p className="w-full max-w-2xl text-muted">Tools the agent can use beside the desktop. Anything that changes something waits for your approval in the step log, unless you set it to run without asking.</p>
      </header>

      <div className="flex flex-wrap gap-2">
        {(['mcp', 'search', 'http'] as Kind[]).map((k) => (
          <button key={k} type="button" onClick={() => setAdding(k)} className="rounded-md bg-ink px-3 py-1.5 text-sm text-bg">Add {KIND_LABEL[k]}</button>
        ))}
      </div>

      {adding && (
        <form onSubmit={add} className="grid gap-3 rounded-md border border-accent bg-surface p-4" aria-label="New integration">
          <h2 className="font-display text-base font-semibold">New {KIND_LABEL[adding]}</h2>
          <In id="name" label="Name" placeholder={adding === 'mcp' ? 'GitHub' : adding === 'search' ? 'Web' : 'Billing API'} required={adding !== 'search'} />
          {adding === 'mcp' && (
            <>
              <label className="grid gap-1 text-sm"><span className="text-muted">Connection</span>
                <select id="transport" name="transport" className="rounded-md border border-line bg-bg px-3 py-2"><option value="http">Remote (HTTP URL)</option><option value="stdio">Local command (stdio)</option></select></label>
              <In id="url" label="Server URL (remote)" placeholder="https://mcp.example.com/mcp" />
              <In id="headerName" label="Header name (remote, optional)" placeholder="Authorization" />
              <In id="headerValue" label="Header value" type="password" placeholder="Bearer …" />
              <In id="command" label="Command (local)" placeholder="npx" />
              <In id="args" label="Arguments (local)" placeholder="-y @modelcontextprotocol/server-github" />
              <In id="envName" label="Environment variable name (local, optional)" placeholder="GITHUB_TOKEN" />
              <In id="envValue" label="Environment variable value" type="password" />
            </>
          )}
          {adding === 'search' && (
            <>
              <label className="grid gap-1 text-sm"><span className="text-muted">Provider</span>
                <select id="provider" name="provider" className="rounded-md border border-line bg-bg px-3 py-2">
                  <option value="duckduckgo">DuckDuckGo (no key)</option><option value="tavily">Tavily</option><option value="brave">Brave</option><option value="serper">Serper</option><option value="exa">Exa</option>
                </select></label>
              <In id="apiKey" label="API key (not needed for DuckDuckGo)" type="password" />
            </>
          )}
          {adding === 'http' && (
            <>
              <In id="baseUrl" label="Base URL" placeholder="https://api.example.com/v1" required />
              <In id="description" label="What it is for (the agent reads this)" placeholder="Our billing API: invoices and customers" required />
              <fieldset className="flex flex-wrap gap-3 text-sm"><legend className="mb-1 text-muted">Allowed methods</legend>
                {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => <label key={m} className="flex items-center gap-1"><input type="checkbox" name="methods" value={m} defaultChecked={m === 'GET'} /> {m}</label>)}
              </fieldset>
              <In id="headerName" label="Header name (optional)" placeholder="Authorization" />
              <In id="headerValue" label="Header value" type="password" placeholder="Bearer …" />
            </>
          )}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => { setAdding(null); setError(null); }} className="rounded-md border border-line px-3 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-bg">Save</button>
          </div>
        </form>
      )}

      <ul className="grid gap-3">
        {!items.length && <li className="text-muted">No integrations yet.</li>}
        {items.map((i) => {
          const p = probes[i.id];
          return (
            <li key={i.id} className="grid gap-2 rounded-md border border-line bg-surface p-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-medium">{i.name}</span>
                <span className="rounded bg-sunk px-1.5 py-0.5 font-mono text-[11px] text-muted">{KIND_LABEL[i.kind]}</span>
                <label className="ml-auto flex items-center gap-1 text-sm"><input type="checkbox" checked={i.enabled} onChange={(e) => patch(i, { enabled: e.target.checked })} /> Enabled</label>
                <button type="button" onClick={() => test(i.id)} className="rounded-md border border-line px-3 py-1.5 text-sm">Test</button>
                <button type="button" onClick={() => call(`/api/integrations/${i.id}`, 'DELETE').then(load)} className="rounded-md px-3 py-1.5 text-sm text-danger">Delete</button>
              </div>
              {p === 'running' && <p className="text-sm text-muted">Connecting…</p>}
              {p && p !== 'running' && !p.ok && <p className="text-sm text-danger">{p.error}</p>}
              {p && p !== 'running' && p.ok && (
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs uppercase text-muted"><th className="py-1">Tool</th><th>Changes things</th><th>On</th><th>Approval</th></tr></thead>
                  <tbody>
                    {p.tools.map((t) => (
                      <tr key={t.name} className="border-t border-line">
                        <td className="py-1 font-mono text-xs" title={t.description}>{t.name}</td>
                        <td>{t.write ? 'yes' : 'no'}</td>
                        <td><input type="checkbox" aria-label={`Use ${t.name}`} checked={!i.disabledTools.includes(t.name)}
                          onChange={(e) => patch(i, { disabledTools: e.target.checked ? i.disabledTools.filter((x) => x !== t.name) : [...i.disabledTools, t.name] })} /></td>
                        <td>
                          <select aria-label={`Approval for ${t.name}`} value={i.approval[t.name] ?? (t.write ? 'ask' : 'auto')} className="rounded border border-line bg-bg px-1"
                            onChange={(e) => patch(i, { approval: { ...i.approval, [t.name]: e.target.value as 'ask' | 'auto' } })}>
                            <option value="ask">Ask me</option><option value="auto">Run without asking</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function In(p: { id: string; label: string; placeholder?: string; type?: string; required?: boolean }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="text-muted">{p.label}</span>
      <input id={p.id} name={p.id} type={p.type ?? 'text'} placeholder={p.placeholder} required={p.required} autoComplete="off" className="rounded-md border border-line bg-bg px-3 py-2" />
    </label>
  );
}
