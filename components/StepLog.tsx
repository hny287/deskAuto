'use client';
import { useEffect, useRef } from 'react';
import type { SessionEvent } from '@/lib/types';
import { layerOf as layer } from '@/lib/layers';
import { ApprovalCard, AskCard } from './ActionCards';

const LAYER_STYLE = { shell: 'text-shell', browser: 'text-browser', screen: 'text-screen', other: 'text-muted' } as const;
const toolLabel = (name: string) => name.replace('mastra_workspace_computer_', '').replace('mastra_workspace_', '');
const argText = (args: unknown) => {
  const a = args as Record<string, unknown> | null;
  if (!a || typeof a !== 'object') return '';
  if (typeof a.command === 'string') return a.command;
  if (typeof a.text === 'string') return `"${a.text}"`;
  if (typeof a.x === 'number') return `${a.x}, ${a.y}`;
  if (typeof a.key === 'string' || Array.isArray(a.key)) return String(a.key);
  const s = JSON.stringify(a);
  return s === '{}' ? '' : s.slice(0, 80);
};

type Row =
  | { kind: 'text'; key: string; text: string }
  | { kind: 'tool'; key: string; name: string; args: unknown; result?: { ok: boolean; summary: string; screenshotId?: string } }
  | { kind: 'note'; key: string; text: string; tone: 'muted' | 'danger' }
  | { kind: 'ask'; key: string; callId: string; question: string; choices?: string[]; done: boolean }
  | { kind: 'approval'; key: string; callId: string; name: string; args: unknown; done: boolean };

/** Folds the raw event stream into readable rows: prose runs, tool calls with their results, notes. */
function rows(events: SessionEvent[]): Row[] {
  const out: Row[] = [];
  const tools = new Map<string, Extract<Row, { kind: 'tool' }>>();
  for (const e of events) {
    if (e.type === 'text') {
      const last = out[out.length - 1];
      if (last?.kind === 'text') last.text += e.delta;
      else out.push({ kind: 'text', key: `t${e.seq}`, text: e.delta });
    } else if (e.type === 'tool') {
      const r: Extract<Row, { kind: 'tool' }> = { kind: 'tool', key: e.callId, name: e.name, args: e.args };
      tools.set(e.callId, r); out.push(r);
    } else if (e.type === 'ask_user') {
      out.push({ kind: 'ask', key: `a${e.seq}`, callId: e.callId, question: e.question, choices: e.choices, done: false });
    } else if (e.type === 'approval') {
      out.push({ kind: 'approval', key: `p${e.seq}`, callId: e.callId, name: e.name, args: e.args, done: false });
    } else if (e.type === 'tool_result') {
      const r = tools.get(e.callId);
      if (r) r.result = e;
      for (const c of out) if ((c.kind === 'ask' || c.kind === 'approval') && c.callId === e.callId) c.done = true;
    } else if (e.type === 'status' && e.status !== 'running') {
      out.push({ kind: 'note', key: `s${e.seq}`, text: e.status === 'idle' ? 'Ready' : e.status.replace(/_/g, ' '), tone: e.status === 'error' || e.status === 'dead' ? 'danger' : 'muted' });
    } else if (e.type === 'error') {
      out.push({ kind: 'note', key: `e${e.seq}`, text: e.message, tone: 'danger' });
    }
  }
  return out;
}

export function StepLog({ sessionId, events }: { sessionId: string | null; events: SessionEvent[] }) {
  const end = useRef<HTMLLIElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [events.length]);
  const usage = events.filter((e): e is Extract<SessionEvent, { type: 'usage' }> => e.type === 'usage');
  const tokens = usage.reduce((n, u) => n + u.inputTokens + u.outputTokens, 0);
  return (
    <div className="flex min-h-0 flex-col gap-2">
      <div className="flex items-baseline gap-2">
        <h2 className="font-display text-sm font-semibold">Step log</h2>
        {usage.length > 0 && <span className="ml-auto font-mono text-[11px] text-muted">{usage.length} steps · {tokens.toLocaleString()} tokens</span>}
      </div>
      <ol className="grid content-start gap-2 overflow-y-auto pr-1 text-sm">
        {rows(events).map((r) => {
          if (r.kind === 'text') return <li key={r.key} className="whitespace-pre-wrap">{r.text}</li>;
          if (r.kind === 'ask') return <li key={r.key}><AskCard callId={r.callId} question={r.question} choices={r.choices} done={r.done} /></li>;
          if (r.kind === 'approval') return <li key={r.key}><ApprovalCard callId={r.callId} name={r.name} args={r.args} done={r.done} /></li>;
          if (r.kind === 'note') return <li key={r.key} className={`font-mono text-xs ${r.tone === 'danger' ? 'text-danger' : 'text-muted'}`}>{r.text}</li>;
          const l = layer(r.name);
          return (
            <li key={r.key} className="grid gap-1 rounded-md border border-line p-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className={`rounded bg-sunk px-1.5 py-0.5 font-mono text-[10px] uppercase ${LAYER_STYLE[l]}`}>{l}</span>
                <span className="font-mono text-xs">{toolLabel(r.name)}</span>
                <span className="truncate font-mono text-xs text-muted">{argText(r.args)}</span>
                {!r.result && <span className="ml-auto text-xs text-muted motion-safe:animate-pulse">…</span>}
              </div>
              {r.result && (
                <div className="flex min-w-0 gap-2">
                  <p className={`min-w-0 flex-1 break-words font-mono text-[11px] ${r.result.ok ? 'text-muted' : 'text-danger'}`}>{r.result.summary}</p>
                  {r.result.screenshotId && sessionId && (
                    <a href={`/api/sessions/${sessionId}/screenshots/${r.result.screenshotId}`} target="_blank" rel="noreferrer" className="shrink-0">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={`/api/sessions/${sessionId}/screenshots/${r.result.screenshotId}`} alt="Screen after this step" className="h-12 w-auto rounded border border-line" />
                    </a>
                  )}
                </div>
              )}
            </li>
          );
        })}
        {!events.length && <li className="text-muted">The agent&apos;s steps will appear here.</li>}
        <li ref={end} aria-hidden />
      </ol>
    </div>
  );
}
