'use client';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { PageHeader } from '@/components/desk/top-bar';
import { api } from '@/lib/client';
import { cn } from '@/lib/utils';

type Kind = 'mcp' | 'search' | 'http' | 'browser';
type View = {
  id: string; kind: Kind; name: string; slug: string; enabled: boolean; config: Record<string, unknown>;
  disabledTools: string[]; approval: Record<string, 'ask' | 'auto'>; secretsSet: { headers: string[]; apiKey: boolean; env: string[] };
};
type ToolInfo = { name: string; description: string; write: boolean };
type Probe = { ok: boolean; tools: ToolInfo[]; error?: string };
/** Page sizes for Cloudflare browsers (what sites see as the window, and what the agent's screenshots show). */
const SIZES = ['1920x1080', '1600x900', '1440x900', '1366x768', '1280x800'];
const sizeOf = (s: string) => { const [width, height] = s.split('x').map(Number); return { width, height }; };
const KIND: Record<Kind, string> = { mcp: 'MCP server', search: 'Web search', http: 'HTTP API', browser: 'Cloudflare browser' };

function AddDialog({ kind, onClose }: { kind: Kind | null; onClose: (saved: boolean) => void }) {
  const [transport, setTransport] = useState('http');
  const [provider, setProvider] = useState('duckduckgo');
  const [busy, setBusy] = useState(false);
  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? '').trim();
    const header = v('headerName') ? { [v('headerName')]: v('headerValue') } : undefined;
    const body = kind === 'mcp' ? {
      kind, name: v('name'),
      config: transport === 'stdio' ? { transport: 'stdio', command: v('command'), args: v('args') ? v('args').split(/\s+/) : [] } : { transport: 'http', url: v('url') },
      secrets: transport === 'stdio' ? { env: v('envName') ? { [v('envName')]: v('envValue') } : undefined } : { headers: header },
    } : kind === 'search' ? { kind, name: v('name') || 'Web', config: { provider }, secrets: { apiKey: v('apiKey') || undefined } }
      : kind === 'browser' ? { kind, name: v('name') || 'Cloudflare', config: { provider: 'cloudflare', accountId: v('accountId'), viewport: sizeOf(v('size')) }, secrets: { apiKey: v('apiKey') } }
      : { kind, name: v('name'), config: { baseUrl: v('baseUrl'), methods: f.getAll('methods').map(String), description: v('description') }, secrets: { headers: header } };
    setBusy(true);
    try { await api('/api/integrations', { method: 'POST', json: body }); toast.success('Integration added'); onClose(true); }
    catch (err) { toast.error((err as Error).message); } finally { setBusy(false); }
  }
  const F = ({ id, label, ...p }: { id: string; label: string } & React.ComponentProps<typeof Input>) => (
    <Field><FieldLabel htmlFor={id}>{label}</FieldLabel><Input id={id} name={id} autoComplete="off" {...p} /></Field>
  );
  return (
    <Dialog open={!!kind} onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle className="font-display text-xl">New {kind && KIND[kind]}</DialogTitle></DialogHeader>
        <form id="add-integration" onSubmit={add} className="grid gap-4">
          <F id="name" label="Name" placeholder={kind === 'mcp' ? 'GitHub' : kind === 'search' ? 'Web' : kind === 'browser' ? 'Cloudflare (main account)' : 'Billing API'} required={kind !== 'search' && kind !== 'browser'} />
          {kind === 'mcp' && (<>
            <Field><FieldLabel>Connection</FieldLabel>
              <Select value={transport} onValueChange={setTransport}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="http">Remote (HTTP URL)</SelectItem><SelectItem value="stdio">Local command (stdio)</SelectItem></SelectContent></Select></Field>
            {transport === 'http' ? (<>
              <F id="url" label="Server URL" placeholder="https://mcp.example.com/mcp" required className="font-mono" />
              <div className="grid grid-cols-2 gap-3"><F id="headerName" label="Header (optional)" placeholder="Authorization" /><F id="headerValue" label="Value" type="password" placeholder="Bearer …" /></div>
            </>) : (<>
              <F id="command" label="Command" placeholder="npx" required className="font-mono" />
              <F id="args" label="Arguments" placeholder="-y @modelcontextprotocol/server-github" className="font-mono" />
              <div className="grid grid-cols-2 gap-3"><F id="envName" label="Env variable (optional)" placeholder="GITHUB_TOKEN" /><F id="envValue" label="Value" type="password" /></div>
            </>)}
          </>)}
          {kind === 'search' && (<>
            <Field><FieldLabel>Provider</FieldLabel>
              <Select value={provider} onValueChange={setProvider}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{[['duckduckgo', 'DuckDuckGo (no key)'], ['tavily', 'Tavily'], ['brave', 'Brave'], ['serper', 'Serper'], ['exa', 'Exa']].map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent></Select></Field>
            {provider !== 'duckduckgo' && <F id="apiKey" label="API key" type="password" />}
          </>)}
          {kind === 'browser' && (<>
            <F id="accountId" label="Account ID" placeholder="32 hex characters" required pattern="[0-9a-fA-F]{32}" className="font-mono" />
            <F id="apiKey" label="API token" type="password" required />
            <Field><FieldLabel htmlFor="size">Window size</FieldLabel>
              <select id="size" name="size" defaultValue="1920x1080" className="h-9 rounded-md border bg-card px-3 text-sm">{SIZES.map((s) => <option key={s} value={s}>{s.replace('x', ' × ')}</option>)}</select></Field>
            <FieldDescription>Browser-only tasks run on this account’s Cloudflare Browser Run. Create a custom token with the “Browser Run → Edit” permission (Read is not enough); the account ID is on the dashboard’s Account home. Add one per account or key, then pick one in New task.</FieldDescription>
          </>)}
          {kind === 'http' && (<>
            <F id="baseUrl" label="Base URL" placeholder="https://api.example.com/v1" required className="font-mono" />
            <Field><FieldLabel htmlFor="description">What it is for</FieldLabel><Input id="description" name="description" required placeholder="Our billing API: invoices and customers" /><FieldDescription>The agent reads this.</FieldDescription></Field>
            <FieldSet><FieldLegend variant="label">Allowed methods</FieldLegend>
              <div className="flex flex-wrap gap-3">{['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => <label key={m} className="flex items-center gap-1.5 font-mono text-sm"><Checkbox name="methods" value={m} defaultChecked={m === 'GET'} />{m}</label>)}</div></FieldSet>
            <div className="grid grid-cols-2 gap-3"><F id="headerName" label="Header (optional)" placeholder="Authorization" /><F id="headerValue" label="Value" type="password" placeholder="Bearer …" /></div>
          </>)}
          <p className="text-xs text-muted-foreground">Secrets go into the vault, encrypted, and are never shown again.</p>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onClose(false)}>Cancel</Button>
          <Button type="submit" form="add-integration" disabled={busy}>{busy && <Spinner />}Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function IntegrationsPage() {
  const [items, setItems] = useState<View[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState<Kind | null>(null);
  const [probes, setProbes] = useState<Record<string, Probe | 'running'>>({});
  const load = useCallback(async () => {
    const list = await api<View[]>('/api/integrations');
    setItems(list); setSelected((s) => (s && list.some((x) => x.id === s) ? s : list[0]?.id ?? null));
  }, []);
  useEffect(() => { load().catch((e) => toast.error(e.message)); }, [load]);

  const probe = useCallback(async (id: string) => {
    setProbes((p) => ({ ...p, [id]: 'running' }));
    const r = await api<Probe>(`/api/integrations/${id}/test`, { method: 'POST' }).catch((e) => ({ ok: false, tools: [], error: (e as Error).message }));
    setProbes((p) => ({ ...p, [id]: r }));
  }, []);
  useEffect(() => { if (selected && !probes[selected]) void probe(selected); }, [selected, probes, probe]);

  const patch = async (i: View, change: Partial<View>) => {
    await api(`/api/integrations/${i.id}`, { method: 'PATCH', json: change }).catch((e) => toast.error(e.message));
    await load();
  };
  const current = items?.find((i) => i.id === selected);
  const p = current ? probes[current.id] : undefined;
  const mode = (i: View, t: ToolInfo) => (i.disabledTools.includes(t.name) ? 'off' : i.approval[t.name] ?? (t.write ? 'ask' : 'auto'));
  const setMode = (i: View, t: ToolInfo, m: string) => patch(i, m === 'off'
    ? { disabledTools: [...new Set([...i.disabledTools, t.name])] }
    : { disabledTools: i.disabledTools.filter((x) => x !== t.name), approval: { ...i.approval, [t.name]: m as 'ask' | 'auto' } });

  return (
    <div className="flex flex-wrap gap-6 px-4 py-6 md:px-7">
      <nav aria-label="Integrations" className="flex w-full flex-col gap-2 md:w-72">
        <h1 className="mb-1 text-[26px] font-bold">Integrations</h1>
        <div className="flex flex-col gap-1 rounded-2xl border bg-card p-2">
        {items?.map((i) => {
          const pr = probes[i.id];
          const tone = !i.enabled ? 'bg-muted-foreground' : pr && pr !== 'running' && !pr.ok ? 'bg-destructive' : 'bg-primary';
          return (
            <button key={i.id} type="button" onClick={() => setSelected(i.id)}
              className={cn('flex items-center gap-3 rounded-xl border border-transparent px-3 py-2.5 text-left', selected === i.id && 'border-border bg-muted')}>
              <span aria-hidden className={cn('size-2 rounded-full', tone)} />
              <span className="grid min-w-0 flex-1"><span className="truncate font-semibold">{i.name}</span><span className="text-xs text-muted-foreground">{KIND[i.kind]}</span></span>
              {pr && pr !== 'running' && pr.ok && i.kind !== 'browser' && <span className="font-mono text-xs text-muted-foreground">{pr.tools.length}</span>}
            </button>
          );
        })}
        {items && !items.length && <p className="p-2 text-sm text-muted-foreground">No integrations yet.</p>}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {(['mcp', 'search', 'http', 'browser'] as Kind[]).map((k) => <Button key={k} size="sm" variant="outline" className="border-dashed" onClick={() => setAdding(k)}><Plus />{KIND[k]}</Button>)}
        </div>
      </nav>
      <main className="flex min-w-0 flex-[999_1_600px] flex-col gap-4">
        {current ? (<>
          <PageHeader title={current.name} description={<span className="font-mono text-xs">{KIND[current.kind]} · {String(current.config.url ?? current.config.baseUrl ?? current.config.command ?? (current.kind === 'browser' ? `account ${current.config.accountId}` : current.config.provider) ?? '')}</span>}>
            {p === 'running' ? <Badge variant="secondary"><Spinner className="size-3" />Connecting</Badge>
              : p?.ok ? <Badge className="bg-primary/15 text-primary">{current.kind === 'browser' ? 'Connected · opened and closed a browser' : `Connected · ${p.tools.length} tools`}</Badge>
              : p ? <Badge variant="destructive">Not connected</Badge> : null}
            <label className="flex items-center gap-2 text-sm"><Switch checked={current.enabled} onCheckedChange={(v) => patch(current, { enabled: v })} />Enabled</label>
            <Button size="sm" variant="outline" onClick={() => probe(current.id)}>Test again</Button>
            <Button size="sm" variant="ghost" className="text-destructive" onClick={async () => { await api(`/api/integrations/${current.id}`, { method: 'DELETE' }); setSelected(null); await load(); }}>Delete</Button>
          </PageHeader>
          {p && p !== 'running' && !p.ok && <p className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{p.error}</p>}
          {current.kind === 'browser' && (
            <label className="flex w-fit items-center gap-3 rounded-xl border bg-card p-3 text-sm">Window size
              <select value={`${(current.config.viewport as { width: number } | undefined)?.width ?? 1920}x${(current.config.viewport as { height: number } | undefined)?.height ?? 1080}`}
                onChange={(e) => patch(current, { config: { ...current.config, viewport: sizeOf(e.target.value) } })} className="h-8 rounded-md border bg-background px-2">
                {SIZES.map((s) => <option key={s} value={s}>{s.replace('x', ' × ')}</option>)}
              </select>
              <span className="text-xs text-muted-foreground">for new tasks</span>
            </label>
          )}
          {current.kind === 'browser' && <p className="rounded-xl border bg-card p-3 text-sm text-muted-foreground">Browser-only tasks run here: pick “Browser only” in New task (and this account, if you have several). Test opens a real browser on the account and closes it, which uses a few seconds of browser time.</p>}
          {p && p !== 'running' && p.ok && current.kind !== 'browser' && (
            <div className="overflow-hidden rounded-2xl border bg-card">
              <div className="flex px-4 py-3 text-xs font-semibold text-muted-foreground"><span className="flex-1">Tool</span><span className="w-64">When the agent uses it</span></div>
              {p.tools.map((t) => (
                <div key={t.name} className="flex items-center gap-3 border-t px-4 py-2.5">
                  <span className="min-w-0 flex-1"><span className="font-mono text-[13px]">{t.name}</span>{t.write && <Badge variant="secondary" className="ml-2">changes things</Badge>}
                    <span className="block truncate text-xs text-muted-foreground">{t.description}</span></span>
                  <ToggleGroup type="single" variant="outline" size="sm" value={mode(current, t)} onValueChange={(v) => v && setMode(current, t, v)} className="w-64" aria-label={`When to use ${t.name}`}>
                    <ToggleGroupItem value="auto" className="flex-1">Auto</ToggleGroupItem>
                    <ToggleGroupItem value="ask" className="flex-1">Ask</ToggleGroupItem>
                    <ToggleGroupItem value="off" className="flex-1">Off</ToggleGroupItem>
                  </ToggleGroup>
                </div>
              ))}
            </div>
          )}
          {current.kind !== 'browser' && <p className="rounded-xl border bg-card p-3 text-sm text-muted-foreground">“Ask” stops the agent for your approval before the call. For autonomous sessions keep it only for tools you never want to run alone.</p>}
        </>) : <p className="rounded-2xl border bg-card p-6 text-muted-foreground">{items?.length ? 'Pick an integration.' : 'Add an MCP server, web search or an HTTP API for the agent to use beside the desktop, or a Cloudflare browser for browser-only tasks.'}</p>}
      </main>
      <AddDialog kind={adding} onClose={(saved) => { setAdding(null); if (saved) void load(); }} />
    </div>
  );
}
