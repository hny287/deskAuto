'use client';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Copy, Plus, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { AUTONOMY, type Autonomy } from '@/components/desk/new-task';
import { PageHeader } from '@/components/desk/top-bar';
import { api } from '@/lib/client';
import { BASE_PROMPT } from '@/lib/prompt-base';
import type { Preset, Role, Template } from '@/lib/types';
import { cn } from '@/lib/utils';

type Config = { id: string; name: string; vision: boolean; enabled: boolean };
type Integration = { id: string; name: string; enabled: boolean };
type Draft = Omit<Preset, 'id'> & { id?: string; autonomy?: Autonomy };
const AUTO = '__auto';
const ROLES: [Role, string, string][] = [
  ['agent', 'Agent model', 'Drives the desktop; must see images'],
  ['observer', 'Memory model', 'Compacts long sessions'],
  ['embedder', 'Embeddings', 'Searches past sessions'],
];
const blank = (): Draft => ({ name: '', instructions: '', isDefault: false, roles: {}, integrations: [], toolOverrides: {}, budgets: {}, autonomy: 'blocked' });

function PresetEditor({ draft, configs, integrations, onSaved }: { draft: Draft; configs: Config[]; integrations: Integration[]; onSaved: (p: Preset) => void }) {
  const [d, setD] = useState<Draft>(draft);
  const [off, setOff] = useState(Object.entries(draft.toolOverrides ?? {}).filter(([, o]) => o.enabled === false).map(([n]) => n).join(' '));
  const [busy, setBusy] = useState(false);
  useEffect(() => { setD(draft); setOff(Object.entries(draft.toolOverrides ?? {}).filter(([, o]) => o.enabled === false).map(([n]) => n).join(' ')); }, [draft]);
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const num = (v: string) => (Number(v) > 0 ? Number(v) : undefined);

  async function save() {
    setBusy(true);
    const preset = { ...d, toolOverrides: Object.fromEntries(off.split(/[\s,]+/).filter(Boolean).map((t) => [t, { enabled: false }])) };
    try {
      const saved = await api<Preset>(d.id ? `/api/prompts/${d.id}` : '/api/prompts', { method: d.id ? 'PATCH' : 'POST', json: { preset } });
      toast.success('Preset saved'); onSaved(saved);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  const preview = [BASE_PROMPT.split('\n').slice(0, 3).join('\n') + '\n…',
    d.instructions?.trim() && `## Preset: ${d.name || 'preset'}\n${d.instructions.trim()}`,
    '## Instructions for this session\n(set per session)', '## Your notebook\n(the agent keeps it up to date)'].filter(Boolean).join('\n\n');

  return (
    <div className="flex flex-wrap gap-6">
      <form className="flex min-w-0 flex-[999_1_520px] flex-col gap-5" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="flex flex-wrap items-center gap-3">
          <Input value={d.name} onChange={(e) => set({ name: e.target.value })} placeholder="Preset name" aria-label="Preset name" required
            className="h-11 max-w-sm font-display text-xl font-bold" />
          <label className="flex items-center gap-2 text-sm"><Switch checked={!!d.isDefault} onCheckedChange={(v) => set({ isDefault: v })} />Default for new tasks</label>
          <Button type="submit" className="ml-auto" disabled={busy || !d.name?.trim()}>Save preset</Button>
        </div>
        <Field>
          <FieldLabel htmlFor="instructions">Instructions</FieldLabel>
          <Textarea id="instructions" rows={8} value={d.instructions} onChange={(e) => set({ instructions: e.target.value })}
            placeholder="You research B2B leads. Prefer LinkedIn and company sites. Save every lead to ~/leads.csv as soon as you find it." />
          <FieldDescription>Added after the built-in instructions, before the session&apos;s own.</FieldDescription>
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          {ROLES.map(([role, label, hint]) => (
            <Field key={role}>
              <FieldLabel>{label}</FieldLabel>
              <Select value={d.roles?.[role] ?? AUTO} onValueChange={(v) => set({ roles: { ...d.roles, [role]: v === AUTO ? undefined : v } })}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={AUTO}>Automatic</SelectItem>
                  {configs.filter((c) => role !== 'agent' || c.vision).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <FieldDescription>{hint}</FieldDescription>
            </Field>
          ))}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <FieldSet className="rounded-xl border p-4">
            <FieldLegend variant="label">Default autonomy</FieldLegend>
            <RadioGroup value={d.autonomy ?? 'blocked'} onValueChange={(v) => set({ autonomy: v as Autonomy })}>
              {AUTONOMY.map((a) => <label key={a.value} className="flex items-center gap-2 text-sm"><RadioGroupItem value={a.value} />{a.label}</label>)}
            </RadioGroup>
          </FieldSet>
          <FieldSet className="rounded-xl border p-4">
            <FieldLegend variant="label">Limits (empty = none)</FieldLegend>
            {(['steps', 'minutes', 'tokens'] as const).map((k) => (
              <label key={k} className="flex items-center gap-3 text-sm"><span className="w-16 capitalize text-muted-foreground">{k}</span>
                <Input inputMode="numeric" placeholder="no limit" value={d.budgets?.[k] ?? ''} onChange={(e) => set({ budgets: { ...d.budgets, [k]: num(e.target.value) } })} className="font-mono" /></label>
            ))}
          </FieldSet>
        </div>
        {integrations.length > 0 && (
          <FieldSet className="rounded-xl border p-4">
            <FieldLegend variant="label">Integrations</FieldLegend>
            <FieldDescription>None ticked means every enabled integration.</FieldDescription>
            <div className="flex flex-wrap gap-2">
              {integrations.map((i) => {
                const on = d.integrations?.includes(i.id);
                return (
                  <label key={i.id} className={cn('flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm', on && 'border-primary/50 bg-primary/10')}>
                    <Checkbox checked={on} onCheckedChange={(c) => set({ integrations: c ? [...(d.integrations ?? []), i.id] : (d.integrations ?? []).filter((x) => x !== i.id) })} />{i.name}
                  </label>
                );
              })}
            </div>
          </FieldSet>
        )}
        <Field>
          <FieldLabel htmlFor="off">Tools to turn off</FieldLabel>
          <Input id="off" value={off} onChange={(e) => setOff(e.target.value)} placeholder="mastra_workspace_computer_drag web_search" className="font-mono" />
          <FieldDescription>Tool names, separated by spaces.</FieldDescription>
        </Field>
      </form>
      <aside aria-label="What the agent gets" className="flex min-w-0 flex-[1_1_300px] flex-col gap-2 self-start rounded-2xl border bg-card p-4 lg:max-w-[380px]">
        <h2 className="text-base font-bold">What the agent gets</h2>
        <p className="text-xs text-muted-foreground">Built-in → preset → session instructions → notebook</p>
        <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-muted-foreground">{preview}</pre>
      </aside>
    </div>
  );
}

export default function PromptsPage() {
  const [presets, setPresets] = useState<(Preset & { autonomy?: Autonomy })[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [configs, setConfigs] = useState<Config[]>([]);
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [selected, setSelected] = useState<string | 'new' | null>(null);

  const load = useCallback(async () => {
    const [p, c, i] = await Promise.all([
      api<{ presets: Preset[]; templates: Template[] }>('/api/prompts'), api<Config[]>('/api/configs'), api<Integration[]>('/api/integrations'),
    ]);
    setPresets(p.presets); setTemplates(p.templates); setConfigs(c); setIntegrations(i);
    setSelected((s) => s ?? p.presets[0]?.id ?? 'new');
  }, []);
  useEffect(() => { load().catch((e) => toast.error(e.message)); }, [load]);

  const draft: Draft = selected === 'new' || !selected ? blank() : presets.find((p) => p.id === selected) ?? blank();
  const remove = async (url: string) => { await api(url, { method: 'DELETE' }).catch((e) => toast.error(e.message)); await load(); };

  return (
    <main className="flex flex-col gap-5 px-4 py-6 md:px-7">
      <PageHeader title="Prompts" description="Presets are shared with the team. Templates are tasks you reuse with blanks to fill in." />
      <Tabs defaultValue="presets">
        <TabsList><TabsTrigger value="presets">Presets</TabsTrigger><TabsTrigger value="templates">Templates</TabsTrigger></TabsList>
        <TabsContent value="presets" className="mt-4 flex flex-wrap gap-6">
          <nav aria-label="Presets" className="flex w-full flex-col gap-1.5 self-start rounded-2xl border bg-card p-2 md:w-64">
            {presets.map((p) => (
              <div key={p.id} className={cn('group flex items-center gap-1 rounded-xl border border-transparent pr-1', selected === p.id && 'border-border bg-muted')}>
                <button type="button" onClick={() => setSelected(p.id)} className="grid min-w-0 flex-1 gap-0.5 px-3 py-2.5 text-left">
                  <span className="flex items-center gap-2 font-semibold">{p.name}{p.isDefault && <Badge variant="secondary">default</Badge>}</span>
                  <span className="truncate text-xs text-muted-foreground">{p.instructions?.split('\n')[0] || 'No instructions'}</span>
                </button>
                <Button variant="ghost" size="icon-sm" aria-label={`Duplicate ${p.name}`} className="opacity-0 group-hover:opacity-100"
                  onClick={async () => { await api('/api/prompts', { method: 'POST', json: { preset: { ...p, id: undefined, name: `${p.name} copy`, isDefault: false } } }).catch((e) => toast.error(e.message)); await load(); }}><Copy /></Button>
                <Button variant="ghost" size="icon-sm" aria-label={`Delete ${p.name}`} className="text-destructive opacity-0 group-hover:opacity-100"
                  onClick={() => { setSelected(null); void remove(`/api/prompts/${p.id}`); }}><Trash2 /></Button>
              </div>
            ))}
            <Button variant="outline" className="mt-1 border-dashed" onClick={() => setSelected('new')}><Plus />New preset</Button>
          </nav>
          <div className="min-w-0 flex-[999_1_640px]">
            <PresetEditor key={selected ?? 'none'} draft={draft} configs={configs} integrations={integrations}
              onSaved={(p) => { void load(); setSelected(p.id); }} />
          </div>
        </TabsContent>
        <TabsContent value="templates" className="mt-4 grid max-w-4xl gap-4">
          {templates.map((t) => (
            <div key={t.id} className="flex items-start gap-3 rounded-xl border bg-card p-4">
              <div className="grid min-w-0 gap-1"><span className="font-semibold">{t.name}</span><span className="font-mono text-xs text-muted-foreground">{t.body}</span></div>
              <Button variant="ghost" size="sm" className="ml-auto text-destructive" onClick={() => remove(`/api/prompts/${t.id}`)}>Delete</Button>
            </div>
          ))}
          <form className="grid gap-3 rounded-xl border border-dashed bg-card p-4" onSubmit={async (e) => {
            e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
            try { await api('/api/prompts', { method: 'POST', json: { template: { name: String(f.get('t-name')), body: String(f.get('t-body')) } } }); form.reset(); await load(); }
            catch (err) { toast.error((err as Error).message); }
          }}>
            <p className="font-semibold">New template</p>
            <Input name="t-name" required placeholder="Find leads" aria-label="Template name" />
            <Textarea name="t-body" required rows={2} placeholder="Find {{count}} {{role}} in {{city}} and add them to leads.csv" aria-label="Template text" className="font-mono" />
            <Button className="justify-self-start">Save template</Button>
          </form>
        </TabsContent>
      </Tabs>
    </main>
  );
}
