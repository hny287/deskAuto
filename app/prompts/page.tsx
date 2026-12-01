'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { Preset, Template } from '@/lib/types';

type Config = { id: string; name: string; vision: boolean };
type Integration = { id: string; name: string };

const num = (v: FormDataEntryValue | null) => (v && Number(v) > 0 ? Number(v) : undefined);

export default function PromptsPage() {
  const [presets, setPresets] = useState<Preset[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [configs, setConfigs] = useState<Config[]>([]);
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [editing, setEditing] = useState<Preset | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [p, c, i] = await Promise.all([
      fetch('/api/prompts').then((r) => r.json()), fetch('/api/configs').then((r) => r.json()), fetch('/api/integrations').then((r) => r.json()),
    ]);
    setPresets(p.presets); setTemplates(p.templates); setConfigs(c); setIntegrations(i);
  }, []);
  useEffect(() => { load().catch((e) => setError(e.message)); }, [load]);

  async function send(url: string, method: string, body?: unknown) {
    const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    if (!res.ok) { setError((await res.json().catch(() => ({}))).error ?? 'Request failed.'); return false; }
    setError(null); await load(); return true;
  }

  async function savePreset(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const role = (k: string) => String(f.get(k) ?? '') || undefined;
    const preset = {
      name: String(f.get('p-name')), instructions: String(f.get('p-instructions') ?? ''), isDefault: f.get('p-default') === 'on',
      roles: { agent: role('p-agent'), observer: role('p-observer'), embedder: role('p-embedder') },
      integrations: f.getAll('p-integrations').map(String),
      toolOverrides: Object.fromEntries(String(f.get('p-off') ?? '').split(/[\s,]+/).filter(Boolean).map((t) => [t, { enabled: false }])),
      budgets: { steps: num(f.get('p-steps')), minutes: num(f.get('p-minutes')), tokens: num(f.get('p-tokens')) },
    };
    const ok = editing === 'new' ? await send('/api/prompts', 'POST', { preset }) : await send(`/api/prompts/${(editing as Preset).id}`, 'PATCH', { preset });
    if (ok) setEditing(null);
  }

  const p = editing && editing !== 'new' ? editing : undefined;

  return (
    <div className="mx-auto grid max-w-4xl gap-8 px-4 py-8">
      <header className="flex flex-wrap items-baseline gap-4">
        <h1 className="font-display text-2xl font-semibold">Prompts</h1>
        <Link href="/" className="ml-auto text-sm text-accent underline-offset-2 hover:underline">Back to desktops</Link>
        <p className="w-full max-w-2xl text-muted">The agent&apos;s prompt is built in this order: the built-in instructions, then the session&apos;s preset, then the session&apos;s own instructions, then your task. Templates are tasks you reuse with blanks to fill in.</p>
      </header>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}

      <section className="grid gap-3">
        <div className="flex items-center gap-2">
          <h2 className="font-display text-base font-semibold">Presets</h2>
          <button type="button" onClick={() => setEditing('new')} className="ml-auto rounded-md bg-ink px-3 py-1.5 text-sm text-bg">New preset</button>
        </div>
        <ul className="grid gap-2">
          {presets.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-surface p-3">
              <span className="font-medium">{x.name}</span>
              {x.isDefault && <span className="rounded bg-accent-soft px-1.5 py-0.5 font-mono text-[11px] text-accent">default</span>}
              <span className="truncate text-sm text-muted">{x.instructions?.split('\n')[0]}</span>
              {x.budgets && Object.values(x.budgets).some(Boolean) && (
                <span className="font-mono text-[11px] text-human">budget: {[x.budgets.steps && `${x.budgets.steps} steps`, x.budgets.minutes && `${x.budgets.minutes} min`, x.budgets.tokens && `${x.budgets.tokens} tokens`].filter(Boolean).join(', ')}</span>
              )}
              <button type="button" onClick={() => setEditing(x)} className="ml-auto rounded-md border border-line px-3 py-1 text-sm">Edit</button>
              <button type="button" onClick={() => send('/api/prompts', 'POST', { preset: { ...x, name: `${x.name} copy`, isDefault: false } })} className="rounded-md border border-line px-3 py-1 text-sm">Duplicate</button>
              <button type="button" onClick={() => send(`/api/prompts/${x.id}`, 'DELETE')} className="rounded-md px-3 py-1 text-sm text-danger">Delete</button>
            </li>
          ))}
          {!presets.length && <li className="text-sm text-muted">No presets yet. Sessions use the built-in instructions and the highest-priority model.</li>}
        </ul>
      </section>

      {editing && (
        <form key={p?.id ?? 'new'} onSubmit={savePreset} className="grid gap-3 rounded-md border border-accent bg-surface p-4" aria-label="Preset">
          <h2 className="font-display text-base font-semibold">{p ? `Edit ${p.name}` : 'New preset'}</h2>
          <label className="grid gap-1 text-sm"><span className="text-muted">Name</span>
            <input id="p-name" name="p-name" required defaultValue={p?.name} placeholder="Careful browser" className="rounded-md border border-line bg-bg px-3 py-2" /></label>
          <label className="grid gap-1 text-sm"><span className="text-muted">Instructions (added after the built-in ones)</span>
            <textarea id="p-instructions" name="p-instructions" rows={6} defaultValue={p?.instructions} placeholder="Pace actions like a person. Never send more than 20 messages per hour." className="rounded-md border border-line bg-bg px-3 py-2 font-mono text-sm" /></label>
          <div className="grid gap-3 sm:grid-cols-3">
            {(['agent', 'observer', 'embedder'] as const).map((r) => (
              <label key={r} className="grid gap-1 text-sm"><span className="text-muted">{r === 'agent' ? 'Agent model' : r === 'observer' ? 'Memory model' : 'Search embeddings'}</span>
                <select id={`p-${r}`} name={`p-${r}`} defaultValue={p?.roles?.[r] ?? ''} className="rounded-md border border-line bg-bg px-2 py-2">
                  <option value="">Automatic</option>
                  {configs.filter((c) => r !== 'agent' || c.vision).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select></label>
            ))}
          </div>
          {integrations.length > 0 && (
            <fieldset className="flex flex-wrap gap-3 text-sm"><legend className="mb-1 text-muted">Integrations (none ticked = all enabled ones)</legend>
              {integrations.map((i) => <label key={i.id} className="flex items-center gap-1"><input type="checkbox" name="p-integrations" value={i.id} defaultChecked={p?.integrations?.includes(i.id)} /> {i.name}</label>)}
            </fieldset>
          )}
          <label className="grid gap-1 text-sm"><span className="text-muted">Tools to turn off (names, separated by spaces)</span>
            <input id="p-off" name="p-off" defaultValue={Object.entries(p?.toolOverrides ?? {}).filter(([, o]) => o.enabled === false).map(([n]) => n).join(' ')} placeholder="mastra_workspace_computer_drag web_search" className="rounded-md border border-line bg-bg px-3 py-2 font-mono text-sm" /></label>
          <fieldset className="grid gap-2 text-sm sm:grid-cols-3"><legend className="mb-1 text-muted">Budget (optional; runs have no limit when empty)</legend>
            <label className="grid gap-1">Max steps<input id="p-steps" name="p-steps" type="number" min={1} defaultValue={p?.budgets?.steps} className="rounded-md border border-line bg-bg px-2 py-1" /></label>
            <label className="grid gap-1">Max minutes<input id="p-minutes" name="p-minutes" type="number" min={1} defaultValue={p?.budgets?.minutes} className="rounded-md border border-line bg-bg px-2 py-1" /></label>
            <label className="grid gap-1">Max tokens<input id="p-tokens" name="p-tokens" type="number" min={1} defaultValue={p?.budgets?.tokens} className="rounded-md border border-line bg-bg px-2 py-1" /></label>
          </fieldset>
          <label className="flex items-center gap-2 text-sm"><input id="p-default" name="p-default" type="checkbox" defaultChecked={p?.isDefault} /> Use for new sessions by default</label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditing(null)} className="rounded-md border border-line px-3 py-2 text-sm">Cancel</button>
            <button type="submit" className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-bg">Save preset</button>
          </div>
        </form>
      )}

      <section className="grid gap-3">
        <h2 className="font-display text-base font-semibold">Templates</h2>
        <ul className="grid gap-2">
          {templates.map((t) => (
            <li key={t.id} className="flex items-start gap-2 rounded-md border border-line bg-surface p-3">
              <div className="grid min-w-0 gap-1"><span className="font-medium">{t.name}</span><span className="font-mono text-xs text-muted">{t.body}</span></div>
              <button type="button" onClick={() => send(`/api/prompts/${t.id}`, 'DELETE')} className="ml-auto text-sm text-danger">Delete</button>
            </li>
          ))}
        </ul>
        <form className="grid gap-2" onSubmit={async (e) => {
          e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
          if (await send('/api/prompts', 'POST', { template: { name: String(f.get('t-name')), body: String(f.get('t-body')) } })) form.reset();
        }}>
          <input id="t-name" name="t-name" required placeholder="Find leads" aria-label="Template name" className="rounded-md border border-line bg-bg px-3 py-2" />
          <textarea id="t-body" name="t-body" required rows={2} placeholder="Find {{count}} {{role}} in {{city}} and add them to leads.csv" aria-label="Template text" className="rounded-md border border-line bg-bg px-3 py-2 font-mono text-sm" />
          <div><button className="rounded-md bg-ink px-3 py-1.5 text-sm text-bg">Save template</button></div>
        </form>
      </section>
    </div>
  );
}
