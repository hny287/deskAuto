'use client';
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/client';
import { cn } from '@/lib/utils';
import type { SessionKindForSkills, SkillRow } from '@/lib/skills';

let cache: Promise<SkillRow[]> | null = null;
/** Every skill (built-in and team), fetched once per page load. */
export function useSkillList(): SkillRow[] {
  const [list, setList] = useState<SkillRow[]>([]);
  useEffect(() => {
    cache ??= api<SkillRow[]>('/api/skills').catch(() => { cache = null; return []; });
    void cache.then(setList);
  }, []);
  return list;
}

/** The session kind a default skill stands for. */
export const kindOfDefault = (name?: string): SessionKindForSkills | undefined =>
  ({ 'computer-use': 'desktop', 'computer-use-e2b': 'e2b', 'browser-use': 'browser', 'chrome-use': 'chrome' } as const)[name ?? ''] as SessionKindForSkills | undefined;

export const fits = (s: SkillRow, kind?: SessionKindForSkills) => !kind || !s.kinds || s.kinds.includes(kind);

/** While the text is only /names so far, the skills matching the one being typed; picking one completes it. */
export function SlashSuggest({ text, onPick, kind, className }: { text: string; onPick: (text: string) => void; kind?: SessionKindForSkills; className?: string }) {
  const skills = useSkillList();
  const m = /^(\s*(?:\/[a-z0-9-]+\s+)*)\/([a-z0-9-]*)$/.exec(text);
  if (!m) return null;
  const shown = skills.filter((s) => fits(s, kind) && s.name.startsWith(m[2])).slice(0, 8);
  if (!shown.length) return null;
  return (
    <div role="listbox" aria-label="Skills" className={cn('grid max-h-64 overflow-y-auto rounded-xl border bg-popover p-1 shadow-lg', className)}>
      {shown.map((s) => (
        <button key={s.id} type="button" role="option" aria-selected={false} onClick={() => onPick(`${m[1]}/${s.name} `)}
          className="grid gap-0.5 rounded-lg px-3 py-2 text-left hover:bg-muted">
          <span className="font-mono text-sm font-semibold">/{s.name}</span>
          <span className="line-clamp-1 text-xs text-muted-foreground">{s.description}</span>
        </button>
      ))}
    </div>
  );
}

/** Pick skills for a new task (toggle buttons). */
export function SkillPicker({ value, onChange, kind }: { value: string[]; onChange: (names: string[]) => void; kind?: SessionKindForSkills }) {
  const skills = useSkillList().filter((s) => fits(s, kind) && !(s.builtin && s.kinds?.length === 1)); // the session type's own skill is always on
  return (
    <div className="flex flex-wrap gap-1.5" aria-label="Skills">
      {skills.map((s) => {
        const on = value.includes(s.name);
        return (
          <Button key={s.id} type="button" size="xs" variant={on ? 'default' : 'outline'} title={s.description} aria-pressed={on}
            onClick={() => onChange(on ? value.filter((n) => n !== s.name) : [...value, s.name])} className="font-mono">/{s.name}</Button>
        );
      })}
    </div>
  );
}

/** A session's attached skills: the default one (always on) and the rest, each removable. */
export function SkillChips({ sessionId, skills, defaultSkill, onChange }: { sessionId: string; skills: string[]; defaultSkill?: string; onChange: (skills: string[]) => void }) {
  if (!defaultSkill && !skills.length) return null;
  const remove = async (name: string) => {
    const next = skills.filter((n) => n !== name);
    try {
      const v = await api<{ skills: string[] }>(`/api/sessions/${sessionId}`, { method: 'PATCH', json: { skills: next } });
      onChange(v.skills);
    } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Skills attached to this session">
      {defaultSkill && <span className="rounded-full border px-2.5 py-0.5 font-mono text-xs text-muted-foreground" title="Always on for this kind of session">/{defaultSkill}</span>}
      {skills.map((n) => (
        <span key={n} className="flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 py-0.5 pl-2.5 pr-1 font-mono text-xs">
          /{n}
          <button type="button" aria-label={`Remove skill ${n}`} className="rounded-full p-0.5 hover:bg-muted" onClick={() => void remove(n)}><X className="size-3" /></button>
        </span>
      ))}
    </div>
  );
}
