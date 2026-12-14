'use client';
import { useEffect, useRef, useState } from 'react';
import { apiToken, apiUrl, authHeaders } from '@/lib/client';
import { AlertTriangle, Brain, Camera, Globe, Hand, SquareTerminal, Wrench } from 'lucide-react';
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

type Tool = { kind: 'tool'; key: string; n: number; at: string; name: string; args: unknown; result?: { ok: boolean; summary: string; screenshotId?: string } };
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
    case 'browser_click': return 'Clicking';
    case 'browser_fill': return `Typing ${quote(a.text)}`;
    case 'browser_open': return `Opening ${host(a.url)}`;
    case 'browser_screenshot': return 'Looking at the page';
    case 'browser_scroll': return 'Scrolling';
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
          if (r.kind === 'work') {
            const live = running && idx === all.length - 1;
            const latest = r.items.at(-1)!;
            const failed = r.items.some((i) => i.kind === 'tool' && i.result && !i.result.ok);
            const firstThought = r.items.find((i) => i.kind === 'thinking');
            const title = live ? `${phrase(latest)}…` : firstThought ? phrase(firstThought) : `Worked through ${r.items.length} steps`;
            // the newest picture of the tab in this run, always in view (the person sees what the agent did)
            const pic = [...r.items].reverse().find((i): i is Tool => i.kind === 'tool' && !!i.result?.screenshotId);
            return (
              <div key={r.key} className="grid gap-1.5">
              <TraceCollapsible>
                <TraceCollapsibleTrigger>
                  <TraceLine status={live ? 'running' : undefined}>
                    <TraceIcon className={cn(failed ? 'text-destructive' : 'text-primary')}>{failed ? <AlertTriangle /> : <Brain />}</TraceIcon>
                    <TraceTitle className={cn(live && 'text-foreground')}><span className="line-clamp-1">{title}</span></TraceTitle>
                    <TraceDescription className="font-mono">{r.items.length} {r.items.length === 1 ? 'step' : 'steps'} · {r.seconds}s</TraceDescription>
                  </TraceLine>
                </TraceCollapsibleTrigger>
                <TraceCollapsibleContent>
                  <Trace className="gap-2 border-l pl-3">{r.items.map((i) => one(i))}</Trace>
                </TraceCollapsibleContent>
              </TraceCollapsible>
              {pic && <Shot key={pic.result!.screenshotId} wide src={apiUrl(`/api/sessions/${sessionId}/screenshots/${pic.result!.screenshotId}`)} />}
              </div>
            );
          }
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
function Shot({ src, wide }: { src: string; wide?: boolean }) {
  const [url, setUrl] = useState<string | null>(apiToken() ? null : src);
  useEffect(() => {
    if (!apiToken()) return;
    let made: string | null = null;
    void fetch(src, { headers: authHeaders() }).then((r) => (r.ok ? r.blob() : null)).then((b) => { if (b) { made = URL.createObjectURL(b); setUrl(made); } }, () => {});
    return () => { if (made) URL.revokeObjectURL(made); };
  }, [src]);
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noreferrer" className={wide ? "block" : "w-fit"}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="The screen after this step" className={wide ? 'max-h-56 w-full rounded-lg border object-cover object-top' : 'h-28 w-auto rounded-lg border'} />
    </a>
  );
}
