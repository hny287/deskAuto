'use client';
import { use, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { AlertTriangle, ArrowLeft, Brain, Hand, Sparkles, Wrench } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Markdown } from '@/components/desk/markdown';
import { TimeSplit, pct, secs, tok, usd } from '@/components/desk/turns';
import { api } from '@/lib/client';
import type { SessionTraceView, TraceRun, TraceStep, TraceTool } from '@/lib/trace';
import { cn } from '@/lib/utils';

type Data = { title: string; trace: SessionTraceView };
const OUTCOME: Record<TraceRun['outcome'], string> = { finished: 'text-primary', stopped: 'text-muted-foreground', failed: 'text-destructive', limit: 'text-needs-you', running: 'text-info' };
const span = (ms: number | null) => (ms == null ? '—' : ms < 60_000 ? secs(ms) : ms < 3_600_000 ? `${(ms / 60_000).toFixed(1)} min` : `${(ms / 3_600_000).toFixed(1)} h`);
const json = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v, null, 2));
const short = (v: unknown) => { const s = typeof v === 'string' ? v : JSON.stringify(v ?? ''); return s === '{}' || s === '""' ? '' : s; };

/** A bar on the run's time axis. */
function Bar({ start, ms, total, tone }: { start: number | null; ms: number | null; total: number; tone: string }) {
  if (start === null || !total) return <div className="h-1.5 rounded-full bg-muted" />;
  const left = Math.min(100, (start / total) * 100);
  const width = Math.max(0.8, Math.min(100 - left, ((ms ?? total - start) / total) * 100));
  return (
    <div className="relative h-1.5 rounded-full bg-muted">
      <span className="absolute inset-y-0 rounded-full" style={{ left: `${left}%`, width: `${width}%`, background: tone }} />
    </div>
  );
}

const toolTone = (x: TraceTool) => (x.ok === false ? 'var(--destructive)' : x.wait ? 'var(--needs-you)' : 'var(--chart-3)');

type Sel = { step: number; tool?: string };

function Row({ icon, title, sub, bar, ms, tokens, active, onClick, nested, tone }: {
  icon: React.ReactNode; title: React.ReactNode; sub?: string; bar: React.ReactNode; ms: number | null; tokens?: string; active: boolean; onClick: () => void; nested?: boolean; tone?: string;
}) {
  return (
    <button type="button" onClick={onClick} className={cn(
      'grid w-full grid-cols-[minmax(0,1fr)_minmax(120px,1.1fr)_64px_64px] items-center gap-3 rounded-xl border px-3 py-2 text-left transition-colors',
      nested ? 'ml-5 w-[calc(100%-1.25rem)] bg-background/60' : 'bg-background',
      active ? 'border-primary/60' : 'border-transparent hover:border-border',
    )}>
      <span className="flex min-w-0 items-center gap-2.5">
        <span className={cn('grid size-7 shrink-0 place-items-center rounded-lg bg-muted [&_svg]:size-3.5', tone)}>{icon}</span>
        <span className="grid min-w-0">
          <span className="truncate font-mono text-[13px]">{title}</span>
          {sub && <span className="truncate text-xs text-muted-foreground">{sub}</span>}
        </span>
      </span>
      {bar}
      <span className="text-right font-mono text-xs">{span(ms)}</span>
      <span className="text-right font-mono text-xs text-muted-foreground">{tokens ?? ''}</span>
    </button>
  );
}

function Decisions({ step, tool, sessionId }: { step: TraceStep; tool?: TraceTool; sessionId: string }) {
  return (
    <aside className="flex min-w-0 flex-col gap-4 self-start rounded-2xl border bg-card p-4 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6.5rem)] lg:overflow-y-auto">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-bold">Decisions</h2>
        <span className="font-mono text-xs text-muted-foreground">step {step.n}{step.finishReason ? ` · ${step.finishReason}` : ''}</span>
      </div>
      <section className="grid gap-1.5">
        <h3 className="flex items-center gap-1.5 font-sans text-xs font-semibold text-memory"><Brain className="size-3.5" />Thinking</h3>
        {step.thinking
          ? <p className="rounded-xl border bg-background p-3 text-[13px] leading-relaxed whitespace-pre-wrap text-muted-foreground">{step.thinking}</p>
          : <p className="text-xs text-muted-foreground">None recorded for this step (the model did not think aloud here, or the step predates thinking capture).</p>}
      </section>
      {step.text && (
        <section className="grid gap-1.5">
          <h3 className="font-sans text-xs font-semibold text-muted-foreground">Said</h3>
          <div className="rounded-xl border bg-background p-3"><Markdown text={step.text} /></div>
        </section>
      )}
      <dl className="grid grid-cols-2 gap-2 text-xs">
        {[['Model', step.model?.split(':').pop() ?? '—'], ['Model time', span(step.inferenceMs)], ['Input', `${tok(step.inputTokens)}${step.cachedTokens ? ` (${pct(step.cachedTokens, step.inputTokens)} cached)` : ''}`], ['Output', `${tok(step.outputTokens)}${step.reasoningTokens ? ` (${tok(step.reasoningTokens)} thinking)` : ''}`], ['Cost', usd(step.cost)], ['Step time', span(step.ms)]].map(([k, v]) => (
          <div key={k} className="rounded-lg bg-background px-2.5 py-1.5"><dt className="text-muted-foreground">{k}</dt><dd className="font-mono">{v}</dd></div>
        ))}
      </dl>
      {tool && (
        <section className="grid gap-2">
          <h3 className={cn('flex items-center gap-1.5 font-sans text-xs font-semibold', tool.ok === false ? 'text-destructive' : 'text-muted-foreground')}>
            <Wrench className="size-3.5" /><span className="font-mono">{tool.name}</span> · {span(tool.ms)}{tool.ok === false ? ' · failed' : ''}
          </h3>
          <div className="grid gap-1"><span className="text-[11px] text-muted-foreground">Input</span><pre className="max-h-48 overflow-auto rounded-lg bg-background p-2 font-mono text-[11px] whitespace-pre-wrap">{json(tool.args) || '—'}</pre></div>
          <div className="grid gap-1"><span className="text-[11px] text-muted-foreground">{tool.error ? 'Error' : 'Output'}</span><pre className={cn('max-h-64 overflow-auto rounded-lg bg-background p-2 font-mono text-[11px] whitespace-pre-wrap', tool.error && 'text-destructive')}>{tool.error ?? (json(tool.output) || '—')}</pre></div>
          {tool.screenshotId && (
            <a href={`/api/sessions/${sessionId}/screenshots/${tool.screenshotId}`} target="_blank" rel="noreferrer" className="w-fit">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/sessions/${sessionId}/screenshots/${tool.screenshotId}`} alt="The screen after this action" className="w-full rounded-lg border" onError={(e) => { e.currentTarget.parentElement!.style.display = 'none'; }} />
            </a>
          )}
        </section>
      )}
    </aside>
  );
}

export default function TracePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [data, setData] = useState<Data | null>(null);
  const [runIx, setRunIx] = useState(0);
  const [sel, setSel] = useState<Sel>({ step: 1 });
  useEffect(() => { api<Data>(`/api/observability/sessions/${id}`).then((d) => { setData(d); setRunIx(Math.max(0, d.trace.runs.length - 1)); }, (e) => toast.error(e.message)); }, [id]);
  const run = data?.trace.runs[runIx];
  const total = useMemo(() => {
    if (!run) return 0;
    const ends = run.steps.flatMap((s) => [s.startMs + (s.ms ?? 0), ...s.tools.map((x) => x.startMs + (x.ms ?? 0))]);
    return Math.max(run.ms ?? 0, ...ends, 1);
  }, [run]);
  const split = useMemo(() => {
    const r = { model: 0, tool: 0, wait: 0 };
    for (const s of run?.steps ?? []) { r.model += s.inferenceMs ?? 0; for (const x of s.tools) if (x.wait) r.wait += x.ms ?? 0; else r.tool += x.ms ?? 0; }
    return r;
  }, [run]);

  if (!data) return <div className="grid gap-4 px-4 py-6 md:px-7"><Skeleton className="h-32 rounded-2xl" /><Skeleton className="h-96 rounded-2xl" /></div>;
  const step = run?.steps.find((s) => s.n === sel.step) ?? run?.steps[0];
  const tool = step?.tools.find((x) => x.callId === sel.tool);
  const sum = (f: (s: TraceStep) => number) => (run?.steps ?? []).reduce((n, s) => n + f(s), 0);
  const cost = sum((s) => s.cost ?? 0), steps = run?.steps.length ?? 0;
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div className="mx-auto grid max-w-[1500px] gap-4 px-4 py-5 md:px-7">
      <nav className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
        <Link href={`/s/${id}`} className="flex items-center gap-1 hover:text-foreground"><ArrowLeft className="size-4" />Session</Link>
        <span>/</span><span className="truncate text-foreground">{data.title}</span><span>/</span><span className="text-foreground">Trace</span>
      </nav>

      <section className="grid gap-4 rounded-2xl border bg-card p-5">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-[22px] font-bold">Run {run?.n ?? '—'}</h1>
          {run && <span className={cn('rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold', OUTCOME[run.outcome])}>{run.outcome}</span>}
          {data.trace.source === 'events' && <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">approximate: recorded before tracing</span>}
          {data.trace.runs.length > 1 && (
            <ToggleGroup type="single" variant="outline" size="sm" className="ml-auto flex-wrap" value={String(runIx)} onValueChange={(v) => { if (v) { setRunIx(Number(v)); setSel({ step: 1 }); } }}>
              {data.trace.runs.map((r, i) => <ToggleGroupItem key={i} value={String(i)}>Run {r.n} <span className={cn('ml-1 text-[11px]', OUTCOME[r.outcome])}>●</span></ToggleGroupItem>)}
            </ToggleGroup>
          )}
        </div>
        {run?.task && <p className="line-clamp-2 leading-relaxed"><span className="text-muted-foreground">Task: </span>{run.task}</p>}
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ['Started', run ? new Date(run.startedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—'],
            ['Duration', span(run?.ms ?? null)],
            ['Steps', String(steps)],
            ['Tokens', `${tok(sum((s) => s.inputTokens))} in · ${tok(sum((s) => s.outputTokens))} out`],
            ['Cached input', pct(sum((s) => s.cachedTokens), sum((s) => s.inputTokens))],
            ['Cost', `${usd(cost)}${steps ? ` · ${usd(cost / steps)}/step` : ''}`],
          ].map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="truncate font-mono text-[15px]">{v}</dd></div>)}
        </dl>
        <TimeSplit model={split.model} tool={split.tool} wait={split.wait} />
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
        <section className="grid min-w-0 gap-2 rounded-2xl border bg-card p-4">
          <div className="flex items-baseline gap-2"><h2 className="text-base font-bold">Execution timeline</h2><span className="text-xs text-muted-foreground">{steps} steps · {span(run?.ms ?? null)}</span></div>
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(120px,1.1fr)_64px_64px] gap-3 px-3 pt-1 text-[11px] text-muted-foreground">
            <span>Step</span>
            <span className="relative h-4">{ticks.map((f) => <span key={f} className="absolute -translate-x-1/2 font-mono first:translate-x-0 last:-translate-x-full" style={{ left: `${f * 100}%` }}>{span(Math.round(f * total))}</span>)}</span>
            <span className="text-right">Duration</span><span className="text-right">Tokens</span>
          </div>
          {run?.steps.map((s) => (
            <div key={s.n} className="grid gap-1">
              <Row
                icon={<Sparkles />} tone="text-info" active={sel.step === s.n && !sel.tool} onClick={() => setSel({ step: s.n })}
                title={<>step {s.n}{s.thinking && <Brain className="ml-1.5 inline size-3 text-memory" />}</>}
                sub={s.text || s.tools.map((x) => x.name).join(' · ') || s.finishReason || ''}
                bar={<Bar start={s.inferenceStartMs} ms={s.inferenceMs} total={total} tone="var(--chart-1)" />}
                ms={s.inferenceMs ?? s.ms} tokens={tok(s.inputTokens + s.outputTokens)}
              />
              {s.tools.map((x) => (
                <Row key={x.callId} nested
                  icon={x.ok === false ? <AlertTriangle /> : x.wait ? <Hand /> : <Wrench />} tone={x.ok === false ? 'text-destructive' : x.wait ? 'text-needs-you' : 'text-chart-3'}
                  active={sel.step === s.n && sel.tool === x.callId} onClick={() => setSel({ step: s.n, tool: x.callId })}
                  title={x.name} sub={short(x.args)} bar={<Bar start={x.startMs} ms={x.ms} total={total} tone={toolTone(x)} />} ms={x.ms}
                />
              ))}
            </div>
          ))}
          {!steps && <p className="py-10 text-center text-muted-foreground">No model calls recorded for this run.</p>}
        </section>
        {step ? <Decisions step={step} tool={tool} sessionId={id} /> : <div />}
      </div>
    </div>
  );
}
