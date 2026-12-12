'use client';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from 'recharts';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { BACKENDS, TASKS, type Backend } from '@/lib/benchmarks';

const METRICS = { seconds: 'Time (seconds)', tokens: 'Tokens', steps: 'Steps' } as const;
type Metric = keyof typeof METRICS;
const config = { playwright: { label: BACKENDS.playwright.label, color: BACKENDS.playwright.color }, browseruse: { label: BACKENDS.browseruse.label, color: BACKENDS.browseruse.color } } satisfies ChartConfig;
const short = (m: Metric, v: number) => (m === 'tokens' ? (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : `${Math.round(v / 1000)}k`) : String(v));

/** Per task, both backends side by side; a faded bar is a strict fail. */
export function BenchmarkChart() {
  const [metric, setMetric] = useState<Metric>('seconds');
  const data = TASKS.map((t) => ({ site: t.site, playwright: t.playwright[metric], browseruse: t.browseruse[metric], pwFail: !t.playwright.strict, buFail: !t.browseruse.strict }));
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
          {(Object.keys(BACKENDS) as Backend[]).map((b) => <span key={b} className="flex items-center gap-2"><span className="size-2.5 rounded-sm" style={{ background: BACKENDS[b].color }} />{BACKENDS[b].label}</span>)}
          <span>Faded bar: strict fail</span>
        </div>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">Show
          <select value={metric} onChange={(e) => setMetric(e.target.value as Metric)} className="h-9 rounded-md border bg-card px-3 text-sm text-foreground">
            {(Object.keys(METRICS) as Metric[]).map((m) => <option key={m} value={m}>{METRICS[m]}</option>)}
          </select>
        </label>
      </div>
      <ChartContainer config={config} className="aspect-auto h-[640px] w-full">
        <BarChart data={data} layout="vertical" margin={{ left: 8, right: 16, top: 4, bottom: 4 }} barCategoryGap={6} barGap={2}>
          <CartesianGrid horizontal={false} />
          <XAxis type="number" tickLine={false} axisLine={false} tickFormatter={(v) => short(metric, Number(v))} />
          <YAxis type="category" dataKey="site" tickLine={false} axisLine={false} width={150} />
          <ChartTooltip cursor={{ fillOpacity: 0.06 }} content={<ChartTooltipContent formatter={(v, name) => <span className="flex w-full justify-between gap-4"><span className="text-muted-foreground">{config[name as Backend].label}</span><span className="font-mono">{Number(v).toLocaleString('en')}{metric === 'seconds' ? ' s' : ''}</span></span>} />} />
          <Bar dataKey="playwright" fill="var(--color-playwright)" radius={[0, 3, 3, 0]}>
            {data.map((d) => <Cell key={d.site} fillOpacity={d.pwFail ? 0.35 : 1} />)}
          </Bar>
          <Bar dataKey="browseruse" fill="var(--color-browseruse)" radius={[0, 3, 3, 0]}>
            {data.map((d) => <Cell key={d.site} fillOpacity={d.buFail ? 0.35 : 1} />)}
          </Bar>
        </BarChart>
      </ChartContainer>
    </div>
  );
}
