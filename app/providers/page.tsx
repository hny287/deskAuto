'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { ProviderMeta } from '@/lib/providers/catalog';
import type { ConfigView } from '@/lib/providers/configs';

const BADGE: Record<ProviderMeta['desktopControl'], [string, string]> = {
  recommended: ['Recommended for desktops', 'text-accent border-accent'],
  experimental: ['Experimental on desktops', 'text-human border-human'],
  depends: ['Depends on the model', 'text-muted border-line'],
};

type Test = { ok: boolean; ms: number; error?: string };

export default function ProvidersPage() {
  const [providers, setProviders] = useState<ProviderMeta[]>([]);
  const [configs, setConfigs] = useState<ConfigView[]>([]);
  const [editing, setEditing] = useState<{ provider: ProviderMeta; config?: ConfigView } | null>(null);
  const [tests, setTests] = useState<Record<string, Test | 'running'>>({});
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [p, c] = await Promise.all([fetch('/api/providers').then((r) => r.json()), fetch('/api/configs').then((r) => r.json())]);
    setProviders(p); setConfigs(c);
  }, []);
  useEffect(() => { load().catch((e) => setError(e.message)); }, [load]);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    const f = new FormData(e.currentTarget);
    const credentials = Object.fromEntries(editing.provider.fields.map((fl) => [fl.key, String(f.get(`cred-${fl.key}`) ?? '')]));
    const body = {
      provider: editing.provider.id, model: String(f.get('model') ?? ''), name: String(f.get('name') ?? ''),
      priority: Number(f.get('priority') ?? 0), vision: f.get('vision') === 'on', enabled: f.get('enabled') === 'on', credentials,
    };
    const res = await fetch(editing.config ? `/api/configs/${editing.config.id}` : '/api/configs', {
      method: editing.config ? 'PATCH' : 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) return setError(data.error ?? 'Could not save.');
    setEditing(null); setError(null); await load();
  }

  async function test(id: string) {
    setTests((t) => ({ ...t, [id]: 'running' }));
    const r = (await fetch(`/api/configs/${id}/test`, { method: 'POST' }).then((x) => x.json())) as Test;
    setTests((t) => ({ ...t, [id]: r }));
  }

  async function remove(id: string) {
    await fetch(`/api/configs/${id}`, { method: 'DELETE' });
    await load();
  }

  const label = (id: string) => providers.find((p) => p.id === id)?.label ?? id;

  return (
    <div className="mx-auto grid max-w-5xl gap-8 px-4 py-8">
      <header className="flex flex-wrap items-baseline gap-4">
        <h1 className="font-display text-2xl font-semibold">Model providers</h1>
        <Link href="/" className="ml-auto text-sm text-accent underline-offset-2 hover:underline">Back to desktops</Link>
        <p className="w-full max-w-2xl text-muted">Add a configuration for each model you want to use. The agent needs a model that can see images. Keys are stored encrypted and never shown again.</p>
      </header>

      <section className="grid gap-3">
        <h2 className="font-display text-base font-semibold">Your configurations</h2>
        {!configs.length && <p className="text-muted">None yet. Pick a provider below. Without one, the app falls back to the AGENT_MODEL environment variables.</p>}
        <ul className="grid gap-2">
          {configs.map((c) => {
            const t = tests[c.id];
            return (
              <li key={c.id} className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-surface p-3">
                <div className="grid min-w-0 gap-0.5">
                  <span className="font-medium">{c.name}</span>
                  <span className="font-mono text-xs text-muted">{label(c.provider)} · {c.model} · priority {c.priority}{c.vision ? ' · vision' : ''}{c.enabled ? '' : ' · off'}</span>
                </div>
                <span className="ml-auto text-sm" aria-live="polite">
                  {t === 'running' && <span className="text-muted">Testing…</span>}
                  {t && t !== 'running' && (t.ok ? <span className="text-accent">Works ({t.ms} ms)</span> : <span className="text-danger">{t.error}</span>)}
                </span>
                <button type="button" onClick={() => test(c.id)} className="rounded-md border border-line px-3 py-1.5 text-sm">Test connection</button>
                <button type="button" onClick={() => setEditing({ provider: providers.find((p) => p.id === c.provider)!, config: c })} className="rounded-md border border-line px-3 py-1.5 text-sm">Edit</button>
                <button type="button" onClick={() => remove(c.id)} className="rounded-md px-3 py-1.5 text-sm text-danger">Delete</button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="grid gap-3">
        <h2 className="font-display text-base font-semibold">Providers</h2>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {providers.map((p) => (
            <li key={p.id} className="grid content-start gap-2 rounded-md border border-line bg-surface p-3">
              <span className="font-medium">{p.label}</span>
              <span className={`w-max rounded border px-1.5 py-0.5 font-mono text-[11px] ${BADGE[p.desktopControl][1]}`}>{BADGE[p.desktopControl][0]}</span>
              <p className="text-sm text-muted">{p.description}</p>
              <button type="button" onClick={() => setEditing({ provider: p })} className="w-max rounded-md bg-ink px-3 py-1.5 text-sm text-bg">Add configuration</button>
            </li>
          ))}
        </ul>
      </section>

      {editing && (
        <form onSubmit={save} className="grid gap-3 rounded-md border border-accent bg-surface p-4" aria-label="Configuration">
          <h2 className="font-display text-base font-semibold">{editing.config ? 'Edit' : 'New'} {editing.provider.label} configuration</h2>
          <Field id="name" label="Name" defaultValue={editing.config?.name} placeholder={`${editing.provider.label} agent`} />
          <label className="grid gap-1 text-sm">
            <span className="text-muted">Model</span>
            <input id="model" name="model" required list="model-suggestions" defaultValue={editing.config?.model ?? editing.provider.chatModels[0]}
              className="rounded-md border border-line bg-bg px-3 py-2 font-mono" />
            <datalist id="model-suggestions">{[...editing.provider.chatModels, ...editing.provider.embedModels].map((m) => <option key={m} value={m} />)}</datalist>
            {editing.provider.modelHint && <span className="text-xs text-muted">{editing.provider.modelHint}</span>}
          </label>
          {editing.provider.fields.map((f) => (
            <Field key={f.key} id={`cred-${f.key}`} label={`${f.label}${f.required ? '' : ' (optional)'}`} type={f.secret ? 'password' : 'text'}
              placeholder={editing.config?.credentialsSet.includes(f.key) ? 'Saved. Leave empty to keep it.' : f.placeholder} hint={f.hint} />
          ))}
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2"><input id="vision" name="vision" type="checkbox" defaultChecked={editing.config?.vision ?? editing.provider.capabilities.includes('vision')} /> Can see images</label>
            <label className="flex items-center gap-2"><input id="enabled" name="enabled" type="checkbox" defaultChecked={editing.config?.enabled ?? true} /> Enabled</label>
            <label className="flex items-center gap-2">Priority <input id="priority" name="priority" type="number" defaultValue={editing.config?.priority ?? 0} className="w-20 rounded-md border border-line bg-bg px-2 py-1" /></label>
          </div>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => { setEditing(null); setError(null); }} className="rounded-md border border-line px-3 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-bg">Save</button>
          </div>
        </form>
      )}
    </div>
  );
}

function Field(p: { id: string; label: string; defaultValue?: string; placeholder?: string; type?: string; hint?: string }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="text-muted">{p.label}</span>
      <input id={p.id} name={p.id} type={p.type ?? 'text'} defaultValue={p.defaultValue} placeholder={p.placeholder} autoComplete="off"
        className="rounded-md border border-line bg-bg px-3 py-2" />
      {p.hint && <span className="text-xs text-muted">{p.hint}</span>}
    </label>
  );
}
