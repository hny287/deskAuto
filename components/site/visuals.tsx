'use client';
/**
 * Product visuals for the public site, drawn with the app's own components (step log, question card,
 * artifact, time split) fed with an example session, and a real screenshot of a DeskAuto desktop.
 * Example data, labelled as such where it shows numbers.
 */
import { AppWindow, Brain, Globe, Hand, Monitor, Sparkles, Square, Wrench } from 'lucide-react';
import { StepFeed } from '@/components/desk/steps';
import { PendingCard } from '@/components/desk/ask';
import { ArtifactView } from '@/components/desk/artifact';
import { TimeSplit } from '@/components/desk/turns';
import type { SessionEvent } from '@/lib/types';
import { cn } from '@/lib/utils';

const T0 = Date.UTC(2026, 11, 11, 9, 41, 0);
const at = (s: number) => new Date(T0 + s * 1000).toISOString();
let seq = 0;
const ev = (s: number, e: Record<string, unknown>) => ({ seq: ++seq, at: at(s), ...e }) as unknown as SessionEvent;

export const EXAMPLE_ARTIFACT = {
  title: 'Laptops under €1,500',
  blocks: [
    { type: 'stats', items: [{ label: 'Compared', value: '3' }, { label: 'Best value', value: '€1,299', hint: 'ThinkPad T14s' }, { label: 'Lightest', value: '1.24 kg' }] },
    { type: 'table', columns: ['Model', 'Price', 'Weight', 'Battery'], rows: [['ThinkPad T14s', 1299, '1.24 kg', '14 h'], ['XPS 13', 1449, '1.19 kg', '12 h'], ['Zenbook 14', 1099, '1.28 kg', '13 h']] },
  ],
};

const EVENTS: SessionEvent[] = [
  ev(0, { type: 'user', text: 'Compare three business laptops under €1,500 and show me the best value.' }),
  ev(2, { type: 'thinking', delta: 'Start with a price-comparison site, filter to business laptops under €1,500, then check weight and battery life on the makers’ pages.' }),
  ev(4, { type: 'tool', callId: 'c1', name: 'browser_open', args: { url: 'https://www.notebookcheck.net' } }),
  ev(6, { type: 'tool_result', callId: 'c1', ok: true, summary: '{"title":"Notebookcheck"}' }),
  ev(8, { type: 'tool', callId: 'c2', name: 'browser_read', args: {} }),
  ev(9, { type: 'tool_result', callId: 'c2', ok: true, summary: '{"elements":"…"}' }),
  ev(12, { type: 'tool', callId: 'c3', name: 'mastra_workspace_computer_screenshot', args: {} }),
  ev(13, { type: 'tool_result', callId: 'c3', ok: true, summary: 'Screenshot' }),
  ev(20, { type: 'text', delta: 'Found three that fit. Here they are side by side:' }),
  ev(21, { type: 'tool', callId: 'c4', name: 'present', args: EXAMPLE_ARTIFACT }),
  ev(21, { type: 'tool_result', callId: 'c4', ok: true, summary: 'shown' }),
];

/** The session screen: the desktop on the left, the agent's activity and a question on the right. */
export function ProductFrame({ className }: { className?: string }) {
  return (
    <div className={cn('overflow-hidden rounded-2xl border bg-card shadow-[0_30px_120px_-30px_var(--glow)]', className)}>
      <div className="flex items-center gap-3 border-b px-4 py-2.5">
        <span className="flex gap-1.5" aria-hidden><i className="size-2.5 rounded-full bg-muted-foreground/30" /><i className="size-2.5 rounded-full bg-muted-foreground/30" /><i className="size-2.5 rounded-full bg-muted-foreground/30" /></span>
        <span className="truncate text-sm font-semibold">Compare laptops under €1,500</span>
        <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[11px] font-semibold text-primary">Working</span>
        <span className="ml-auto hidden items-center gap-2 sm:flex">
          <span className="flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs"><Hand className="size-3" />Take over</span>
          <span className="flex items-center gap-1 rounded-full bg-destructive px-2.5 py-1 text-xs text-white"><Square className="size-3" />Stop</span>
        </span>
      </div>
      <div className="grid lg:grid-cols-[1fr_380px]">
        <div className="relative bg-background p-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`${process.env.NEXT_PUBLIC_BASE_PATH}/site/desktop-chrome.png`} alt="A DeskAuto desktop: Ubuntu with GNOME, Chrome open on a web page" className="aspect-video w-full rounded-lg border object-cover" />
          <span className="absolute bottom-6 left-6 flex items-center gap-1.5 rounded-full bg-background/90 px-3 py-1 font-mono text-[11px] text-muted-foreground backdrop-blur"><Monitor className="size-3" />Live desktop · 1920×1080</span>
        </div>
        <div className="flex max-h-[560px] min-h-0 flex-col border-t lg:border-l lg:border-t-0">
          <div className="flex gap-1 border-b p-2 text-xs">{['Activity', 'Metrics', 'Notebook'].map((t, i) => <span key={t} className={cn('rounded-full px-3 py-1', i === 0 ? 'bg-muted font-semibold' : 'text-muted-foreground')}>{t}</span>)}</div>
          <div className="pointer-events-none min-h-0 flex-1 overflow-hidden px-3 pt-2" inert>
            <StepFeed sessionId="example" events={EVENTS} running={false} className="h-full" />
          </div>
          <div className="pointer-events-none border-t p-3" inert>
            <PendingCard compact title="Needs you" item={{ kind: 'ask', callId: 'q', question: 'Should I add these to your shopping list on the shop’s site?', choices: ['Yes, all three', 'Only the ThinkPad', 'No'], at: at(25) }} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** A question card on its own (quick replies, "Decide yourself"). */
export function QuestionVisual() {
  return (
    <div className="pointer-events-none" inert>
      <PendingCard title="Needs you" item={{ kind: 'ask', callId: 'q2', question: 'The site wants a 6-digit code it sent to your phone. What is it?', at: at(30) }} />
      <div className="mt-3">
        <PendingCard title="Needs you" item={{ kind: 'ask', callId: 'q3', question: 'Two sellers have it. Which one?', choices: ['Cheapest (€1,299)', 'Fastest delivery (€1,329)', 'Official store'], at: at(31) }} />
      </div>
    </div>
  );
}

export function ArtifactVisual() {
  return <ArtifactView spec={EXAMPLE_ARTIFACT} />;
}

/** The trace page in small: each step's model time and its tools on one time axis. Example data. */
export function TraceVisual() {
  const total = 44;
  const steps: { n: number; label: string; think: [number, number]; tools: [string, number, number, 'tool' | 'wait' | 'fail'][] }[] = [
    { n: 1, label: 'Plan the search', think: [0, 3.2], tools: [['browser_open', 3.4, 2.1, 'tool']] },
    { n: 2, label: 'Read the results', think: [5.6, 1.8], tools: [['browser_read', 7.5, 0.6, 'tool'], ['browser_click', 8.2, 1.4, 'tool']] },
    { n: 3, label: 'Ask about sellers', think: [9.8, 1.2], tools: [['ask_user', 11.1, 19, 'wait']] },
    { n: 4, label: 'Open the listing', think: [30.2, 2.0], tools: [['browser_click', 32.3, 0.4, 'fail'], ['browser_click', 33, 1.6, 'tool']] },
    { n: 5, label: 'Show the comparison', think: [34.8, 6.5], tools: [['present', 41.4, 0.3, 'tool']] },
  ];
  const tone = { tool: 'var(--chart-3)', wait: 'var(--needs-you)', fail: 'var(--destructive)' } as const;
  const bar = (start: number, ms: number, color: string) => (
    <div className="relative h-1.5 rounded-full bg-muted"><span className="absolute inset-y-0 rounded-full" style={{ left: `${(start / total) * 100}%`, width: `${Math.max(1.2, (ms / total) * 100)}%`, background: color }} /></div>
  );
  return (
    <div className="grid gap-3 rounded-2xl border bg-card p-4">
      <div className="flex flex-wrap items-baseline gap-3"><span className="font-display text-base font-bold">Execution timeline</span><span className="text-xs text-muted-foreground">5 steps · 44 s · example</span></div>
      <TimeSplit model={14_500} tool={6_400} wait={19_000} />
      <div className="grid gap-1">
        {steps.map((s) => (
          <div key={s.n} className="grid gap-1">
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(110px,1.2fr)] items-center gap-3 rounded-lg bg-background px-2 py-1.5 text-xs">
              <span className="flex min-w-0 items-center gap-2"><Sparkles className="size-3.5 shrink-0 text-info" /><span className="truncate"><span className="font-mono">step {s.n}</span> <span className="text-muted-foreground">{s.label}</span></span></span>
              {bar(s.think[0], s.think[1], 'var(--chart-1)')}
            </div>
            {s.tools.map(([name, st, ms, k], i) => (
              <div key={i} className="ml-5 grid grid-cols-[minmax(0,1fr)_minmax(110px,1.2fr)] items-center gap-3 px-2 py-1 text-xs">
                <span className={cn('flex items-center gap-2 font-mono', k === 'fail' && 'text-destructive')}>{k === 'wait' ? <Hand className="size-3 text-needs-you" /> : <Wrench className="size-3 text-muted-foreground" />}{name}{k === 'fail' ? ' ✕' : ''}</span>
                {bar(st, ms, tone[k])}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Session numbers as the Metrics tab shows them. Example data. */
export function MetricsVisual() {
  const tiles = [['Cost', '$0.41'], ['Turns', '38'], ['Avg cost / turn', '$0.011'], ['Cached input', '84%'], ['Tool calls', '71', '3 failed'], ['Asked you', '2', 'median answer 19 s']];
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {tiles.map(([k, v, sub]) => (
        <div key={k} className="grid gap-0.5 rounded-xl border bg-card p-3">
          <span className="text-[11px] font-medium text-muted-foreground">{k}</span>
          <span className="font-display text-xl font-bold">{v}</span>
          {sub && <span className="text-[11px] text-muted-foreground">{sub}</span>}
        </div>
      ))}
    </div>
  );
}

/** Desktop vs browser-only, side by side. */
export function RunsOn() {
  const rows: [string, string, string, string][] = [
    ['Where it runs', 'Ubuntu GNOME in a container on your server, or an E2B desktop', 'Cloudflare, Browserbase, Browser Use, Cloudbrowser, or Playwright or Browser Use on your machine', 'One tab you share in your own Chrome, with the DeskAuto extension'],
    ['What the agent uses', 'Screen, apps, files, shell and Chrome', 'Web pages: read, click, fill, screenshots', 'The same browser tools, in that tab only, with your logins'],
    ['Watching', 'The live desktop; take over the mouse and keyboard', 'The provider’s live view (Browserbase, Browser Use) or the page, refreshed every 2 s', 'Your own tab: you see every click, and can use it too'],
    ['When the task ends', 'The desktop stays open for follow-ups', 'The browser closes; reopen any time', 'The tab stays yours; the agent lets go'],
  ];
  const cols = 'grid min-w-[760px] grid-cols-[0.9fr_1.2fr_1.2fr_1.2fr]';
  return (
    <div className="overflow-x-auto rounded-2xl border bg-card">
      <div className={`${cols} border-b bg-muted/50 text-sm font-semibold`}>
        <span className="p-4" />
        <span className="flex items-center gap-2 p-4"><Monitor className="size-4 text-primary" />Desktop</span>
        <span className="flex items-center gap-2 p-4"><Globe className="size-4 text-primary" />Browser only</span>
        <a href={`${process.env.NEXT_PUBLIC_BASE_PATH}/chrome-extension`} className="flex items-center gap-2 p-4 hover:text-primary"><AppWindow className="size-4 text-primary" />Your Chrome</a>
      </div>
      {rows.map(([k, a, b, c]) => (
        <div key={k} className={`${cols} border-b text-sm last:border-0`}>
          <span className="p-4 text-muted-foreground">{k}</span><span className="p-4">{a}</span><span className="p-4">{b}</span><span className="p-4">{c}</span>
        </div>
      ))}
    </div>
  );
}

export const ThinkingIcon = Brain;
