'use client';
import { useEffect, useRef, useState } from 'react';
import { apiToken, apiUrl, authHeaders } from '@/lib/client';
import { AlertTriangle, Brain, Camera, Check, ChevronRight, Clapperboard, Eye, Film, Globe, Hand, Keyboard, MousePointerClick, SquareTerminal, Upload, Wrench } from 'lucide-react';
import { encodeGif } from '@/lib/gif';
import { Replay, replayFrames } from './replay';
import { Bubble, BubbleContent } from '@/components/ui/bubble';
import { Marker, MarkerContent } from '@/components/ui/marker';
import {
  Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceDescription, TraceIcon, TraceLine, TraceTitle,
} from '@/components/ui/trace';
import { argText, dividerText, stepLayer, toolLabel, type Layer, type Pending } from '@/lib/steps';
import type { SessionEvent } from '@/lib/types';
import { cn } from '@/lib/utils';
import { statusLabel } from './status';
import { PendingCard } from './ask';
import { ArtifactView } from './artifact';
import { Markdown } from './markdown';

const LAYER: Record<Layer, { icon: typeof Globe; tone: string }> = {
  screen: { icon: Camera, tone: 'text-info' },
  browser: { icon: Globe, tone: 'text-primary' },
  shell: { icon: SquareTerminal, tone: 'text-shell' },
  memory: { icon: Brain, tone: 'text-memory' },
  other: { icon: Wrench, tone: 'text-muted-foreground' },
};

const GAP_MS = 30 * 60_000;
/** 17:27; with a date when it is not today (or when asked, for dividers). */
function clock(at: string, withDate = false) {
  const d = new Date(at);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return withDate || d.toDateString() !== new Date().toDateString() ? `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${time}` : time;
}

export type Tool = { kind: 'tool'; key: string; n: number; at: string; name: string; args: unknown; result?: { ok: boolean; summary: string; screenshotId?: string; timing?: Record<string, number>; pointer?: { x: number; y: number; vw: number; vh: number }; at?: string } };
export type Row =
  | { kind: 'user'; key: string; text: string }
  | { kind: 'agent'; key: string; text: string }
  | { kind: 'thinking'; key: string; at: string; text: string }
  | Tool
  | { kind: 'pending'; key: string; item: Pending; done: boolean }
  | { kind: 'note'; key: string; at: string; text: string; tone: 'muted' | 'danger' }
  | { kind: 'divider'; key: string; at: string; text: string };

/** The event stream as a conversation: your messages, the agent's words, its steps (Trace) and its questions. */
export function feedRows(events: SessionEvent[]): Row[] {
  const out: Row[] = [];
  const tools = new Map<string, Tool>();
  let n = 0;
  let last: string | null = null;
  for (const e of events) {
    // A long pause (older sessions have no reopen marker) also gets a divider.
    if (last && e.type !== 'desktop' && Date.parse(e.at) - Date.parse(last) >= GAP_MS) out.push({ kind: 'divider', key: `g${e.seq}`, at: e.at, text: 'Later' });
    last = e.at;
    if (e.type === 'desktop') out.push({ kind: 'divider', key: `d${e.seq}`, at: e.at, text: dividerText(e) });
    else if (e.type === 'user') out.push({ kind: 'user', key: `u${e.seq}`, text: e.text });
    else if (e.type === 'thinking') {
      const last = out.at(-1);
      if (last?.kind === 'thinking') last.text += e.delta;
      else out.push({ kind: 'thinking', key: `k${e.seq}`, at: e.at, text: e.delta });
    } else if (e.type === 'text') {
      const last = out.at(-1);
      if (last?.kind === 'agent') last.text += e.delta;
      else out.push({ kind: 'agent', key: `t${e.seq}`, text: e.delta });
    } else if (e.type === 'tool') {
      const r: Tool = { kind: 'tool', key: e.callId, n: ++n, at: e.at, name: e.name, args: e.args };
      tools.set(e.callId, r); out.push(r);
    } else if (e.type === 'ask_user' || e.type === 'approval') {
      const item: Pending = e.type === 'ask_user'
        ? { kind: 'ask', callId: e.callId, question: e.question, choices: e.choices, secretName: e.secretName, at: e.at }
        : { kind: 'approval', callId: e.callId, name: e.name, args: e.args, at: e.at };
      out.push({ kind: 'pending', key: `p${e.seq}`, item, done: false });
    } else if (e.type === 'tool_result') {
      const r = tools.get(e.callId);
      if (r) r.result = e;
      for (const c of out) if (c.kind === 'pending' && c.item.callId === e.callId) c.done = true;
    } else if (e.type === 'status' && e.status !== 'running' && e.status !== 'waiting_for_user' && e.status !== 'starting') {
      for (const c of out) if (c.kind === 'pending') c.done = true;
      out.push({ kind: 'note', key: `s${e.seq}`, at: e.at, text: statusLabel(e.status), tone: e.status === 'error' || e.status === 'dead' ? 'danger' : 'muted' });
    } else if (e.type === 'compaction') {
      out.push({ kind: 'note', key: `c${e.seq}`, at: e.at, text: `Memory compacted: ${e.before} → ${e.after} messages`, tone: 'muted' });
    } else if (e.type === 'error') {
      out.push({ kind: 'note', key: `e${e.seq}`, at: e.at, text: e.message, tone: 'danger' });
    }
  }
  return out;
}

/** One run of the agent's thinking and steps between messages: shown as a single line in the compact feed. */
export type Work = { kind: 'work'; key: string; items: (Tool | Extract<Row, { kind: 'thinking' }>)[]; at: string; seconds: number };

/**
 * The compact feed (the Chrome side panel): each run of thinking and steps folds into one line that opens to show
 * them. Messages, questions and visuals the agent presents stay on their own.
 */
export function groupWork(list: Row[]): (Row | Work)[] {
  const out: (Row | Work)[] = [];
  for (const r of list) {
    const workish = r.kind === 'thinking' || (r.kind === 'tool' && r.name !== 'present' && r.name !== 'ask_user');
    if (!workish) { out.push(r); continue; }
    let w = out.at(-1);
    if (w?.kind !== 'work') { w = { kind: 'work', key: `w${r.key}`, items: [], at: r.at, seconds: 0 }; out.push(w); }
    w.items.push(r as Work['items'][number]);
  }
  for (const w of out) {
    if (w.kind !== 'work') continue;
    const ends = w.items.map((i) => Date.parse(i.kind === 'tool' && i.result && 'at' in i.result ? String((i.result as { at?: string }).at) : i.at));
    w.seconds = Math.max(0, Math.round((Math.max(...ends) - Date.parse(w.at)) / 1000));
  }
  return out;
}

function Step({ r, sessionId, running, plain }: { r: Tool; sessionId: string; running: boolean; plain?: boolean }) {
  const layer = LAYER[stepLayer(r.name)];
  const Icon = r.result && !r.result.ok ? AlertTriangle : layer.icon;
  const status = !r.result ? (running ? 'running' : 'pending') : r.result.ok ? undefined : 'error';
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine status={status}>
          <TraceIcon className={cn(r.result?.ok !== false && layer.tone)}><Icon /></TraceIcon>
          <TraceTitle>{plain ? <span className="line-clamp-1">{stepPhrase(r.name, r.args)}</span> : <><span className="font-mono">{toolLabel(r.name)}</span> <span className="text-muted-foreground">{argText(r.args)}</span></>}</TraceTitle>
          <TraceDescription className="font-mono">#{r.n} · {clock(r.at)}</TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        {r.result ? (
          <div className="grid gap-2">
            <p className={cn('font-mono text-xs whitespace-pre-wrap', !r.result.ok && 'text-destructive')}>{r.result.summary}</p>
            {r.result.screenshotId && (
              <Shot src={apiUrl(`/api/sessions/${sessionId}/screenshots/${r.result.screenshotId}`)} />
            )}
          </div>
        ) : <p className="text-xs">Still running…</p>}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

/** The session's conversation and steps. Keeps itself scrolled to the newest entry while you are at the bottom. */
const host = (u: unknown) => { try { return new URL(String(u).includes('://') ? String(u) : `https://${u}`).host.replace(/^www\./, ''); } catch { return String(u); } };
const quote = (t: unknown) => { const v = String(t ?? ''); return `“${v.length > 28 ? `${v.slice(0, 28)}…` : v}”`; };
/** What a step does, in plain words, for the folded line ("Reading the page", "Typing “FDE manager”"). */
export function stepPhrase(name: string, args: unknown): string {
  const a = (args ?? {}) as Record<string, unknown>;
  switch (name) {
    case 'browser_read': return 'Reading the page';
    case 'browser_find': return `Finding ${quote(a.query)}`;
    case 'browser_paste': return 'Pasting the clipboard';
    case 'clipboard_add': return Array.isArray(a.rows) ? `Saving ${a.rows.length} ${a.rows.length === 1 ? 'row' : 'rows'} to the clipboard` : 'Saving to the clipboard';
    case 'clipboard_read': return 'Reading the clipboard';
    case 'clipboard_clear': return 'Clearing the clipboard';
    case 'memory_update': return 'Updating long-term memory';
    case 'browser_click': return 'Clicking';
    case 'browser_fill': return `Typing ${quote(a.text)}`;
    case 'browser_open': return `Opening ${host(a.url)}`;
    case 'browser_screenshot': return 'Looking at the page';
    case 'browser_scroll': return a.to !== undefined ? 'Scrolling to it' : 'Scrolling';
    case 'browser_do': return `${Array.isArray(a.actions) ? a.actions.length : 'Several'} actions in one go`;
    case 'browser_click_at': return 'Clicking a point';
    case 'browser_type': return `Typing ${quote(a.text)}`;
    case 'browser_hover': return 'Hovering';
    case 'browser_drag': return 'Dragging';
    case 'browser_wait': return `Waiting ${String(a.seconds ?? '')} s`.replace('  ', ' ');
    case 'browser_text': return 'Reading the article';
    case 'browser_upload': return `Uploading ${Array.isArray(a.files) ? a.files.join(', ') : Array.isArray(a.paths) ? a.paths.join(', ') : 'a file'}`;
    case 'browser_press': return `Pressing ${String(a.key ?? 'a key')}`;
    case 'browser_tabs': return 'Checking tabs';
    case 'type_secret': return 'Entering a saved password';
    case 'notebook_update': case 'notebook_read': return 'Updating notes';
    case 'skill': return `Using skill ${String(a.name ?? '')}`.trim();
    case 'skill_read': return 'Reading skill notes';
    case 'skill_search': return 'Looking for a skill';
    default: { const t = argText(args); return `${toolLabel(name)}${t ? ` ${t}` : ''}`; }
  }
}
/** A step or thought as a short phrase for the folded line. */
function phrase(i: Work['items'][number]): string {
  if (i.kind === 'thinking') return i.text.trim().split(/(?<=[.!?])\s/)[0].slice(0, 120);
  return stepPhrase(i.name, i.args).slice(0, 120);
}

/** compact: the Chrome side panel's feed, each run of thinking and steps folded into one line (like Claude in Chrome). */
export function StepFeed({ sessionId, events, running, pendingBelow, compact, className }: { sessionId: string; events: SessionEvent[]; running: boolean; pendingBelow?: boolean; compact?: boolean; className?: string }) {
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 160) end.current?.scrollIntoView({ block: 'end' });
  }, [events.length]);
  const list = feedRows(events);
  return (
    <div ref={box} className={cn('min-h-0 overflow-y-auto', className)}>
      <Trace className="gap-2.5 pb-2">
        {(compact ? groupWork(list) : list).map((r, idx, all) => {
          if (r.kind === 'work') return <Run key={r.key} work={r} sessionId={sessionId} live={running && idx === all.length - 1} />;
          if (compact && r.kind === 'note' && r.tone === 'muted') return null; // routine "Ready" lines are noise in the panel's chat
          return one(r);
        })}
        {!list.length && <p className="text-sm text-muted-foreground">Steps appear here as the agent works.</p>}
      </Trace>
      <div ref={end} />
    </div>
  );

  function one(r: Row) {
          if (r.kind === 'tool') {
            if (r.name === 'present') return <ArtifactView key={r.key} spec={r.args} />; // a visual the agent chose to show
            if (r.name === 'ask_user') return null; // shown as its question card / "Asked:" line instead
            return <Step key={r.key} r={r} sessionId={sessionId} running={running} plain={compact} />;
          }
          if (r.kind === 'thinking') return (
            <TraceCollapsible key={r.key}>
              <TraceCollapsibleTrigger>
                <TraceLine>
                  <TraceIcon className="text-memory"><Brain /></TraceIcon>
                  <TraceTitle className="text-muted-foreground italic"><span className="line-clamp-1">Thinking: {r.text.trim()}</span></TraceTitle>
                  <TraceDescription className="font-mono">{clock(r.at)}</TraceDescription>
                </TraceLine>
              </TraceCollapsibleTrigger>
              <TraceCollapsibleContent><p className="text-[13px] leading-relaxed whitespace-pre-wrap text-muted-foreground italic">{r.text.trim()}</p></TraceCollapsibleContent>
            </TraceCollapsible>
          );
          if (r.kind === 'user' || r.kind === 'agent') return r.kind === 'user'
            ? <Bubble key={r.key} align="end"><BubbleContent>{r.text}</BubbleContent></Bubble>
            : <Bubble key={r.key} variant="muted" className="max-w-full"><BubbleContent><Markdown text={r.text} /></BubbleContent></Bubble>;
          if (r.kind === 'pending') {
            return r.done
              ? <Marker key={r.key}><Hand className="text-needs-you" /><MarkerContent>{r.item.kind === 'ask' ? `Asked: ${r.item.question}` : `Asked to run ${toolLabel(r.item.name)}`} · answered</MarkerContent></Marker>
              : pendingBelow
                ? <Marker key={r.key}><Hand className="text-needs-you" /><MarkerContent className="text-needs-you">{r.item.kind === 'ask' ? r.item.question : `Wants to run ${toolLabel(r.item.name)}`} · answer below</MarkerContent></Marker>
                : <PendingCard key={r.key} item={r.item} title="Needs you" />;
          }
          if (r.kind === 'divider') return (
            <Marker key={r.key} variant="separator" className="my-2 text-xs font-semibold text-foreground"><MarkerContent>{r.text} · {clock(r.at, true)}</MarkerContent></Marker>
          );
          return <Marker key={r.key} variant="separator" className={cn('text-xs', r.tone === 'danger' && 'text-destructive')}><MarkerContent><span className="font-mono">{clock(r.at)}</span> · {r.text}</MarkerContent></Marker>;
  }
}

/** A step's screenshot. With a token (the Chrome side panel) it is fetched with it and shown from a blob URL. */
function Shot({ src, wide, thumb, current }: { src: string; wide?: boolean; thumb?: boolean; current?: boolean }) {
  const [url, setUrl] = useState<string | null>(apiToken() ? null : src);
  useEffect(() => {
    if (!apiToken()) return;
    let made: string | null = null;
    void fetch(src, { headers: authHeaders() }).then((r) => (r.ok ? r.blob() : null)).then((b) => { if (b) { made = URL.createObjectURL(b); setUrl(made); } }, () => {});
    return () => { if (made) URL.revokeObjectURL(made); };
  }, [src]);
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noreferrer" className={wide || thumb ? 'block min-w-0' : 'w-fit'}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="The tab after this step" className={thumb ? cn('aspect-[4/3] w-full rounded-md border object-cover object-top', current && 'border-primary ring-1 ring-primary') : wide ? 'max-h-56 w-full rounded-lg border object-cover object-top' : 'h-28 w-auto rounded-lg border'} />
    </a>
  );
}

/**
 * A run of the agent's work in the Chrome side panel (the A/B mix): one line, with the tab's last pictures in view;
 * open it for the timeline, each step in plain words with what it did and how long it took.
 */
function Run({ work, sessionId, live }: { work: Work; sessionId: string; live: boolean }) {
  const [open, setOpen] = useState(false);
  const [replay, setReplay] = useState(false);
  const latest = work.items.at(-1)!;
  const steps = work.items.filter((i): i is Tool => i.kind === 'tool');
  const failed = !live && !!steps.at(-1)?.result && !steps.at(-1)!.result!.ok; // ended on a failure (one it got past is in the timeline)
  const thought = work.items.find((i) => i.kind === 'thinking');
  const title = live ? `${phrase(latest)}…` : thought ? phrase(thought) : `Worked through ${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`;
  const pics = steps.filter((t) => t.result?.screenshotId).slice(-3);
  return (
    <div className="grid gap-2">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="flex min-w-0 items-center gap-2 text-left text-[13px] leading-[18px] text-muted-foreground hover:text-foreground">
        {live ? <span aria-hidden className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-muted border-t-primary" />
          : failed ? <AlertTriangle className="size-3.5 shrink-0 text-destructive" />
          : <Check className="size-3.5 shrink-0 text-emerald-400" strokeWidth={3} />}
        <span className={cn('min-w-0 truncate', live ? 'da-shimmer font-medium' : 'text-foreground/90')}>{title}</span>
        <span className="shrink-0 tabular-nums">· {steps.length} {steps.length === 1 ? 'step' : 'steps'} · {fmtSeconds(work.seconds * 1000)}</span>
        <ChevronRight className={cn('ml-auto size-3.5 shrink-0 transition-transform', open && 'rotate-90')} />
      </button>
      {!!pics.length && (
        <div className="grid gap-1">
          <div className="grid grid-cols-3 gap-1.5" aria-label="Pictures of the tab during these steps">
            {pics.map((t, i) => <Shot key={t.result!.screenshotId} thumb current={i === pics.length - 1} src={apiUrl(`/api/sessions/${sessionId}/screenshots/${t.result!.screenshotId}`)} />)}
          </div>
          {!live && steps.filter((t) => t.result?.screenshotId).length > 1 && (
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => setReplay(true)} className="flex w-fit items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><Clapperboard className="size-3" />Replay</button>
              <GifButton sessionId={sessionId} ids={steps.filter((t) => t.result?.screenshotId).map((t) => t.result!.screenshotId!)} />
            </div>
          )}
          {replay && <Replay frames={replayFrames(sessionId, steps)} onClose={() => setReplay(false)} title="Replay of this run" />}
        </div>
      )}
      {open && (
        <ol className="grid gap-2.5 pl-0.5">
          {work.items.map((i, k) => (i.kind === 'thinking'
            ? <li key={i.key} className="flex gap-2"><span className="grid size-[22px] shrink-0 place-items-center rounded-full bg-memory/15 text-memory"><Brain className="size-3" /></span><p className="line-clamp-4 text-[13px] leading-[18px] text-muted-foreground italic">{i.text.trim()}</p></li>
            : <TimelineStep key={i.key} r={i} live={live && k === work.items.length - 1} />))}
        </ol>
      )}
      {open && !live && <Forensics work={work} steps={steps} />}
    </div>
  );
}

const PHASES: [key: string, words: string][] = [['act', 'acting'], ['settle', 'waiting for the page'], ['look', 'reading the page'], ['picture', 'the picture']];
/** Where a step's time went, for its tooltip ("acting 0.4 s · waiting for the page 0.1 s · …"). */
const breakdown = (t?: Record<string, number>) => (t ? PHASES.filter(([k]) => t[k] !== undefined).map(([k, w]) => `${w} ${fmtSeconds(t[k])}`).join(' · ') : '');
/** A phase that took most of a slow step: worth a line in the timeline. */
function slowPart(t?: Record<string, number>): string | null {
  if (!t?.total || t.total < 2_500) return null;
  const [k, w] = PHASES.reduce((a, b) => ((t[b[0]] ?? 0) > (t[a[0]] ?? 0) ? b : a));
  return (t[k] ?? 0) > t.total / 2 ? `slow: ${fmtSeconds(t[k])} ${w}` : null;
}
/** Step timing forensics for a finished run: the model's thinking against the work on the page. */
function Forensics({ work, steps }: { work: Work; steps: Tool[] }) {
  const pageMs = steps.reduce((sum, t) => sum + (t.result?.timing?.total ?? 0), 0);
  if (!pageMs) return null;
  const modelMs = Math.max(0, work.seconds * 1000 - pageMs);
  return (
    <p className="text-xs leading-4 text-muted-foreground tabular-nums" title="Where this run's time went">
      Model thinking {fmtSeconds(modelMs)} · Working the page {fmtSeconds(pageMs)}
    </p>
  );
}

function TimelineStep({ r, live }: { r: Tool; live: boolean }) {
  const kind = stepKind(r.name);
  const Icon = r.result && !r.result.ok ? AlertTriangle : kind.icon;
  const out = outcome(r);
  const ms = r.result && 'at' in r.result ? Date.parse(String((r.result as { at?: string }).at)) - Date.parse(r.at) : NaN;
  return (
    <li className="grid grid-cols-[22px_minmax(0,1fr)_auto] items-start gap-x-2">
      <span className={cn('grid size-[22px] place-items-center rounded-full', r.result && !r.result.ok ? 'bg-destructive/15 text-destructive' : kind.tone)}>
        {live && !r.result ? <span className="size-1.5 rounded-full bg-primary" /> : <Icon className="size-3" />}
      </span>
      <span className="min-w-0 text-[13px] leading-[18px]">
        <span className={cn('block break-words', live && !r.result && 'da-shimmer font-medium')}>{did(r)}</span>
        {out && <span className={cn('block break-words text-xs leading-4', out.bad ? 'text-destructive' : 'text-muted-foreground')}>{out.text}</span>}
        {slowPart(r.result?.timing) && <span className="block text-xs leading-4 text-needs-you/90">{slowPart(r.result?.timing)}</span>}
      </span>
      <span className="text-xs leading-[18px] text-muted-foreground/80 tabular-nums" title={breakdown(r.result?.timing) || undefined}>{r.result ? (Number.isFinite(ms) ? fmtSeconds(ms) : '') : live ? 'now' : ''}</span>
    </li>
  );
}

const fmtSeconds = (ms: number) => (ms < 10_000 ? `${(Math.max(0, ms) / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`);

/** The step's kind: how its icon looks (reading is quiet, acting is DeskAuto's orange). */
function stepKind(name: string): { icon: typeof Globe; tone: string } {
  if (/browser_(read|find|text|screenshot)/.test(name)) return { icon: Eye, tone: 'bg-muted text-muted-foreground' };
  if (/browser_(fill|type|press)/.test(name)) return { icon: Keyboard, tone: 'bg-primary/15 text-primary' };
  if (name === 'browser_upload') return { icon: Upload, tone: 'bg-primary/15 text-primary' };
  if (/browser_open/.test(name)) return { icon: Globe, tone: 'bg-primary/15 text-primary' };
  if (/browser_/.test(name)) return { icon: MousePointerClick, tone: 'bg-primary/15 text-primary' };
  if (/notebook|skill/.test(name)) return { icon: Brain, tone: 'bg-memory/15 text-memory' };
  return { icon: Wrench, tone: 'bg-muted text-muted-foreground' };
}

/** A step's result as plain text (the result summary is the tool's JSON, cut at 300 characters). */
const plain = (s: string) => s.replace(/\\n/g, '\n').replace(/\\"/g, '"');
const VERBS: Record<string, string> = { click: 'Clicked', 'right-click': 'Right-clicked', 'double-click': 'Double-clicked', 'triple-click': 'Triple-clicked', type: 'Typed', hover: 'Hovered over', upload: 'Uploaded', 'scroll to': 'Scrolled to' };
/** What the step did, from its result when it has one ("Clicked “Easy Apply”", "Typed “FDE” in “Search”"). */
export function did(r: Tool): string {
  const lines = r.result ? [...plain(r.result.summary).matchAll(/\[ok\] ([a-z-]+(?: to)?) \[\d+\] \S+(?: "([^"]*)")?(?: = "([^"]*)")?/g)] : [];
  if (!lines.length) {
    const failed = r.result && !r.result.ok ? /^([a-z-]+(?: to)?) \[\d+\] \S+(?: "([^"]*)")? failed/.exec(plain(r.result.summary)) : null;
    if (failed) return `Couldn’t ${failed[1]}${failed[2] ? ` “${failed[2]}”` : ''}`;
    return stepPhrase(r.name, r.args);
  }
  const each = lines.map(([, verb, name, value]) => (value !== undefined
    ? `${VERBS[verb] ?? verb} “${value}”${name ? ` in “${name}”` : ''}`
    : `${VERBS[verb] ?? verb}${name ? ` “${name}”` : ''}`));
  return each.length > 2 ? `${each.slice(0, 2).join(', ')} and ${each.length - 2} more` : each.join(', ');
}
/** What happened after it: a new page, a change, nothing (worth knowing), the page it read, or what went wrong. */
export function outcome(r: Tool): { text: string; bad?: boolean } | null {
  if (!r.result) return null;
  const s = plain(r.result.summary);
  if (!r.result.ok) return { text: s.split('\n')[0].replace(/^.*failed: /, '').slice(0, 160), bad: true };
  const failed = /\[failed\] ([^\n"]+)/.exec(s);
  if (failed) return { text: failed[1].slice(0, 160), bad: true };
  const nav = /-> navigated to ([^\s"]+)/.exec(s);
  if (nav) return { text: `→ opened ${host(nav[1])}${(() => { try { const u = new URL(nav[1]); return u.pathname.length > 1 ? u.pathname.slice(0, 32) : ''; } catch { return ''; } })()}` };
  if (/-> no change/.test(s) && !/-> page changed/.test(s)) return { text: '→ nothing changed' };
  if (/-> page changed/.test(s)) return { text: '→ page changed' };
  const read = /\[state\] ([^|\n]+?) \|/.exec(s);
  if (read && r.name === 'browser_read') return { text: `“${read[1].trim()}”` };
  return null;
}

/** The run's pictures as an animated GIF, made here in the panel and downloaded (about a second per step). */
function GifButton({ sessionId, ids }: { sessionId: string; ids: string[] }) {
  const [busy, setBusy] = useState(false);
  async function make() {
    setBusy(true);
    try {
      const bitmaps = (await Promise.all(ids.slice(-40).map(async (id) => {
        const r = await fetch(apiUrl(`/api/sessions/${sessionId}/screenshots/${id}`), { headers: authHeaders() });
        return r.ok ? createImageBitmap(await r.blob()) : null;
      }))).filter((b): b is ImageBitmap => !!b);
      if (!bitmaps.length) return;
      const w = Math.min(480, bitmaps[0].width), h = Math.round((bitmaps[0].height * w) / bitmaps[0].width);
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const g = canvas.getContext('2d', { willReadFrequently: true })!;
      const frames = bitmaps.map((b) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(b, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; });
      const url = URL.createObjectURL(new Blob([encodeGif(w, h, frames, 900) as Uint8Array<ArrayBuffer>], { type: "image/gif" }));
      const a = document.createElement('a');
      a.href = url; a.download = `deskauto-run-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.gif`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } finally { setBusy(false); }
  }
  return (
    <button type="button" onClick={() => void make()} disabled={busy} className="flex w-fit items-center gap-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-60">
      <Film className="size-3" />{busy ? 'Making the GIF…' : `GIF of these ${ids.length} steps`}
    </button>
  );
}
