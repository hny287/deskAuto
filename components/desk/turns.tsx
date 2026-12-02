'use client';
/** A session's numbers and its agent trace (thinking, actions, waits). Shared by Observability and the session pages. */
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { BarChart3, Brain, ChevronRight, Hand, Repeat } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from 'recharts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { api } from '@/lib/client';
import type { Action, AgentStats, Turn } from '@/lib/observe';
import { percentile } from '@/lib/observe';
import { cn } from '@/lib/utils';

export const usd = (n: number | null | undefined) => (n == null ? '—' : n === 0 ? '$0' : n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);
export const tok = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k` : String(n));
export const secs = (ms: number | null | undefined) => (ms == null ? '—' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
export const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');

const contextChart = { input: { label: 'Context sent (input tokens)', color: 'var(--chart-1)' } } satisfies ChartConfig;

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

function ActionRow({ a, sessionId }: { a: Action; sessionId: string }) {
  if (a.name === 'ask_user') return (
    <div className="grid gap-0.5 rounded-lg border border-needs-you/30 bg-background px-2.5 py-1.5 text-[13px]">
      <span className="flex items-center gap-1.5 text-needs-you"><Hand className="size-3.5" />Asked you{a.ms !== null && <span className="ml-auto font-mono text-[11px] text-muted-foreground">waited {span(a.ms)}</span>}</span>
      <span>{a.question ?? String((a.args as { question?: string })?.question ?? '')}</span>
      {a.answer !== undefined && <span className="text-muted-foreground">→ {a.answer}</span>}
    </div>
  );
  return (
    <Collapsible>
      <CollapsibleTrigger className="group flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left text-[13px] hover:bg-muted">
        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
        <span className={cn('font-mono', a.ok === false && 'text-destructive')}>{a.name}{a.ok === false ? ' ✕' : ''}</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{JSON.stringify(a.args)}</span>
        <span className="font-mono text-[11px] text-muted-foreground">{secs(a.ms)}</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="grid gap-2 py-1.5 pl-7">
        <pre className="max-h-40 overflow-auto rounded-lg bg-muted p-2 font-mono text-[11px] whitespace-pre-wrap">{JSON.stringify(a.args, null, 2)}</pre>
        {a.summary && <p className={cn('max-h-40 overflow-auto font-mono text-[11px] whitespace-pre-wrap', a.ok === false && 'text-destructive')}>{a.summary}</p>}
        {a.screenshotId && (
          <a href={`/api/sessions/${sessionId}/screenshots/${a.screenshotId}`} target="_blank" rel="noreferrer" className="w-fit">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/api/sessions/${sessionId}/screenshots/${a.screenshotId}`} alt="The screen after this action" className="h-28 w-auto rounded-lg border" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
          </a>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

function TurnCard({ t, sessionId }: { t: Turn; sessionId: string }) {
  return (
    <article className="grid gap-2 rounded-2xl border bg-card p-3">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="font-display text-sm font-bold text-foreground">Turn {t.n}</span>
        {t.compacted && <Badge variant="secondary" className="text-memory">memory compacted {t.compacted.before}→{t.compacted.after}</Badge>}
        <span className="font-mono">{new Date(t.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
        <span className="ml-auto flex flex-wrap gap-x-3 font-mono">
          <span title="Model time">think {secs(t.modelMs)}</span>
          {t.toolMs > 0 && <span title="Tool time">do {secs(t.toolMs)}</span>}
          {t.waitMs > 0 && <span className="text-needs-you" title="Waiting on you">wait {span(t.waitMs)}</span>}
          <span>{tok(t.inputTokens)} in · {tok(t.outputTokens)} out</span>
          <span className="text-foreground">{usd(t.cost)}</span>
        </span>
      </header>
      {t.thinking && (
        <Collapsible defaultOpen={t.thinking.length < 400}>
          <CollapsibleTrigger className="group flex items-center gap-1.5 text-xs font-medium text-memory">
            <Brain className="size-3.5" />Thinking<ChevronRight className="size-3 transition-transform group-data-[state=open]:rotate-90" />
          </CollapsibleTrigger>
          <CollapsibleContent><p className="mt-1 border-l-2 border-memory/40 pl-3 text-[13px] leading-relaxed whitespace-pre-wrap text-muted-foreground italic">{t.thinking}</p></CollapsibleContent>
        </Collapsible>
      )}
      {t.text && <p className="text-[13px] leading-relaxed"><span className="text-muted-foreground">Said: </span>{t.text}</p>}
      {t.actions.length > 0 && <div className="grid gap-0.5">{t.actions.map((a) => <ActionRow key={a.callId} a={a} sessionId={sessionId} />)}</div>}
    </article>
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
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tiles.map(([label, value, sub]) => (
          <div key={label} className="grid gap-0.5 rounded-xl border bg-background p-3">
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

/** One session's trace: every turn with what it thought, said and did, and the agent's behaviour overall. */
export function TurnsSheet({ id, title, onClose }: { id: string | null; title: string; onClose: () => void }) {
  const trace = useTrace(id);
  const turns = trace?.turns ?? [];
  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-4xl">
        <SheetHeader>
          <SheetTitle className="font-display text-xl">{title}</SheetTitle>
          <SheetDescription>The agent’s trace: for every model call, what it thought, said and did, how long each part took and what it cost.</SheetDescription>
        </SheetHeader>
        <div className="grid gap-3 px-4 pb-6">
          {!trace ? <Skeleton className="h-64 rounded-2xl" /> : (<>
            {trace.agent && <Panel title="Agent"><AgentPanel a={trace.agent} /></Panel>}
            {turns.length > 1 && (
              <Panel title="Context per turn">
                <ChartContainer config={contextChart} className="aspect-auto h-40 w-full">
                  <LineChart data={turns.map((t) => ({ n: t.n, input: t.inputTokens }))} margin={{ left: 4, right: 12, top: 8 }}>
                    <CartesianGrid vertical={false} />
                    <XAxis dataKey="n" tickLine={false} axisLine={false} tickMargin={8} />
                    <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={tok} />
                    <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, p) => `Turn ${p?.[0]?.payload?.n}`} />} />
                    {turns.filter((t) => t.compacted).map((t) => <ReferenceLine key={t.n} x={t.n} stroke="var(--memory)" strokeDasharray="4 4" />)}
                    <Line dataKey="input" stroke="var(--color-input)" strokeWidth={2} dot={false} />
                  </LineChart>
                </ChartContainer>
              </Panel>
            )}
            {turns.map((t) => <TurnCard key={t.n} t={t} sessionId={id!} />)}
            {!turns.length && <p className="py-8 text-center text-muted-foreground">No model calls recorded for this session.</p>}
            {turns.length > 0 && !turns.some((t) => t.thinking) && <p className="text-xs text-muted-foreground">No thinking recorded: sessions before thinking capture was turned on, or a model that does not share its reasoning.</p>}
          </>)}
        </div>
      </SheetContent>
    </Sheet>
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
export function SessionMetrics({ sessionId, title, refresh = 0, className }: { sessionId: string; title: string; refresh?: number; className?: string }) {
  const trace = useTrace(sessionId, refresh);
  const [open, setOpen] = useState(false);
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
    <section aria-label="Session metrics" className={cn('grid gap-3', className)}>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {tiles.map(([label, value, sub]) => (
          <div key={label} className="grid gap-0.5 rounded-xl border bg-background p-3">
            <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
            <span className="font-display text-lg font-bold leading-tight">{value}</span>
            {sub && <span className="truncate text-[11px] text-muted-foreground">{sub}</span>}
          </div>
        ))}
      </div>
      {trace.agent && <AgentPanel a={trace.agent} />}
      <Button variant="outline" size="sm" className="justify-self-start" onClick={() => setOpen(true)}><BarChart3 />Agent trace, turn by turn</Button>
      <TurnsSheet id={open ? sessionId : null} title={title} onClose={() => setOpen(false)} />
    </section>
  );
}
