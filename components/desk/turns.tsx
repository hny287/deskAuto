'use client';
/** A session's numbers: cost, turns and tokens, and the turn-by-turn view. Shared by Observability and the session pages. */
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { BarChart3 } from 'lucide-react';
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from 'recharts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/client';
import type { Turn } from '@/lib/observe';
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

/** One session, turn by turn: what went in, what came out, cost, time and tools; compactions marked. */
export function TurnsSheet({ id, title, onClose }: { id: string | null; title: string; onClose: () => void }) {
  const [turns, setTurns] = useState<Turn[] | null>(null);
  useEffect(() => { setTurns(null); if (id) api<{ turns: Turn[] }>(`/api/observability/sessions/${id}`).then((r) => setTurns(r.turns), (e) => toast.error(e.message)); }, [id]);
  const data = (turns ?? []).map((t) => ({ n: t.n, input: t.inputTokens }));
  const compactions = (turns ?? []).filter((t) => t.compacted);
  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-4xl">
        <SheetHeader>
          <SheetTitle className="font-display text-xl">{title}</SheetTitle>
          <SheetDescription>Every model call (turn): the context it was sent, what it produced, its cost and time, and the tools it ran.</SheetDescription>
        </SheetHeader>
        <div className="grid gap-4 px-4 pb-6">
          {!turns ? <Skeleton className="h-64 rounded-2xl" /> : (<>
            <Panel title="Context per turn">
              <ChartContainer config={contextChart} className="aspect-auto h-56 w-full">
                <LineChart data={data} margin={{ left: 4, right: 12, top: 8 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="n" tickLine={false} axisLine={false} tickMargin={8} />
                  <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={tok} />
                  <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, p) => `Turn ${p?.[0]?.payload?.n}`} />} />
                  {compactions.map((t) => <ReferenceLine key={t.n} x={t.n} stroke="var(--memory)" strokeDasharray="4 4" />)}
                  <Line dataKey="input" stroke="var(--color-input)" strokeWidth={2} dot={false} />
                </LineChart>
              </ChartContainer>
              <p className="text-xs text-muted-foreground">Dashed lines: memory compaction folded older steps, so later turns send less context.</p>
            </Panel>
            <div className="overflow-x-auto rounded-2xl border bg-card">
              <Table>
                <TableHeader><TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">#</TableHead><TableHead>Model</TableHead><TableHead className="text-right">In</TableHead><TableHead className="text-right">Cached</TableHead>
                  <TableHead className="text-right">Out</TableHead><TableHead className="text-right">Cost</TableHead><TableHead className="text-right">Time</TableHead><TableHead className="pr-4">Tools</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {turns.map((t) => (
                    <TableRow key={t.n} className="align-top">
                      <TableCell className="pl-4 font-mono">{t.n}{t.compacted && <Badge variant="secondary" className="ml-1.5 text-memory">compacted</Badge>}</TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">{t.model?.split(':').pop() ?? '—'}</TableCell>
                      <TableCell className="text-right font-mono">{tok(t.inputTokens)}</TableCell>
                      <TableCell className="text-right font-mono text-muted-foreground">{t.cachedTokens ? tok(t.cachedTokens) : '—'}</TableCell>
                      <TableCell className="text-right font-mono">{tok(t.outputTokens)}</TableCell>
                      <TableCell className="text-right font-mono">{usd(t.cost)}</TableCell>
                      <TableCell className="text-right font-mono text-muted-foreground">{secs(t.ms)}</TableCell>
                      <TableCell className="max-w-72 pr-4">
                        <span className="flex flex-wrap gap-1">
                          {t.tools.map((x, i) => <span key={i} className={cn('rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px]', x.ok === false && 'bg-destructive/15 text-destructive')}>{x.name}{x.ok === false ? ' ✕' : ''}</span>)}
                          {!t.tools.length && t.text && <span className="line-clamp-2 text-xs text-muted-foreground">“{t.text}”</span>}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))}
                  {!turns.length && <TableRow><TableCell colSpan={8} className="py-8 text-center text-muted-foreground">No model calls recorded for this session.</TableCell></TableRow>}
                </TableBody>
              </Table>
            </div>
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

const span = (ms: number) => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${(ms / 3_600_000).toFixed(1)} h`);

/** The session's metrics, refreshed while it runs (refresh changes as events arrive). */
export function SessionMetrics({ sessionId, title, refresh = 0, className }: { sessionId: string; title: string; refresh?: number; className?: string }) {
  const [turns, setTurns] = useState<Turn[] | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => api<{ turns: Turn[] }>(`/api/observability/sessions/${sessionId}`).then((r) => setTurns(r.turns), () => setTurns([])), turns ? 1500 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, refresh]);
  if (!turns) return <Skeleton className={cn('h-40 rounded-2xl', className)} />;
  const m = sessionTotals(turns);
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
      {turns.length > 1 && (
        <ChartContainer config={contextChart} className="aspect-auto h-24 w-full">
          <LineChart data={turns.map((t) => ({ n: t.n, input: t.inputTokens }))} margin={{ left: 0, right: 4, top: 4, bottom: 0 }}>
            <XAxis dataKey="n" hide />
            <YAxis hide />
            <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, p) => `Turn ${p?.[0]?.payload?.n}`} />} />
            {turns.filter((t) => t.compacted).map((t) => <ReferenceLine key={t.n} x={t.n} stroke="var(--memory)" strokeDasharray="4 4" />)}
            <Line dataKey="input" stroke="var(--color-input)" strokeWidth={2} dot={false} />
          </LineChart>
        </ChartContainer>
      )}
      <Button variant="outline" size="sm" className="justify-self-start" onClick={() => setOpen(true)}><BarChart3 />Turn by turn</Button>
      <TurnsSheet id={open ? sessionId : null} title={title} onClose={() => setOpen(false)} />
    </section>
  );
}
