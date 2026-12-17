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

type Kind = 'mcp' | 'search' | 'http' | 'browser' | 'desktop';
type View = {
  id: string; kind: Kind; name: string; slug: string; enabled: boolean; config: Record<string, unknown>;
  disabledTools: string[]; approval: Record<string, 'ask' | 'auto'>; secretsSet: { headers: string[]; apiKey: boolean; env: string[] };
};
type ToolInfo = { name: string; description: string; write: boolean };
type Probe = { ok: boolean; tools: ToolInfo[]; error?: string };
/** Page sizes for Cloudflare browsers (what sites see as the window, and what the agent's screenshots show). */
const SIZES = ['1920x1080', '1600x900', '1440x900', '1366x768', '1280x800'];
const sizeOf = (s: string) => { const [width, height] = s.split('x').map(Number); return { width, height }; };
const KIND: Record<Kind, string> = { mcp: 'MCP server', search: 'Web search', http: 'HTTP API', browser: 'Browser', desktop: 'Desktop (E2B)' };
/** Where browser-only tasks can run, and what each needs. */
const BROWSERS: Record<string, { label: string; key?: string; help: string; local?: boolean }> = {
  cloudflare: { label: 'Cloudflare Browser Run', key: 'API token', help: 'A custom token with the “Browser Run → Edit” permission (Read is not enough); the account ID is on the dashboard’s Account home.' },
  browserbase: { label: 'Browserbase', key: 'API key', help: 'The API key from the Browserbase dashboard. The project ID is optional (the key’s project is used). Comes with a live view you can take over.' },
  browseruse: { label: 'Browser Use (cloud)', key: 'API key', help: 'The API key from the Browser Use cloud dashboard. Comes with a live view you can take over.' },
  playwright: { label: 'Playwright', local: true, help: 'DeskAuto starts one Playwright server container on this machine (Microsoft’s Playwright image) and keeps it running. Every task gets its own fresh browser in it. No key needed.' },
  'browseruse-local': { label: 'Browser Use', local: true, help: 'DeskAuto builds and starts one Browser Use container on this machine (open-source browser-use with Chromium; the first build takes a few minutes). Every task gets its own headless browser, and the agent can hand whole web tasks to browser-use, which uses the task’s own model (any but Bedrock). No key needed; no live view (the page is shown instead).' },
};
const kindLabel = (i: { kind: Kind; config: Record<string, unknown> }) => {
  const b = i.kind === 'browser' ? BROWSERS[String(i.config.provider ?? 'cloudflare')] : undefined;
  return b ? `${b.label}${b.local ? ' (local)' : ''}` : i.kind === 'browser' ? 'Browser' : KIND[i.kind];
};

function AddDialog({ kind, onClose }: { kind: Kind | null; onClose: (saved: boolean) => void }) {
  const [transport, setTransport] = useState('http');
  const [provider, setProvider] = useState('duckduckgo');
  const [browser, setBrowser] = useState('cloudflare');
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
      : kind === 'browser' ? { kind, name: v('name') || BROWSERS[browser].label, config: { provider: browser, accountId: v('accountId') || undefined, projectId: v('projectId') || undefined, viewport: sizeOf(v('size')) }, secrets: { apiKey: v('apiKey') || undefined } }
      : kind === 'desktop' ? { kind, name: v('name') || 'E2B', config: { provider: 'e2b' }, secrets: { apiKey: v('apiKey') } }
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
          {kind === 'desktop' && (<>
            <F id="apiKey" label="E2B API key" type="password" required />
            <FieldDescription>Desktop tasks can run on E2B instead of this server: pick it in New task. E2B’s desktop is Ubuntu 22.04 with XFCE at 1280 × 720; the agent uses the screen and shell there (no browser tools), and there are no profiles.</FieldDescription>
          </>)}
          {kind === 'browser' && (<>
            <Field><FieldLabel htmlFor="provider">Provider</FieldLabel>
              <select id="provider" value={browser} onChange={(e) => setBrowser(e.target.value)} className="h-9 rounded-md border bg-card px-3 text-sm">{([['Cloud', false], ['Local (this server)', true]] as const).map(([g, local]) => <optgroup key={g} label={g}>{Object.entries(BROWSERS).filter(([, b]) => !!b.local === local).map(([k, b]) => <option key={k} value={k}>{b.label}</option>)}</optgroup>)}</select></Field>
            {browser === 'cloudflare' && <F id="accountId" label="Account ID" placeholder="32 hex characters" required pattern="[0-9a-fA-F]{32}" className="font-mono" />}
            {browser === 'browserbase' && <F id="projectId" label="Project ID (optional)" className="font-mono" />}
            {BROWSERS[browser].key && <F id="apiKey" label={BROWSERS[browser].key!} type="password" required />}
            <Field><FieldLabel htmlFor="size">Window size</FieldLabel>
              <select id="size" name="size" defaultValue="1920x1080" className="h-9 rounded-md border bg-card px-3 text-sm">{SIZES.map((s) => <option key={s} value={s}>{s.replace('x', ' × ')}</option>)}</select></Field>
            <FieldDescription>{BROWSERS[browser].help} Add as many as you like, then pick one in New task.</FieldDescription>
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
              <span className="grid min-w-0 flex-1"><span className="truncate font-semibold">{i.name}</span><span className="text-xs text-muted-foreground">{kindLabel(i)}</span></span>
              {pr && pr !== 'running' && pr.ok && i.kind !== 'browser' && i.kind !== 'desktop' && <span className="font-mono text-xs text-muted-foreground">{pr.tools.length}</span>}
            </button>
          );
        })}
        {items && !items.length && <p className="p-2 text-sm text-muted-foreground">No integrations yet.</p>}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {(['mcp', 'search', 'http', 'browser', 'desktop'] as Kind[]).map((k) => <Button key={k} size="sm" variant="outline" className="border-dashed" onClick={() => setAdding(k)}><Plus />{KIND[k]}</Button>)}
        </div>
      </nav>
      <main className="flex min-w-0 flex-[999_1_600px] flex-col gap-4">
        {current ? (<>
          <PageHeader title={current.name} description={<span className="font-mono text-xs">{kindLabel(current)}{current.config.accountId ? ` · account ${current.config.accountId}` : ''}{current.kind === 'mcp' || current.kind === 'http' || current.kind === 'search' ? ` · ${String(current.config.url ?? current.config.baseUrl ?? current.config.command ?? current.config.provider ?? '')}` : ''}</span>}>
            {p === 'running' ? <Badge variant="secondary"><Spinner className="size-3" />Connecting</Badge>
              : p?.ok ? <Badge className="bg-primary/15 text-primary">{current.kind === 'browser' ? 'Connected · opened and closed a browser' : current.kind === 'desktop' ? 'Connected · started a desktop and took a screenshot' : `Connected · ${p.tools.length} tools`}</Badge>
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
          {current.kind === 'browser' && (() => {
            const cloud = ['cloudflare', 'browserbase', 'browseruse'].includes(String(current.config.provider ?? 'cloudflare'));
            const value = (current.config.afterTask as string | undefined) ?? (cloud ? 'close' : 'keep');
            return (
              <label className="flex w-fit flex-wrap items-center gap-3 rounded-xl border bg-card p-3 text-sm">After a task
                <select value={value} onChange={(e) => patch(current, { config: { ...current.config, afterTask: e.target.value } })} className="h-8 rounded-md border bg-background px-2">
                  <option value="keep">Keep it open until I close the session</option>
                  <option value="close">Close it{cloud ? ' (stops billing)' : ''}</option>
                </select>
                <span className="text-xs text-muted-foreground">{cloud && value === 'keep' ? 'A cloud browser is billed while it stays open.' : 'Follow-ups continue in the same browser while it is open.'}</span>
              </label>
            );
          })()}
          {current.kind === 'browser' && <p className="rounded-xl border bg-card p-3 text-sm text-muted-foreground">Browser-only tasks run here: pick “Browser only” in New task (and this account, if you have several). Test opens a real browser on the account and closes it, which uses a few seconds of browser time.</p>}
          {current.kind === 'desktop' && <p className="rounded-xl border bg-card p-3 text-sm text-muted-foreground">Desktop tasks can run here: pick it under “Desktop” in New task. Test starts a real E2B desktop, takes a screenshot and ends it (a few seconds of E2B time).</p>}
          {p && p !== 'running' && p.ok && current.kind !== 'browser' && current.kind !== 'desktop' && (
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
          {current.kind !== 'browser' && current.kind !== 'desktop' && <p className="rounded-xl border bg-card p-3 text-sm text-muted-foreground">“Ask” stops the agent for your approval before the call. For autonomous sessions keep it only for tools you never want to run alone.</p>}
        </>) : <p className="rounded-2xl border bg-card p-6 text-muted-foreground">{items?.length ? 'Pick an integration.' : 'Add an MCP server, web search or an HTTP API for the agent to use beside the desktop, or a Cloudflare browser for browser-only tasks.'}</p>}
      </main>
      <AddDialog kind={adding} onClose={(saved) => { setAdding(null); if (saved) void load(); }} />
    </div>
  );
}
