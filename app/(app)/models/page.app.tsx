'use client';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { PageHeader } from '@/components/desk/top-bar';
import { api } from '@/lib/client';
import type { ProviderMeta } from '@/lib/providers/catalog';
import type { ConfigView } from '@/lib/providers/configs';
import { cn } from '@/lib/utils';
import { priceFor } from '@/lib/pricing';

type Test = { ok: boolean; ms: number; error?: string };
const FIT: Record<ProviderMeta['desktopControl'], string> = { recommended: 'Recommended for desktops', experimental: 'Experimental on desktops', depends: 'Depends on the model' };
const price = (v: FormDataEntryValue | null) => { const n = Number(String(v ?? '').trim()); return String(v ?? '').trim() && Number.isFinite(n) && n >= 0 ? n : undefined; };
const mark = (label: string) => label.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

function Editor({ provider, config, onDone }: { provider: ProviderMeta; config?: ConfigView; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [vision, setVision] = useState(config?.vision ?? provider.capabilities.includes('vision'));
  const [allowMac, setAllowMac] = useState(config?.params?.allowMac === true);
  const [enabled, setEnabled] = useState(config?.enabled ?? true);
  const [model, setModel] = useState(config?.model ?? provider.chatModels[0] ?? '');
  const list = priceFor(`${provider.id}:${model}`);
  const own = config?.params ?? {};
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try {
      const saved = await api<{ id: string }>(config ? `/api/configs/${config.id}` : '/api/configs', { method: config ? 'PATCH' : 'POST', json: {
        provider: provider.id, model: String(f.get('model') ?? ''), name: String(f.get('name') ?? ''), priority: Number(f.get('priority') ?? 0), vision, enabled,
        params: { ...own, allowMac, inputPrice: price(f.get('inputPrice')), outputPrice: price(f.get('outputPrice')), cachedPrice: price(f.get('cachedPrice')) },
        credentials: Object.fromEntries(provider.fields.map((fl) => [fl.key, String(f.get(`cred-${fl.key}`) ?? '')])),
      } });
      const t = await api<Test>(`/api/configs/${saved.id}/test`, { method: 'POST' });
      if (t.ok) toast.success(`Saved. Connected in ${t.ms} ms`); else toast.warning('Saved, but the connection test failed', { description: t.error });
      onDone();
    } catch (err) { toast.error((err as Error).message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={save} className="grid gap-4">
      <Field>
        <FieldLabel htmlFor="model">Model</FieldLabel>
        <Input id="model" name="model" required list="models" value={model} onChange={(e) => setModel(e.target.value)} className="font-mono" />
        <datalist id="models">{[...provider.chatModels, ...provider.embedModels].map((m) => <option key={m} value={m} />)}</datalist>
        {provider.modelHint && <FieldDescription>{provider.modelHint}</FieldDescription>}
      </Field>
      {provider.fields.map((fl) => (
        <Field key={fl.key}>
          <FieldLabel htmlFor={`cred-${fl.key}`}>{fl.label}{fl.required ? '' : ' (optional)'}</FieldLabel>
          <Input id={`cred-${fl.key}`} name={`cred-${fl.key}`} type={fl.secret ? 'password' : 'text'} autoComplete="off"
            placeholder={config?.credentialsSet.includes(fl.key) ? 'Saved in the vault. Leave empty to keep it.' : fl.placeholder} />
          {fl.hint && <FieldDescription>{fl.hint}</FieldDescription>}
        </Field>
      ))}
      <Field>
        <FieldLabel htmlFor="name">Name (optional)</FieldLabel>
        <Input id="name" name="name" defaultValue={config?.name} placeholder={`${provider.label} agent`} />
      </Field>
      <div className="flex flex-wrap items-center gap-5 text-sm">
        <label className="flex items-center gap-2"><Switch checked={vision} onCheckedChange={setVision} />Can see images</label>
        <label className="flex items-center gap-2"><Switch checked={enabled} onCheckedChange={setEnabled} />Enabled</label>
        <label className="flex items-center gap-2" title="DeskAuto for Mac may import this model's key into the Mac's Keychain (owners and admins only)"><Switch checked={allowMac} onCheckedChange={setAllowMac} />Allow on my Mac</label>
        <label className="flex items-center gap-2">Priority<Input name="priority" type="number" defaultValue={config?.priority ?? 0} className="w-20" /></label>
      </div>
      <Field>
        <FieldLabel>Price per million tokens (USD)</FieldLabel>
        <div className="grid grid-cols-3 gap-2">
          {([['inputPrice', 'Input', list?.input], ['outputPrice', 'Output', list?.output], ['cachedPrice', 'Cached input', list?.cached]] as const).map(([k, label, def]) => (
            <label key={k} className="grid gap-1 text-xs text-muted-foreground">{label}
              <Input name={k} inputMode="decimal" defaultValue={own[k] ?? ''} placeholder={def !== undefined ? String(def) : 'unknown'} className="font-mono" /></label>
          ))}
        </div>
        <FieldDescription>{list ? 'Leave empty to use the list price shown.' : 'No list price for this model: set one to see its cost on Observability.'}</FieldDescription>
      </Field>
      <p className="text-xs text-muted-foreground">Desktop control needs a model that can see images.</p>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>{busy && <Spinner />}Save and test</Button>
        <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}

export default function ModelsPage() {
  const [providers, setProviders] = useState<ProviderMeta[]>([]);
  const [configs, setConfigs] = useState<ConfigView[]>([]);
  const [tests, setTests] = useState<Record<string, Test | 'running'>>({});
  const [editing, setEditing] = useState<{ provider: ProviderMeta; config?: ConfigView } | null>(null);
  const load = useCallback(async () => {
    const [p, c] = await Promise.all([api<ProviderMeta[]>('/api/providers'), api<ConfigView[]>('/api/configs')]);
    setProviders(p); setConfigs(c);
  }, []);
  useEffect(() => { load().catch((e) => toast.error(e.message)); }, [load]);
  useEffect(() => { if (providers.length && !editing && !configs.length) setEditing({ provider: providers[0] }); }, [providers, configs.length, editing]);
  const label = (id: string) => providers.find((p) => p.id === id)?.label ?? id;

  async function test(id: string) {
    setTests((t) => ({ ...t, [id]: 'running' }));
    const r = await api<Test>(`/api/configs/${id}/test`, { method: 'POST' }).catch((e) => ({ ok: false, ms: 0, error: (e as Error).message }));
    setTests((t) => ({ ...t, [id]: r }));
  }

  return (
    <div className="flex flex-wrap gap-6 px-4 py-6 md:px-7">
      <main className="flex min-w-0 flex-[999_1_600px] flex-col gap-4">
        <PageHeader title="Models" description="Shared with the team. Keys are encrypted in the vault and never shown again." />
        <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-3">
          {configs.map((c) => {
            const t = tests[c.id];
            return (
              <article key={c.id} className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
                <div className="flex items-center gap-3">
                  <span aria-hidden className="grid size-9 place-items-center rounded-lg bg-muted font-display text-[13px] font-bold">{mark(label(c.provider))}</span>
                  <span className="grid min-w-0"><span className="truncate font-semibold">{c.name}</span><span className="truncate font-mono text-xs text-muted-foreground">{c.provider} · {c.model}</span></span>
                  <Badge variant={c.enabled ? 'default' : 'secondary'} className={cn('ml-auto', c.enabled && 'bg-primary/15 text-primary')}>{c.enabled ? 'On' : 'Off'}</Badge>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {c.vision && <Badge variant="secondary">Sees the screen</Badge>}
                  <Badge variant="secondary">Priority {c.priority}</Badge>
                  <Badge variant="secondary">{(c.contextWindow / 1000).toLocaleString()}k context</Badge>
                </div>
                <p className="min-h-5 text-xs" aria-live="polite">
                  {t === 'running' ? <span className="flex items-center gap-1.5 text-muted-foreground"><Spinner className="size-3" />Testing…</span>
                    : t ? (t.ok ? <span className="text-primary">Works ({t.ms} ms)</span> : <span className="text-destructive">{t.error}</span>) : null}
                </p>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => test(c.id)}>Test connection</Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditing({ provider: providers.find((p) => p.id === c.provider)!, config: c })}>Edit</Button>
                  <Button size="sm" variant="ghost" className="ml-auto text-destructive" onClick={async () => { await api(`/api/configs/${c.id}`, { method: 'DELETE' }); await load(); }}>Delete</Button>
                </div>
              </article>
            );
          })}
          {!configs.length && <p className="rounded-2xl border bg-card p-6 text-muted-foreground">No models yet. Add one on the right; until then the app uses the AGENT_MODEL settings from the server.</p>}
        </div>
      </main>
      <aside aria-label="Add or edit a model" className="flex min-w-0 flex-[1_1_320px] flex-col gap-4 self-start rounded-2xl border bg-card p-5 lg:max-w-[420px]">
        <h2 className="text-lg font-bold">{editing?.config ? `Edit ${editing.config.name}` : 'Add a model'}</h2>
        {!editing?.config && (
          <div className="grid grid-cols-2 gap-1.5">
            {providers.map((p) => (
              <Button key={p.id} variant={editing?.provider.id === p.id ? 'default' : 'outline'} size="sm" onClick={() => setEditing({ provider: p })}>{p.label}</Button>
            ))}
          </div>
        )}
        {editing ? (
          <>
            <p className="text-xs text-muted-foreground">{FIT[editing.provider.desktopControl]} · {editing.provider.description}</p>
            <Editor key={`${editing.provider.id}-${editing.config?.id ?? 'new'}`} provider={editing.provider} config={editing.config} onDone={() => { setEditing(null); void load(); }} />
          </>
        ) : <p className="text-sm text-muted-foreground">Pick a provider.</p>}
      </aside>
    </div>
  );
}
