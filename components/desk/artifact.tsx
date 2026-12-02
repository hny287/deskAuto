'use client';
import { Bar, BarChart, CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts';
import { CheckSquare2, ExternalLink, FileText, Square } from 'lucide-react';
import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Artifact, type ArtifactBlock } from '@/lib/artifact';
import { cn } from '@/lib/utils';
import { Markdown } from './markdown';

const SERIES = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)'];

function ChartBlock({ b }: { b: Extract<ArtifactBlock, { type: 'chart' }> }) {
  const keys = b.series.map((_, i) => `s${i}`);
  const config = Object.fromEntries(b.series.map((s, i) => [keys[i], { label: s.name, color: SERIES[i] }])) satisfies ChartConfig;
  const data = b.labels.map((label, i) => ({ label, ...Object.fromEntries(b.series.map((s, j) => [keys[j], s.values[i] ?? null])) }));
  const fmt = (v: unknown) => `${b.unit && b.unit.length <= 2 ? b.unit : ''}${Number(v).toLocaleString()}${b.unit && b.unit.length > 2 ? ` ${b.unit}` : ''}`;
  const axes = (<>
    <CartesianGrid vertical={false} />
    <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} />
    <YAxis tickLine={false} axisLine={false} width={48} tickFormatter={(v) => Number(v).toLocaleString()} />
    <ChartTooltip content={<ChartTooltipContent formatter={(v, name) => <span className="flex w-full justify-between gap-3"><span className="text-muted-foreground">{config[name as string]?.label}</span><span className="font-mono">{fmt(v)}</span></span>} />} />
    {b.series.length > 1 && <ChartLegend content={<ChartLegendContent />} />}
  </>);
  return (
    <figure className="grid gap-2">
      {b.title && <figcaption className="text-sm font-semibold">{b.title}</figcaption>}
      <ChartContainer config={config} className="aspect-auto h-52 w-full">
        {b.kind === 'line' ? (
          <LineChart data={data} margin={{ left: 0, right: 8, top: 8 }}>{axes}{keys.map((k) => <Line key={k} dataKey={k} stroke={`var(--color-${k})`} strokeWidth={2} dot={false} />)}</LineChart>
        ) : (
          <BarChart data={data} margin={{ left: 0, right: 8, top: 8 }}>{axes}{keys.map((k) => <Bar key={k} dataKey={k} fill={`var(--color-${k})`} radius={[4, 4, 0, 0]} maxBarSize={32} />)}</BarChart>
        )}
      </ChartContainer>
    </figure>
  );
}

function BlockView({ b }: { b: ArtifactBlock }) {
  switch (b.type) {
    case 'markdown':
      return <Markdown text={b.text} />;
    case 'stats':
      return (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {b.items.map((s, i) => (
            <div key={i} className="grid gap-0.5 rounded-xl border bg-background p-3">
              <span className="text-xs text-muted-foreground">{s.label}</span>
              <span className="font-display text-xl font-bold leading-tight">{s.value}</span>
              {s.hint && <span className="text-xs text-muted-foreground">{s.hint}</span>}
            </div>
          ))}
        </div>
      );
    case 'table':
      return (
        <div className="overflow-x-auto rounded-xl border bg-background">
          <Table>
            {b.caption && <caption className="p-2 text-left text-xs text-muted-foreground">{b.caption}</caption>}
            <TableHeader><TableRow className="hover:bg-transparent">{b.columns.map((c, i) => <TableHead key={i}>{c}</TableHead>)}</TableRow></TableHeader>
            <TableBody>
              {b.rows.map((r, i) => (
                <TableRow key={i}>{b.columns.map((_, j) => {
                  const v = r[j];
                  return <TableCell key={j} className={cn(typeof v === 'number' && 'text-right font-mono')}>{v === null || v === undefined ? '—' : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : typeof v === 'number' ? v.toLocaleString() : v}</TableCell>;
                })}</TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      );
    case 'chart':
      return <ChartBlock b={b} />;
    case 'cards':
      return (
        <div className="grid gap-2 sm:grid-cols-2">
          {b.items.map((c, i) => {
            const body = (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {c.image && <img src={c.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-video w-full rounded-lg bg-muted object-cover" />}
                <span className="flex items-start gap-2">
                  <span className="min-w-0 flex-1 font-semibold leading-snug">{c.title}</span>
                  {c.badge && <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-semibold text-primary">{c.badge}</span>}
                </span>
                {c.subtitle && <span className="text-sm text-muted-foreground">{c.subtitle}</span>}
                {c.body && <span className="text-sm leading-relaxed">{c.body}</span>}
                {c.url && <span className="flex items-center gap-1 text-xs text-primary"><ExternalLink className="size-3" />{new URL(c.url).hostname}</span>}
              </>
            );
            return c.url
              ? <a key={i} href={c.url} target="_blank" rel="noreferrer noopener" className="grid gap-1.5 rounded-xl border bg-background p-3 transition-colors hover:border-primary/50">{body}</a>
              : <div key={i} className="grid gap-1.5 rounded-xl border bg-background p-3">{body}</div>;
          })}
        </div>
      );
    case 'checklist':
      return (
        <ul className="grid gap-1.5">
          {b.items.map((t, i) => (
            <li key={i} className={cn('flex items-start gap-2 text-sm', t.done && 'text-muted-foreground')}>
              {t.done ? <CheckSquare2 className="mt-0.5 size-4 shrink-0 text-primary" /> : <Square className="mt-0.5 size-4 shrink-0" />}
              <span className={cn(t.done && 'line-through decoration-muted-foreground/50')}>{t.text}</span>
            </li>
          ))}
        </ul>
      );
    case 'links':
      return (
        <ul className="grid gap-1.5">
          {b.items.map((l, i) => (
            <li key={i}><a href={l.url} target="_blank" rel="noreferrer noopener" className="group grid rounded-lg px-2 py-1.5 hover:bg-muted">
              <span className="flex items-center gap-1.5 text-sm font-medium text-primary group-hover:underline"><ExternalLink className="size-3.5" />{l.title}</span>
              <span className="truncate text-xs text-muted-foreground">{l.note ?? new URL(l.url).hostname}</span>
            </a></li>
          ))}
        </ul>
      );
    case 'files':
      return (
        <ul className="grid gap-1">
          {b.items.map((f, i) => (
            <li key={i} className="flex items-start gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-muted">
              <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span className="grid min-w-0"><span className="truncate font-mono text-xs">{f.path}</span>{f.note && <span className="text-xs text-muted-foreground">{f.note}</span>}</span>
            </li>
          ))}
        </ul>
      );
  }
}

/** An artifact the agent presented. Anything that does not match the vocabulary is not drawn. */
export function ArtifactView({ spec }: { spec: unknown }) {
  const parsed = Artifact.safeParse(spec);
  if (!parsed.success) return null;
  return (
    <section aria-label={parsed.data.title} className="grid gap-3 rounded-2xl border border-primary/25 bg-card p-3 shadow-[0_0_0_1px_var(--glow)]">
      <h3 className="font-display text-base font-bold">{parsed.data.title}</h3>
      {parsed.data.blocks.map((b, i) => <BlockView key={i} b={b} />)}
    </section>
  );
}
