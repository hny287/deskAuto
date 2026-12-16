'use client';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Plus, Trash2, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { PageHeader, isAdmin, useMe } from '@/components/desk/top-bar';
import { api } from '@/lib/client';
import { cn } from '@/lib/utils';
import type { SkillRow } from '@/lib/skills';

type Draft = { id?: string; name: string; description: string; body: string; files: [string, string][] };
const blank = (): Draft => ({ name: '', description: '', body: '', files: [] });
const toDraft = (s: SkillRow): Draft => ({ id: s.id, name: s.name, description: s.description, body: s.body, files: Object.entries(s.files) });

function SkillEditor({ skill, readOnly, onSaved }: { skill?: SkillRow; readOnly: boolean; onSaved: (s: SkillRow) => void }) {
  const [d, setD] = useState<Draft>(skill ? toDraft(skill) : blank());
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const setFile = (i: number, k: 0 | 1, v: string) => set({ files: d.files.map((f, j) => (j === i ? (k === 0 ? [v, f[1]] : [f[0], v]) : f)) });

  async function save() {
    setBusy(true);
    const json = { name: d.name.trim(), description: d.description, body: d.body, files: Object.fromEntries(d.files.filter(([n]) => n.trim())) };
    try {
      const saved = await api<SkillRow>(d.id ? `/api/skills/${d.id}` : '/api/skills', { method: d.id ? 'PATCH' : 'POST', json });
      toast.success('Skill saved'); onSaved(saved);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <form className="flex min-w-0 flex-col gap-5" onSubmit={(e) => { e.preventDefault(); if (!readOnly) void save(); }}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-mono text-xl text-muted-foreground">/</span>
        <Input value={d.name} onChange={(e) => set({ name: e.target.value.toLowerCase() })} placeholder="linkedin-job-search" aria-label="Skill name" required readOnly={readOnly}
          className="h-11 max-w-sm font-mono text-lg font-bold" pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={64} />
        {skill?.builtin && <Badge variant="secondary">Built in</Badge>}
        {!!skill?.sites?.length && <Badge variant="outline">Recipe: used on every Chrome task on {skill.sites.join(', ')}</Badge>}
        {!readOnly && <Button type="submit" className="ml-auto" disabled={busy || !d.name.trim()}>Save skill</Button>}
      </div>
      <Field>
        <FieldLabel htmlFor="description">When to use it</FieldLabel>
        <Textarea id="description" rows={2} maxLength={1024} value={d.description} onChange={(e) => set({ description: e.target.value })} readOnly={readOnly}
          placeholder="Use when finding jobs on LinkedIn: filters, saved searches, reading postings." />
        <FieldDescription>The agent always sees this line and loads the skill when it fits. Attach it to a task by starting with /{d.name || 'name'}.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="body">Instructions</FieldLabel>
        <Textarea id="body" rows={14} value={d.body} onChange={(e) => set({ body: e.target.value })} readOnly={readOnly} className="font-mono text-sm"
          placeholder={'# LinkedIn job search\n\n1. Open Jobs and search for the role.\n2. Filter by Remote and Experience level.\n3. Open each posting; note company, location, pay and link.'} />
        <FieldDescription>Markdown. Loaded in full when the agent uses the skill.</FieldDescription>
      </Field>
      <div className="grid gap-3">
        <p className="text-sm font-semibold">Reference notes</p>
        {d.files.map(([name, text], i) => (
          <div key={i} className="grid gap-2 rounded-xl border bg-card p-3">
            <div className="flex items-center gap-2">
              <Input value={name} onChange={(e) => setFile(i, 0, e.target.value)} placeholder="checklist.md" aria-label="Note name" readOnly={readOnly} className="max-w-xs font-mono" />
              {!readOnly && <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${name || 'note'}`} className="ml-auto" onClick={() => set({ files: d.files.filter((_, j) => j !== i) })}><X /></Button>}
            </div>
            <Textarea rows={5} value={text} onChange={(e) => setFile(i, 1, e.target.value)} aria-label={`${name || 'Note'} text`} readOnly={readOnly} className="font-mono text-sm" />
          </div>
        ))}
        {!readOnly && <Button type="button" variant="outline" className="justify-self-start border-dashed" onClick={() => set({ files: [...d.files, ['', '']] })}><Plus />Add a note</Button>}
        <p className="text-xs text-muted-foreground">Extra Markdown the agent reads only when it needs it (skill_read), like a checklist or field list.</p>
      </div>
      <p className="text-xs text-muted-foreground">A skill’s text becomes the agent’s instructions. Add only skills you trust.</p>
    </form>
  );
}

export default function SkillsPage() {
  const me = useMe();
  const [skills, setSkills] = useState<SkillRow[]>([]);
  const [selected, setSelected] = useState<string | 'new' | null>(null);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    const all = await api<SkillRow[]>('/api/skills');
    setSkills(all);
    setSelected((s) => s ?? all.find((x) => !x.builtin)?.id ?? all[0]?.id ?? 'new');
  }, []);
  useEffect(() => { load().catch((e) => toast.error(e.message)); }, [load]);

  const current = selected === 'new' ? undefined : skills.find((s) => s.id === selected);
  const canEdit = (s?: SkillRow) => !s || (!s.builtin && (s.createdBy === me?.id || isAdmin(me)));
  const shown = skills.filter((s) => !query || `${s.name} ${s.description}`.toLowerCase().includes(query.toLowerCase()));
  const remove = async (s: SkillRow) => {
    if (!confirm(`Delete the skill /${s.name}? Sessions using it drop it at their next run.`)) return;
    await api(`/api/skills/${s.id}`, { method: 'DELETE' }).catch((e) => toast.error(e.message));
    setSelected(null); await load();
  };

  return (
    <main className="flex flex-col gap-5 px-4 py-6 md:px-7">
      <PageHeader title="Skills" description="Know-how the agent loads when it needs it. Shared with the team. Attach one to a task by starting with /name." />
      <div className="flex flex-wrap gap-6">
        <nav aria-label="Skills" className="flex w-full flex-col gap-1.5 self-start rounded-2xl border bg-card p-2 md:w-72">
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search skills" aria-label="Search skills" className="mb-1" />
          {shown.map((s) => (
            <div key={s.id} className={cn('group flex items-center gap-1 rounded-xl border border-transparent pr-1', selected === s.id && 'border-border bg-muted')}>
              <button type="button" onClick={() => setSelected(s.id)} className="grid min-w-0 flex-1 gap-0.5 px-3 py-2.5 text-left">
                <span className="flex items-center gap-2 font-mono text-sm font-semibold">/{s.name}{s.builtin && <Badge variant="secondary">built in</Badge>}{!!s.sites?.length && <Badge variant="outline" title="Recorded in Chrome: used on every task on these sites">recipe · {s.sites.join(', ')}</Badge>}</span>
                <span className="truncate text-xs text-muted-foreground">{s.description}</span>
              </button>
              {canEdit(s) && <Button variant="ghost" size="icon-sm" aria-label={`Delete ${s.name}`} className="text-destructive opacity-0 group-hover:opacity-100" onClick={() => void remove(s)}><Trash2 /></Button>}
            </div>
          ))}
          <Button variant="outline" className="mt-1 border-dashed" onClick={() => setSelected('new')}><Plus />New skill</Button>
        </nav>
        <div className="min-w-0 flex-[999_1_640px]">
          <SkillEditor key={selected ?? 'none'} skill={current} readOnly={!canEdit(current)} onSaved={(s) => { void load(); setSelected(s.id); }} />
        </div>
      </div>
    </main>
  );
}
