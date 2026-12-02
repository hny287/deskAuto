'use client';
/** A session's numbers and the agent's behaviour. Shared by Observability and the session pages. */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { BarChart3, Repeat } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/client';
import type { AgentStats, Turn } from '@/lib/observe';
import { percentile } from '@/lib/observe';
import { cn } from '@/lib/utils';

export const usd = (n: number | null | undefined) => (n == null ? '—' : n === 0 ? '$0' : n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);
export const tok = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k` : String(n));
export const secs = (ms: number | null | undefined) => (ms == null ? '—' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
export const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');


export function Panel({ title, children, action, className }: { title: string; children: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <section className={cn('flex min-w-0 flex-col gap-3 rounded-2xl border bg-card p-4', className)}>
      <div className="flex items-center gap-2"><h2 className="text-base font-bold">{title}</h2>{action && <div className="ml-auto">{action}</div>}</div>
      {children}
    </section>
  );
}


type Trace = { turns: Turn[]; agent: AgentStats };
const span = (ms: number) => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${(ms / 3_600_000).toFixed(1)} h`);
const OUTCOME: Record<string, string> = { finished: 'text-primary', stopped: 'text-muted-foreground', failed: 'text-destructive', limit: 'text-needs-you', running: 'text-info' };

function useTrace(id: string | null, refresh = 0) {
  const [t, setT] = useState<Trace | null>(null);
  useEffect(() => {
    if (!id) { setT(null); return; }
    const h = setTimeout(() => api<Trace>(`/api/observability/sessions/${id}`).then(setT, (e) => { toast.error(e.message); setT({ turns: [], agent: null as unknown as AgentStats }); }), t ? 1500 : 0);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, refresh]);
  return t;
}

/** Where the time went: thinking (model), doing (tools), waiting on you. */
export function TimeSplit({ model, tool, wait }: { model: number; tool: number; wait: number }) {
  const all = model + tool + wait;
  if (!all) return null;
  const parts = [['Thinking', model, 'var(--chart-1)'], ['Doing', tool, 'var(--chart-3)'], ['Waiting on you', wait, 'var(--needs-you)']] as const;
  return (
    <div className="grid gap-1.5">
      <div className="flex h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={parts.map(([l, v]) => `${l} ${pct(v, all)}`).join(', ')}>
        {parts.map(([l, v, c]) => v > 0 && <span key={l} style={{ width: `${(v / all) * 100}%`, background: c }} />)}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
        {parts.map(([l, v, c]) => <span key={l} className="flex items-center gap-1"><span className="size-2 rounded-full" style={{ background: c }} />{l} {span(v)} ({pct(v, all)})</span>)}
      </div>
    </div>
  );
}

/** Agent behaviour in one session: outcomes, turns per run, questions, failures, loops and the time split. */
function AgentPanel({ a }: { a: AgentStats }) {
  const tiles: [string, string, string?][] = [
    ['Runs finished', a.ended ? `${a.finished}/${a.ended}` : '—', a.ended ? pct(a.finished, a.ended) : undefined],
    ['Turns per run', a.turnsPerRun ? a.turnsPerRun.toFixed(1) : '—'],
    ['Asked you', String(a.questions), a.medianWaitMs !== null ? `median answer ${span(a.medianWaitMs)}` : undefined],
    ['Actions failed', a.actions ? pct(a.failed, a.actions) : '—', `${a.failed} of ${a.actions}`],
  ];
  return (
    <div className="grid gap-2">
      <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
        {tiles.map(([label, value, sub]) => (
          <div key={label} className="grid min-w-0 gap-0.5 rounded-xl border bg-background p-3">
            <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
            <span className="font-display text-lg font-bold leading-tight">{value}</span>
            {sub && <span className="truncate text-[11px] text-muted-foreground">{sub}</span>}
          </div>
        ))}
      </div>
      {a.loops > 0 && <p className="flex items-center gap-1.5 text-xs text-needs-you"><Repeat className="size-3.5" />Repeated the same action 3+ times in a row {a.loops === 1 ? 'once' : `${a.loops} times`}: it may have been stuck.</p>}
      <TimeSplit model={a.modelMs} tool={a.toolMs} wait={a.waitMs} />
      {a.runs.length > 0 && (
        <ol className="grid gap-1 text-[13px]">
          {a.runs.map((r) => (
            <li key={r.n} className="flex items-baseline gap-2">
              <span className={cn('w-16 shrink-0 font-mono text-[11px]', OUTCOME[r.outcome])}>{r.outcome}</span>
              <span className="min-w-0 flex-1 truncate">{r.task}</span>
              <span className="font-mono text-[11px] text-muted-foreground">{r.turns} turns</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Totals for one session from its turns. */
export function sessionTotals(turns: Turn[]) {
  const sum = (f: (t: Turn) => number) => turns.reduce((n, t) => n + f(t), 0);
  const priced = turns.filter((t) => t.cost !== null);
  const cost = priced.reduce((n, t) => n + (t.cost ?? 0), 0);
  const tools = turns.flatMap((t) => t.tools);
  const first = turns[0]?.at, last = turns.at(-1)?.at;
  return {
    turns: turns.length, cost, unpriced: turns.length - priced.length, perTurn: priced.length ? cost / priced.length : null,
    inputTokens: sum((t) => t.inputTokens), outputTokens: sum((t) => t.outputTokens), cachedTokens: sum((t) => t.cachedTokens),
    toolCalls: tools.length, toolErrors: tools.filter((x) => x.ok === false).length,
    p50ms: percentile(turns.flatMap((t) => (t.ms === null ? [] : [t.ms])), 50),
    ms: first && last ? Date.parse(last) - Date.parse(first) : 0,
    compactions: turns.filter((t) => t.compacted).length,
  };
}

/** The session's metrics (cost, tokens, and the agent's behaviour), refreshed while it runs. */
export function SessionMetrics({ sessionId, refresh = 0, className }: { sessionId: string; title?: string; refresh?: number; className?: string }) {
  const trace = useTrace(sessionId, refresh);
  if (!trace) return <Skeleton className={cn('h-40 rounded-2xl', className)} />;
  const m = sessionTotals(trace.turns);
  const tiles: [string, string, string?][] = [
    ['Cost', usd(m.cost), m.unpriced ? `${m.unpriced} turns unpriced` : undefined],
    ['Turns', String(m.turns), m.compactions ? `${m.compactions} compactions` : 'model calls'],
    ['Avg cost / turn', usd(m.perTurn)],
    ['Tokens', tok(m.inputTokens + m.outputTokens), `${tok(m.inputTokens)} in · ${tok(m.outputTokens)} out`],
    ['Cached input', pct(m.cachedTokens, m.inputTokens), `${tok(m.cachedTokens)} tokens`],
    ['Tool calls', String(m.toolCalls), m.toolErrors ? `${m.toolErrors} failed (${pct(m.toolErrors, m.toolCalls)})` : 'none failed'],
    ['Median turn', secs(m.p50ms)],
    ['Duration', m.ms ? span(m.ms) : '—', 'first to last turn'],
  ];
  return (
    <section aria-label="Session metrics" className={cn('grid min-w-0 gap-3 [&_*]:min-w-0', className)}>
      <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
        {tiles.map(([label, value, sub]) => (
          <div key={label} className="grid min-w-0 gap-0.5 rounded-xl border bg-background p-3">
            <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
            <span className="font-display text-lg font-bold leading-tight">{value}</span>
            {sub && <span className="truncate text-[11px] text-muted-foreground">{sub}</span>}
          </div>
        ))}
      </div>
      {trace.agent && <AgentPanel a={trace.agent} />}
      <Button variant="outline" size="sm" className="justify-self-start" asChild><Link href={`/s/${sessionId}/trace`}><BarChart3 />Agent trace, step by step</Link></Button>
    </section>
  );
}
