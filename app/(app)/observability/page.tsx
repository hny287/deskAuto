'use client';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from 'recharts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { PageHeader, isAdmin, useMe } from '@/components/desk/top-bar';
import { api } from '@/lib/client';
import type { Turn } from '@/lib/observe';
import { cn } from '@/lib/utils';

type T = { cost: number; unpriced: number; inputTokens: number; outputTokens: number; cachedTokens: number; turns: number; toolCalls: number; toolErrors: number; p50ms: number | null; p95ms: number | null };
type Data = {
  rangeDays: number; team: boolean;
  total: T & { sessions: number };
  days: (T & { day: string })[];
  models: (T & { model: string })[];
  people: (T & { person: string })[];
  tools: { name: string; calls: number; errors: number }[];
  sessions: { sessionId: string; title: string; userName?: string; totals: T }[];
};

const usd = (n: number | null | undefined) => (n == null ? '—' : n === 0 ? '$0' : n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`);
const tok = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k` : String(n));
const secs = (ms: number | null | undefined) => (ms == null ? '—' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
const shortDay = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

const costChart = { cost: { label: 'Cost (USD)', color: 'var(--chart-1)' } } satisfies ChartConfig;
const tokenChart = {
  fresh: { label: 'Input', color: 'var(--chart-1)' },
  cached: { label: 'Cached input', color: 'var(--chart-3)' },
  output: { label: 'Output', color: 'var(--chart-2)' },
} satisfies ChartConfig;
const contextChart = { input: { label: 'Context sent (input tokens)', color: 'var(--chart-1)' } } satisfies ChartConfig;

function Tile({ label, value, sub }: { label: string; value: string; sub?: React.ReactNode }) {
  return (
    <div className="grid gap-1 rounded-2xl border bg-card p-4">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className="font-display text-[26px] font-bold leading-none tracking-tight">{value}</span>
      {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
    </div>
  );
}

function Panel({ title, children, action, className }: { title: string; children: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <section className={cn('flex min-w-0 flex-col gap-3 rounded-2xl border bg-card p-4', className)}>
      <div className="flex items-center gap-2"><h2 className="text-base font-bold">{title}</h2>{action && <div className="ml-auto">{action}</div>}</div>
      {children}
    </section>
  );
}

/** One session, turn by turn: what went in, what came out, cost, time and tools; compactions marked. */
function TurnsSheet({ id, title, onClose }: { id: string | null; title: string; onClose: () => void }) {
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

export default function ObservabilityPage() {
  const me = useMe();
  const [days, setDays] = useState('30');
  const [team, setTeam] = useState(false);
  const [data, setData] = useState<Data | null>(null);
  const [tables, setTables] = useState({ cost: false, tokens: false });
  const [open, setOpen] = useState<{ id: string; title: string } | null>(null);
  useEffect(() => {
    setData(null);
    api<Data>(`/api/observability?days=${days}${team ? '&team=1' : ''}`).then(setData, (e) => toast.error(e.message));
  }, [days, team]);

  const t = data?.total;
  const series = (data?.days ?? []).map((d) => ({ day: d.day, cost: Number(d.cost.toFixed(6)), fresh: d.inputTokens - d.cachedTokens, cached: d.cachedTokens, output: d.outputTokens }));
  const maxModel = Math.max(0.000001, ...(data?.models ?? []).map((m) => m.cost));
  const tableToggle = (k: 'cost' | 'tokens') => (
    <Button size="xs" variant="ghost" onClick={() => setTables((x) => ({ ...x, [k]: !x[k] }))}>{tables[k] ? 'Show as chart' : 'Show as table'}</Button>
  );

  return (
    <main className="flex flex-col gap-5 px-4 py-6 md:px-7">
      <PageHeader title="Observability" description="What the agents cost, how many tokens they use, how fast they answer, and what every turn did.">
        {isAdmin(me) && (
          <ToggleGroup type="single" variant="outline" size="sm" value={team ? 'team' : 'me'} onValueChange={(v) => v && setTeam(v === 'team')}>
            <ToggleGroupItem value="me">My sessions</ToggleGroupItem><ToggleGroupItem value="team">Whole team</ToggleGroupItem>
          </ToggleGroup>
        )}
        <ToggleGroup type="single" variant="outline" size="sm" value={days} onValueChange={(v) => v && setDays(v)} aria-label="Time range">
          <ToggleGroupItem value="1">24 h</ToggleGroupItem><ToggleGroupItem value="7">7 days</ToggleGroupItem>
          <ToggleGroupItem value="30">30 days</ToggleGroupItem><ToggleGroupItem value="90">90 days</ToggleGroupItem>
        </ToggleGroup>
      </PageHeader>

      {!data || !t ? <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div> : (<>
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Tile label="Cost" value={usd(t.cost)} sub={t.unpriced ? `${t.unpriced} turns without a price` : `${t.turns ? usd(t.cost / t.turns) : '—'} per turn`} />
          <Tile label="Tokens" value={tok(t.inputTokens + t.outputTokens)} sub={`${tok(t.inputTokens)} in · ${tok(t.outputTokens)} out`} />
          <Tile label="Cached input" value={pct(t.cachedTokens, t.inputTokens)} sub={`${tok(t.cachedTokens)} tokens read from cache`} />
          <Tile label="Turns (model calls)" value={t.turns.toLocaleString()} sub={`in ${t.sessions} sessions`} />
          <Tile label="Tool calls" value={t.toolCalls.toLocaleString()} sub={`${pct(t.toolErrors, t.toolCalls)} failed`} />
          <Tile label="Turn time" value={secs(t.p50ms)} sub={`median · p95 ${secs(t.p95ms)}`} />
        </div>

        <div className="grid gap-4 xl:grid-cols-2">
          <Panel title="Cost per day" action={tableToggle('cost')}>
            {tables.cost ? (
              <Table><TableHeader><TableRow><TableHead>Day</TableHead><TableHead className="text-right">Cost</TableHead><TableHead className="text-right">Turns</TableHead></TableRow></TableHeader>
                <TableBody>{data.days.map((d) => <TableRow key={d.day}><TableCell>{shortDay(d.day)}</TableCell><TableCell className="text-right font-mono">{usd(d.cost)}</TableCell><TableCell className="text-right font-mono">{d.turns}</TableCell></TableRow>)}</TableBody></Table>
            ) : (
              <ChartContainer config={costChart} className="aspect-auto h-64 w-full">
                <BarChart data={series} margin={{ left: 4, right: 8, top: 8 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} tickFormatter={shortDay} minTickGap={24} />
                  <YAxis tickLine={false} axisLine={false} width={52} tickFormatter={(v) => usd(Number(v))} />
                  <ChartTooltip cursor={{ fill: 'var(--muted)' }} content={<ChartTooltipContent labelFormatter={(d) => shortDay(String(d))} formatter={(v) => <span className="font-mono">{usd(Number(v))}</span>} />} />
                  <Bar dataKey="cost" fill="var(--color-cost)" radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ChartContainer>
            )}
          </Panel>
          <Panel title="Tokens per day" action={tableToggle('tokens')}>
            {tables.tokens ? (
              <Table><TableHeader><TableRow><TableHead>Day</TableHead><TableHead className="text-right">Input</TableHead><TableHead className="text-right">Cached</TableHead><TableHead className="text-right">Output</TableHead></TableRow></TableHeader>
                <TableBody>{series.map((d) => <TableRow key={d.day}><TableCell>{shortDay(d.day)}</TableCell><TableCell className="text-right font-mono">{tok(d.fresh)}</TableCell><TableCell className="text-right font-mono">{tok(d.cached)}</TableCell><TableCell className="text-right font-mono">{tok(d.output)}</TableCell></TableRow>)}</TableBody></Table>
            ) : (
              <ChartContainer config={tokenChart} className="aspect-auto h-64 w-full">
                <BarChart data={series} margin={{ left: 4, right: 8, top: 8 }}>
                  <CartesianGrid vertical={false} />
                  <XAxis dataKey="day" tickLine={false} axisLine={false} tickMargin={8} tickFormatter={shortDay} minTickGap={24} />
                  <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={tok} />
                  <ChartTooltip cursor={{ fill: 'var(--muted)' }} content={<ChartTooltipContent labelFormatter={(d) => shortDay(String(d))} formatter={(v, name) => <span className="flex w-full justify-between gap-3"><span className="text-muted-foreground">{tokenChart[name as keyof typeof tokenChart]?.label}</span><span className="font-mono">{tok(Number(v))}</span></span>} />} />
                  <ChartLegend content={<ChartLegendContent />} />
                  {/* 2px card-coloured stroke keeps a gap between stacked segments */}
                  <Bar dataKey="fresh" stackId="t" fill="var(--color-fresh)" stroke="var(--card)" strokeWidth={2} maxBarSize={28} />
                  <Bar dataKey="cached" stackId="t" fill="var(--color-cached)" stroke="var(--card)" strokeWidth={2} maxBarSize={28} />
                  <Bar dataKey="output" stackId="t" fill="var(--color-output)" stroke="var(--card)" strokeWidth={2} radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ChartContainer>
            )}
          </Panel>
        </div>

        <div className="grid gap-4 xl:grid-cols-3">
          <Panel title="Cost by model">
            {data.models.length ? (
              <ol className="grid gap-3">
                {data.models.map((m) => (
                  <li key={m.model} className="grid gap-1">
                    <span className="flex items-baseline gap-2 text-sm"><span className="truncate font-mono">{m.model}</span><span className="ml-auto font-mono">{usd(m.cost)}</span></span>
                    <span className="h-2 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-chart-1" style={{ width: `${Math.max(2, (m.cost / maxModel) * 100)}%` }} /></span>
                    <span className="text-xs text-muted-foreground">{m.turns} turns · {tok(m.inputTokens)} in · {tok(m.outputTokens)} out · median {secs(m.p50ms)}</span>
                  </li>
                ))}
              </ol>
            ) : <p className="text-sm text-muted-foreground">No model calls in this range.</p>}
          </Panel>
          <Panel title="Tools">
            <Table>
              <TableHeader><TableRow className="hover:bg-transparent"><TableHead>Tool</TableHead><TableHead className="text-right">Calls</TableHead><TableHead className="text-right">Failed</TableHead></TableRow></TableHeader>
              <TableBody>
                {data.tools.slice(0, 12).map((x) => (
                  <TableRow key={x.name}><TableCell className="font-mono text-[13px]">{x.name}</TableCell><TableCell className="text-right font-mono">{x.calls}</TableCell>
                    <TableCell className={cn('text-right font-mono', x.errors && 'text-destructive')}>{x.errors ? `${x.errors} (${pct(x.errors, x.calls)})` : '—'}</TableCell></TableRow>
                ))}
                {!data.tools.length && <TableRow><TableCell colSpan={3} className="text-muted-foreground">No tool calls in this range.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </Panel>
          {data.team ? (
            <Panel title="People">
              <Table>
                <TableHeader><TableRow className="hover:bg-transparent"><TableHead>Person</TableHead><TableHead className="text-right">Turns</TableHead><TableHead className="text-right">Cost</TableHead></TableRow></TableHeader>
                <TableBody>{data.people.map((p) => <TableRow key={p.person}><TableCell>{p.person}</TableCell><TableCell className="text-right font-mono">{p.turns}</TableCell><TableCell className="text-right font-mono">{usd(p.cost)}</TableCell></TableRow>)}</TableBody>
              </Table>
            </Panel>
          ) : (
            <Panel title="How this is counted">
              <ul className="grid gap-2 text-[13px] leading-relaxed text-muted-foreground">
                <li>A turn is one call to the agent&apos;s model, with the tools it then ran.</li>
                <li>Cost uses the model&apos;s list price per million tokens, or your own prices on the Models page. Cached input is billed at the cached rate.</li>
                <li>Turn time runs from the end of one call to the end of the next, so it includes the tools in between.</li>
                <li>The memory model&apos;s compaction calls are not included yet.</li>
              </ul>
            </Panel>
          )}
        </div>

        <Panel title="Sessions" action={<span className="text-xs text-muted-foreground">Most expensive first. Open one to see it turn by turn.</span>}>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow className="hover:bg-transparent">
                <TableHead>Session</TableHead>{data.team && <TableHead>Person</TableHead>}<TableHead className="text-right">Turns</TableHead><TableHead className="text-right">Tokens</TableHead>
                <TableHead className="text-right">Cost</TableHead><TableHead className="text-right">Median turn</TableHead><TableHead className="text-right">Tool failures</TableHead><TableHead><span className="sr-only">Open</span></TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {data.sessions.slice(0, 50).map((s) => (
                  <TableRow key={s.sessionId}>
                    <TableCell className="max-w-80 truncate font-medium">{s.title}</TableCell>
                    {data.team && <TableCell className="text-muted-foreground">{s.userName}</TableCell>}
                    <TableCell className="text-right font-mono">{s.totals.turns}</TableCell>
                    <TableCell className="text-right font-mono">{tok(s.totals.inputTokens + s.totals.outputTokens)}</TableCell>
                    <TableCell className="text-right font-mono">{usd(s.totals.cost)}</TableCell>
                    <TableCell className="text-right font-mono text-muted-foreground">{secs(s.totals.p50ms)}</TableCell>
                    <TableCell className={cn('text-right font-mono', s.totals.toolErrors && 'text-destructive')}>{s.totals.toolErrors || '—'}</TableCell>
                    <TableCell className="text-right"><Button size="sm" variant="outline" onClick={() => setOpen({ id: s.sessionId, title: s.title })}>Turns</Button></TableCell>
                  </TableRow>
                ))}
                {!data.sessions.length && <TableRow><TableCell colSpan={8} className="py-8 text-center text-muted-foreground">No model calls in this range yet.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </div>
        </Panel>
      </>)}
      <TurnsSheet id={open?.id ?? null} title={open?.title ?? ''} onClose={() => setOpen(null)} />
    </main>
  );
}
