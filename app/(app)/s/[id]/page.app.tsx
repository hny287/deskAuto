'use client';
import { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowLeft, Hand, RotateCcw, Send, Square, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { SkillChips, SlashSuggest, kindOfDefault } from '@/components/desk/skill-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AUTONOMY } from '@/lib/autonomy';
import { Desktop, PageView } from '@/components/desk/desktop';
import { PendingCard } from '@/components/desk/ask';
import { SessionMetrics } from '@/components/desk/turns';
import { Markdown } from '@/components/desk/markdown';
import { StatusBadge } from '@/components/desk/status';
import { StepFeed } from '@/components/desk/steps';
import { ReplayButton } from '@/components/desk/replay';
import { useNewTask } from '@/components/desk/top-bar';
import { useEvents } from '@/components/desk/use-events';
import { ago, api, type PastSession, type SessionView } from '@/lib/client';
import { summarize } from '@/lib/steps';
import type { SessionEvent } from '@/lib/types';

type Loaded = { open?: SessionView; closed?: PastSession };

/** One tap instead of typing, when the agent is waiting for its next task. */
const QUICK = ['Continue', 'What have you done so far?', 'Try a different approach', 'Wrap up and report'];

const notebookOf = (events: SessionEvent[]) => [...events].reverse().find((e) => e.type === 'notebook');

function Notebook({ events }: { events: SessionEvent[] }) {
  const nb = notebookOf(events);
  return nb?.type === 'notebook'
    ? <Markdown text={nb.markdown} />
    : <p className="text-sm text-muted-foreground">The agent writes its goal, plan and progress here. It is never compacted.</p>;
}

function Instructions({ id, initial }: { id: string; initial: string }) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">Extra instructions for this session only. The agent uses them from its next step.</p>
      <Textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="Work through accounts A to M. Skip anyone already in the CRM." />
      <Button className="justify-self-end" disabled={busy || text === initial} onClick={async () => {
        setBusy(true);
        try { await api(`/api/sessions/${id}`, { method: 'PATCH', json: { instructions: text } }); toast.success('Instructions saved'); }
        catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
      }}>Save instructions</Button>
    </div>
  );
}

function PromptPreview({ id }: { id: string }) {
  const [p, setP] = useState<{ system: string; tools: string[]; preset: string | null; note?: string } | null>(null);
  useEffect(() => { api<typeof p>(`/api/sessions/${id}/prompt`).then(setP, (e) => toast.error(e.message)); }, [id]);
  if (!p) return <Skeleton className="h-60 rounded-xl" />;
  return (
    <div className="grid gap-2">
      <p className="text-xs text-muted-foreground">Preset: {p.preset ?? 'none'} · {p.tools.length} tools</p>
      {p.note && <p className="text-xs text-needs-you">{p.note}</p>}
      <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-xl bg-muted p-3 font-mono text-xs leading-relaxed">{p.system}</pre>
      {p.tools.length > 0 && <p className="font-mono text-xs text-muted-foreground">{p.tools.join(' · ')}</p>}
    </div>
  );
}

function OpenSession({ s }: { s: SessionView }) {
  const router = useRouter();
  const { events, status } = useEvents(s.id);
  const [control, setControl] = useState(false);
  const browser = s.kind === 'browser'; // a Cloudflare headless browser: watched as a page, no take-over
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [skills, setSkills] = useState<string[]>(s.skills ?? []);
  const live = status ?? s.status;
  const running = live === 'running' || live === 'waiting_for_user';
  const sum = summarize(events);
  const waiting = sum.pending[0];
  // While the agent waits on a question, the reply box answers it; otherwise it gives the next task.
  const answering = waiting?.kind === 'ask' && !waiting.secretName ? waiting : null;

  async function send(quick?: string) {
    const msg = (quick ?? text).trim();
    if (!msg) return;
    setBusy(true);
    try {
      if (answering) await api(`/api/approvals/${encodeURIComponent(answering.callId)}`, { method: 'POST', json: { answer: msg } });
      else {
        await api(`/api/sessions/${s.id}/messages`, { method: 'POST', json: { text: msg } });
        if (msg.startsWith('/')) { // /name attached skills: show them
          const v = await api<{ open?: SessionView }>(`/api/sessions/${s.id}`).catch(() => null);
          if (v?.open) setSkills(v.open.skills);
        }
      }
      if (!quick) setText('');
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }

  return (
    // Full screen: the live desktop on the left, the activity and the reply box on the right.
    <div className="desk-backdrop fixed inset-0 z-50 flex">
      <main className="flex min-w-0 flex-1 flex-col gap-2 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" asChild><Link href="/"><ArrowLeft />Mission</Link></Button>
          <h1 className="truncate text-xl font-bold">{s.title}</h1>
          <StatusBadge status={sum.pending.length ? 'waiting_for_user' : live} />
          <span className="hidden font-mono text-xs text-muted-foreground lg:inline">
            {sum.steps} steps{s.runStartedAt ? ` · ${ago(s.runStartedAt)}` : ''} · {(sum.tokens / 1000).toFixed(1)}k tokens · {s.profile ?? 'throwaway'}
          </span>
          <span className="ml-auto flex flex-wrap items-center gap-2">
            <ReplayButton sessionId={s.id} events={events} />
            <Select defaultValue={s.autonomy ?? 'blocked'} onValueChange={(v) => api(`/api/sessions/${s.id}`, { method: 'PATCH', json: { autonomy: v } }).then(() => toast.success('Applies from the next task'), (e) => toast.error(e.message))}>
              <SelectTrigger className="h-9 w-56" aria-label="When to involve you"><SelectValue /></SelectTrigger>
              <SelectContent>{AUTONOMY.map((a) => <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>)}</SelectContent>
            </Select>
            {running && <Button className="bg-destructive text-white hover:bg-destructive/85" onClick={() => api(`/api/sessions/${s.id}/stop`, { method: 'POST' }).then(() => toast('Stopped', { description: browser ? 'The cloud browser is closed; the session is kept under Sessions.' : 'The desktop stays open. Give it a new task, or close it.' }), (e) => toast.error(e.message))}><Square />Stop</Button>}
            {(!browser || s.liveUrl) && <Button variant="outline" onClick={() => setControl((c) => !c)}><Hand />{control ? 'Give control back' : 'Take over'}</Button>}
            <Button variant="outline" onClick={async () => {
              await api(`/api/sessions/${s.id}`, { method: 'DELETE' }).catch((e) => toast.error(e.message));
              toast(browser ? 'Browser closed' : 'Desktop closed', { description: 'The session is kept under Sessions.' });
              router.push('/');
            }}><X />Close</Button>
          </span>
        </div>
        <div className="grid min-h-0 flex-1 place-items-center" style={{ containerType: 'size' }}>
          {browser ? <PageView sessionId={s.id} title={s.title} viewport={s.viewport} liveUrl={s.liveUrl} control={control} fill /> : <Desktop url={s.streamUrl} title={s.title} control={control} fill />}
        </div>
      </main>
      <aside className="flex w-[min(440px,40vw)] min-w-[340px] flex-col border-l bg-card">
        <Tabs defaultValue="steps" className="flex min-h-0 flex-1 flex-col gap-0">
          <TabsList className="m-3 mb-2 w-[calc(100%-1.5rem)]">
            <TabsTrigger value="steps">Activity</TabsTrigger>
            <TabsTrigger value="metrics">Metrics</TabsTrigger>
            <TabsTrigger value="notebook">Notebook</TabsTrigger>
            <TabsTrigger value="instructions">Instructions</TabsTrigger>
            <TabsTrigger value="prompt">Prompt</TabsTrigger>
          </TabsList>
          <TabsContent value="steps" className="flex min-h-0 flex-1 flex-col">
            <StepFeed sessionId={s.id} events={events} running={live === 'running'} pendingBelow className="min-h-0 flex-1 px-3" />
          </TabsContent>
          <TabsContent value="metrics" className="min-h-0 flex-1 overflow-y-auto px-3"><SessionMetrics sessionId={s.id} title={s.title} refresh={sum.steps} /></TabsContent>
          <TabsContent value="notebook" className="min-h-0 flex-1 overflow-y-auto px-3"><Notebook events={events} /></TabsContent>
          <TabsContent value="instructions" className="min-h-0 flex-1 overflow-y-auto px-3"><Instructions id={s.id} initial={s.instructions} /></TabsContent>
          <TabsContent value="prompt" className="min-h-0 flex-1 overflow-y-auto px-3"><PromptPreview id={s.id} /></TabsContent>
        </Tabs>
        <div className="relative grid gap-2 border-t p-3">
          <SkillChips sessionId={s.id} skills={skills} defaultSkill={s.defaultSkill} onChange={setSkills} />
          {waiting && <PendingCard item={waiting} title="Needs you" compact />}
          {!running && (
            <div className="flex flex-wrap gap-1.5" aria-label="Quick replies">
              {QUICK.map((q) => <Button key={q} size="xs" variant="outline" disabled={busy} onClick={() => void send(q)}>{q}</Button>)}
            </div>
          )}
          {!answering && <SlashSuggest text={text} onPick={setText} kind={kindOfDefault(s.defaultSkill)} className="absolute inset-x-3 bottom-full mb-1" />}
          <form className="flex items-end gap-2 rounded-2xl border bg-background p-1.5" onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <label htmlFor="steer" className="sr-only">{answering ? 'Answer the agent' : 'Message the agent'}</label>
            <Textarea id="steer" rows={2} value={text} onChange={(e) => setText(e.target.value)} disabled={running && !answering}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }}
              placeholder={answering ? 'Or type your answer…' : running ? 'The agent is working. Stop it to change course.' : 'Give it the next task, or change course… (/ for skills)'}
              className="min-h-0 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0 dark:bg-transparent" />
            <Button type="submit" size="icon" aria-label="Send" disabled={busy || (running && !answering) || !text.trim()}>{busy ? <Spinner /> : <Send />}</Button>
          </form>
        </div>
      </aside>
    </div>
  );
}

function ClosedSession({ r, reload }: { r: PastSession; reload: () => void }) {
  const { events } = useEvents(r.sessionId);
  const newTask = useNewTask();
  const [busy, setBusy] = useState(false);
  const sum = summarize(events);
  return (
    <div className="mx-auto flex max-w-[1360px] flex-wrap gap-6 px-4 py-5 md:px-7">
      <main className="flex min-w-0 flex-[1_1_420px] flex-col gap-4">
        <Button variant="ghost" size="sm" className="w-fit" asChild><Link href="/sessions"><ArrowLeft />Sessions</Link></Button>
        <h1 className="text-[26px] font-bold">{r.title}</h1>
        <section className="grid gap-4 rounded-2xl border bg-card p-5">
          <div className="flex items-center gap-2"><StatusBadge status={r.status} closed /><span className="text-sm text-muted-foreground">Closed {r.closedAt ? new Date(r.closedAt).toLocaleString() : ''}</span></div>
          {r.goal && <p className="leading-relaxed"><span className="text-muted-foreground">Task:</span> {r.goal}</p>}
          <p className="text-xs text-muted-foreground">Profile: <span className="font-mono text-foreground">{r.profile ?? 'throwaway'}</span></p>
          <SessionMetrics sessionId={r.sessionId} title={r.title} refresh={events.length} />
          <div className="flex flex-wrap gap-2">
            <ReplayButton sessionId={r.sessionId} events={events} className="h-10 px-4" />
            <Button size="lg" disabled={busy} onClick={async () => {
              setBusy(true);
              try { await api(`/api/sessions/${r.sessionId}/reopen`, { method: 'POST' }); reload(); }
              catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
            }}>{busy ? <Spinner /> : <RotateCcw />}Reopen on a new desktop</Button>
            <Button size="lg" variant="outline" onClick={() => newTask({ task: r.goal ?? '', profile: r.profile ?? '' })}>Run again as a new task</Button>
          </div>
          <p className="text-xs text-muted-foreground">Reopening keeps the same memory, notebook and instructions.</p>
        </section>
        <section className="grid gap-2 rounded-2xl border bg-card p-5">
          <h2 className="text-base font-bold">Notebook</h2>
          <Notebook events={events} />
        </section>
      </main>
      {/* The step log scrolls inside its own panel, at the window's height, instead of growing the page. */}
      <aside className="sticky top-20 flex h-[calc(100vh-6.5rem)] min-w-0 flex-[1_1_520px] flex-col gap-3 self-start rounded-2xl border bg-card p-5">
        <div className="flex items-baseline gap-3">
          <h2 className="text-base font-bold">Step log</h2>
          <span className="text-sm text-muted-foreground">{sum.steps} turns · screenshots are not kept after a session ends</span>
        </div>
        <StepFeed sessionId={r.sessionId} events={events} running={false} className="min-h-0 flex-1 pr-1" />
      </aside>
    </div>
  );
}

export default function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api<Loaded>(`/api/sessions/${id}`).then(setData, (e) => setError(e.message)), [id]);
  useEffect(() => { void load(); }, [load]);
  if (error) return <p className="p-8 text-muted-foreground">{error} <Link href="/sessions" className="text-primary underline">See all sessions</Link></p>;
  if (!data) return <div className="grid gap-4 p-7"><Skeleton className="h-8 w-80" /><Skeleton className="aspect-video w-full max-w-5xl rounded-2xl" /></div>;
  return data.open ? <OpenSession s={data.open} /> : <ClosedSession r={data.closed!} reload={load} />;
}
