'use client';
import { useEffect, useRef } from 'react';
import { AlertTriangle, Brain, Camera, Globe, Hand, SquareTerminal, Wrench } from 'lucide-react';
import { Bubble, BubbleContent } from '@/components/ui/bubble';
import { Marker, MarkerContent } from '@/components/ui/marker';
import {
  Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceDescription, TraceIcon, TraceLine, TraceTitle,
} from '@/components/ui/trace';
import { argText, stepLayer, toolLabel, type Layer, type Pending } from '@/lib/steps';
import type { SessionEvent } from '@/lib/types';
import { cn } from '@/lib/utils';
import { statusLabel } from './status';
import { PendingCard } from './ask';

const LAYER: Record<Layer, { icon: typeof Globe; tone: string }> = {
  screen: { icon: Camera, tone: 'text-info' },
  browser: { icon: Globe, tone: 'text-primary' },
  shell: { icon: SquareTerminal, tone: 'text-shell' },
  memory: { icon: Brain, tone: 'text-memory' },
  other: { icon: Wrench, tone: 'text-muted-foreground' },
};

type Tool = { kind: 'tool'; key: string; n: number; name: string; args: unknown; result?: { ok: boolean; summary: string; screenshotId?: string } };
type Row =
  | { kind: 'user'; key: string; text: string }
  | { kind: 'agent'; key: string; text: string }
  | Tool
  | { kind: 'pending'; key: string; item: Pending; done: boolean }
  | { kind: 'note'; key: string; text: string; tone: 'muted' | 'danger' };

/** The event stream as a conversation: your messages, the agent's words, its steps (Trace) and its questions. */
function rows(events: SessionEvent[]): Row[] {
  const out: Row[] = [];
  const tools = new Map<string, Tool>();
  let n = 0;
  for (const e of events) {
    if (e.type === 'user') out.push({ kind: 'user', key: `u${e.seq}`, text: e.text });
    else if (e.type === 'text') {
      const last = out.at(-1);
      if (last?.kind === 'agent') last.text += e.delta;
      else out.push({ kind: 'agent', key: `t${e.seq}`, text: e.delta });
    } else if (e.type === 'tool') {
      const r: Tool = { kind: 'tool', key: e.callId, n: ++n, name: e.name, args: e.args };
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
      out.push({ kind: 'note', key: `s${e.seq}`, text: statusLabel(e.status), tone: e.status === 'error' || e.status === 'dead' ? 'danger' : 'muted' });
    } else if (e.type === 'compaction') {
      out.push({ kind: 'note', key: `c${e.seq}`, text: `Memory compacted: ${e.before} → ${e.after} messages`, tone: 'muted' });
    } else if (e.type === 'error') {
      out.push({ kind: 'note', key: `e${e.seq}`, text: e.message, tone: 'danger' });
    }
  }
  return out;
}

function Step({ r, sessionId, running }: { r: Tool; sessionId: string; running: boolean }) {
  const layer = LAYER[stepLayer(r.name)];
  const Icon = r.result && !r.result.ok ? AlertTriangle : layer.icon;
  const status = !r.result ? (running ? 'running' : 'pending') : r.result.ok ? undefined : 'error';
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine status={status}>
          <TraceIcon className={cn(r.result?.ok !== false && layer.tone)}><Icon /></TraceIcon>
          <TraceTitle><span className="font-mono">{toolLabel(r.name)}</span> <span className="text-muted-foreground">{argText(r.args)}</span></TraceTitle>
          <TraceDescription className="font-mono">#{r.n}</TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        {r.result ? (
          <div className="grid gap-2">
            <p className={cn('font-mono text-xs whitespace-pre-wrap', !r.result.ok && 'text-destructive')}>{r.result.summary}</p>
            {r.result.screenshotId && (
              <a href={`/api/sessions/${sessionId}/screenshots/${r.result.screenshotId}`} target="_blank" rel="noreferrer" className="w-fit">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/sessions/${sessionId}/screenshots/${r.result.screenshotId}`} alt="The screen after this step" className="h-28 w-auto rounded-lg border" />
              </a>
            )}
          </div>
        ) : <p className="text-xs">Still running…</p>}
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

/** The session's conversation and steps. Keeps itself scrolled to the newest entry while you are at the bottom. */
export function StepFeed({ sessionId, events, running, pendingBelow, className }: { sessionId: string; events: SessionEvent[]; running: boolean; pendingBelow?: boolean; className?: string }) {
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 160) end.current?.scrollIntoView({ block: 'end' });
  }, [events.length]);
  const list = rows(events);
  return (
    <div ref={box} className={cn('min-h-0 overflow-y-auto', className)}>
      <Trace className="gap-2.5 pb-2">
        {list.map((r) => {
          if (r.kind === 'tool') return <Step key={r.key} r={r} sessionId={sessionId} running={running} />;
          if (r.kind === 'user' || r.kind === 'agent') return r.kind === 'user'
            ? <Bubble key={r.key} align="end"><BubbleContent>{r.text}</BubbleContent></Bubble>
            : <Bubble key={r.key} variant="muted" className="max-w-full"><BubbleContent className="whitespace-pre-wrap">{r.text}</BubbleContent></Bubble>;
          if (r.kind === 'pending') {
            return r.done
              ? <Marker key={r.key}><Hand className="text-needs-you" /><MarkerContent>{r.item.kind === 'ask' ? `Asked: ${r.item.question}` : `Asked to run ${toolLabel(r.item.name)}`} · answered</MarkerContent></Marker>
              : pendingBelow
                ? <Marker key={r.key}><Hand className="text-needs-you" /><MarkerContent className="text-needs-you">{r.item.kind === 'ask' ? r.item.question : `Wants to run ${toolLabel(r.item.name)}`} · answer below</MarkerContent></Marker>
                : <PendingCard key={r.key} item={r.item} title="Needs you" />;
          }
          return <Marker key={r.key} variant="separator" className={cn('text-xs', r.tone === 'danger' && 'text-destructive')}><MarkerContent>{r.text}</MarkerContent></Marker>;
        })}
        {!list.length && <p className="text-sm text-muted-foreground">Steps appear here as the agent works.</p>}
      </Trace>
      <div ref={end} />
    </div>
  );
}
