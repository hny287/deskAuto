/**
 * Recording a recipe in the side panel: the person does a task in the shared tab while the extension notes each step
 * (recorder.js), then DeskAuto turns the steps into a recipe draft (POST /api/skills/recording) that they read, edit and
 * save as a skill for that site (POST /api/skills). From then on it is attached to every Chrome task there.
 */
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Check, Circle, Square, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/client';

export type Step =
  | { kind: 'open'; url: string; title?: string }
  | { kind: 'click'; target: string }
  | { kind: 'type'; target: string; value: string }
  | { kind: 'select'; target: string; value: string }
  | { kind: 'key'; key: string; target?: string };
export type Recording = { url: string; steps: Step[] };
type Draft = { name: string; description: string; body: string; sites: string[] };
type Bg = (m: object) => Promise<Record<string, unknown>>;

const host = (u: string) => { try { return new URL(u).host.replace(/^www\./, ''); } catch { return u; } };
const line = (s: Step) => {
  switch (s.kind) {
    case 'open': return `Opened ${host(s.url)}${new URL(s.url, 'https://x').pathname.length > 1 ? new URL(s.url, 'https://x').pathname.slice(0, 40) : ''}`;
    case 'click': return `Clicked ${s.target}`;
    case 'type': return `Typed “${s.value}” in ${s.target}`;
    case 'select': return `Chose “${s.value}” in ${s.target}`;
    case 'key': return `Pressed ${s.key}`;
  }
};

/** While recording: the steps so far, a note on what is being taught, and Stop. */
export function RecordingView({ recording, notes, onNotes, onStop }: { recording: Recording; notes: string; onNotes: (v: string) => void; onStop: () => void }) {
  const end = useRef<HTMLLIElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [recording.steps.length]);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b bg-destructive/10 px-3 py-2 text-xs">
        <Circle className="size-2.5 animate-pulse fill-destructive text-destructive" />
        <span className="min-w-0 flex-1 truncate">Recording on <span className="font-medium">{host(recording.url)}</span>: do the task in the tab</span>
        <Button size="xs" variant="destructive" onClick={onStop}><Square className="size-3" />Stop</Button>
      </div>
      <ol className="grid min-h-0 flex-1 content-start gap-1.5 overflow-y-auto p-3 text-sm">
        {recording.steps.length ? recording.steps.map((s, i) => (
          <li key={i} ref={i === recording.steps.length - 1 ? end : undefined} className="flex gap-2"><span className="w-5 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{i + 1}</span><span className="min-w-0 break-words">{line(s)}</span></li>
        )) : <li className="text-muted-foreground">Click, type and move through the site as you normally would. Each step shows here. Passwords are never recorded.</li>}
      </ol>
      <div className="grid gap-1.5 border-t p-3">
        <label className="text-xs font-medium" htmlFor="rec-notes">What are you teaching? (optional)</label>
        <Textarea id="rec-notes" rows={2} value={notes} onChange={(e) => onNotes(e.target.value)} placeholder="e.g. how to apply with Easy Apply, skipping jobs that need a cover letter" className="min-h-0 resize-none text-sm" />
      </div>
    </div>
  );
}

/** After Stop: the draft recipe, to read, edit and save (or discard). */
export function DraftView({ recorded, notes, modelConfigId, onDone }: { recorded: Recording; notes: string; modelConfigId?: string; onDone: () => void }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    api<Draft>('/api/skills/recording', { method: 'POST', json: { url: recorded.url, notes, steps: recorded.steps, modelConfigId } })
      .then(setDraft, (e) => setError((e as Error).message));
  }, [recorded, notes, modelConfigId]);
  async function save() {
    if (!draft) return;
    setSaving(true);
    try {
      await api('/api/skills', { method: 'POST', json: draft });
      toast.success(`Saved. DeskAuto now uses it on ${draft.sites.join(', ')}.`);
      onDone();
    } catch (e) { setError((e as Error).message); } finally { setSaving(false); }
  }
  const field = 'w-full rounded-lg border bg-card px-2.5 py-1.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40';
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b px-3 py-2 text-xs">
        <span className="min-w-0 flex-1 truncate">Recipe for <span className="font-medium">{host(recorded.url)}</span> · {recorded.steps.length} steps recorded</span>
        <Button size="xs" variant="ghost" onClick={onDone}><X className="size-3" />Discard</Button>
      </div>
      {!draft && !error && <div className="grid flex-1 place-items-center gap-2 text-sm text-muted-foreground"><div className="grid justify-items-center gap-2"><Spinner />Writing the recipe from your steps…</div></div>}
      {error && <p role="alert" className="p-3 text-sm text-destructive">{error}</p>}
      {draft && (
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-3 overflow-y-auto p-3">
          <p className="text-xs text-muted-foreground">Read it, change anything, then save. It is used on every task on {draft.sites.join(', ')} from now on, and you can edit it on the Skills page.</p>
          <label className="grid gap-1 text-xs font-medium">Name<input className={field} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
          <label className="grid gap-1 text-xs font-medium">When to use it<input className={field} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
          <label className="grid gap-1 text-xs font-medium">The recipe<Textarea rows={14} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} className="font-mono text-xs" /></label>
          <Button onClick={() => void save()} disabled={saving || !draft.name.trim() || !draft.body.trim()}>{saving ? <Spinner /> : <Check />}Save recipe</Button>
        </div>
      )}
    </div>
  );
}

/** The panel's recording state: start, stop, and the draft after it. */
export function useRecipeRecorder(bg: Bg) {
  const [notes, setNotes] = useState('');
  const [recorded, setRecorded] = useState<Recording | null>(null);
  const start = () => bg({ type: 'record-start' }).then(() => { setNotes(''); setRecorded(null); }, (e) => toast.error((e as Error).message));
  const stop = () => bg({ type: 'record-stop' }).then((r) => {
    const rec = r.recorded as Recording;
    if (!rec?.steps?.length) { toast.message('Nothing was recorded.'); return; }
    setRecorded(rec);
  }, (e) => toast.error((e as Error).message));
  return { notes, setNotes, recorded, start, stop, done: () => setRecorded(null) };
}
