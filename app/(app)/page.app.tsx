'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Monitor, Plus, Square } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { PendingCard } from '@/components/desk/ask';
import { Desktop, PageView } from '@/components/desk/desktop';
import { StatusBadge, StatusDot } from '@/components/desk/status';
import { PageHeader, useNewTask } from '@/components/desk/top-bar';
import { useSessions } from '@/components/desk/use-sessions';
import { ago, api, type Activity, type SessionView } from '@/lib/client';
import { cn } from '@/lib/utils';
import { SpotTile } from '@/components/site/bits';

type Filter = 'all' | 'working' | 'needs' | 'done';
const matches = (s: SessionView, f: Filter) =>
  f === 'all' || (f === 'working' ? s.status === 'running' || s.status === 'starting'
    : f === 'needs' ? s.pending.length > 0 || s.status === 'waiting_for_user'
    : !['running', 'starting', 'waiting_for_user'].includes(s.status));

function Tile({ s, onAnswered }: { s: SessionView; onAnswered: () => void }) {
  const ask = s.pending[0];
  return (
    <SpotTile className={cn('rounded-2xl', ask && 'ring-1 ring-needs-you/60')}>
    <article className="flex flex-col overflow-hidden rounded-2xl">
      <div className="flex items-center gap-2 px-3 py-2.5">
        <StatusDot status={s.status} />
        <h2 className="min-w-0 flex-1 truncate font-sans text-sm font-semibold"><Link href={`/s/${s.id}`} className="hover:underline">{s.title}</Link></h2>
        <StatusBadge status={s.pending.length ? 'waiting_for_user' : s.status} />
      </div>
      <Link href={`/s/${s.id}`} aria-label={`Open ${s.title}`} className="mx-3 block">
        {(() => {
          const now = <span className="absolute inset-x-0 bottom-0 truncate bg-background/90 px-3 py-1.5 font-mono text-xs text-muted-foreground backdrop-blur">
            → {s.current ?? (s.status === 'starting' ? (s.kind === 'browser' ? 'starting the cloud browser' : 'starting the desktop') : 'waiting for a task')}
          </span>;
          return s.kind === 'browser'
            ? <PageView sessionId={s.id} title={s.title} viewport={s.viewport} liveUrl={s.liveUrl}>{now}</PageView>
            : <Desktop url={s.streamUrl} title={s.title} interactive={false}>{now}</Desktop>;
        })()}
      </Link>
      {ask && <PendingCard item={ask} compact className="mx-3 mt-3" onDone={onAnswered} />}
      <div className="flex flex-wrap gap-3 px-3 py-2.5 font-mono text-xs text-muted-foreground">
        <span>{s.steps} steps</span>
        {s.runStartedAt && <span>{ago(s.runStartedAt)}</span>}
        <span>{s.profile ?? 'throwaway'}</span>
        {s.tokens > 0 && <span>{(s.tokens / 1000).toFixed(s.tokens < 10_000 ? 1 : 0)}k tokens</span>}
        {(s.status === 'running' || s.status === 'waiting_for_user') && (
          <Button size="xs" variant="outline" className="ml-auto font-sans text-destructive" onClick={() => api(`/api/sessions/${s.id}/stop`, { method: 'POST' }).then(onAnswered, (e) => toast.error(e.message))}>
            <Square />Stop
          </Button>
        )}
      </div>
    </article>
    </SpotTile>
  );
}

export default function MissionControl() {
  const { sessions, max, refresh } = useSessions();
  const newTask = useNewTask();
  const [filter, setFilter] = useState<Filter>('all');
  const [feed, setFeed] = useState<Activity[]>([]);
  useEffect(() => {
    const load = () => api<Activity[]>('/api/activity').then(setFeed, () => {});
    void load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  const list = sessions ?? [];
  const desktops = list.filter((s) => s.kind !== 'browser').length;
  const count = (f: Filter) => list.filter((s) => matches(s, f)).length;
  const shown = list.filter((s) => matches(s, filter));
  return (
    <div className="flex flex-wrap gap-6 px-4 py-6 md:px-7">
      <main className="flex min-w-0 flex-[999_1_640px] flex-col gap-4">
        <PageHeader title="Mission control" description={<span className="font-mono text-xs">{count('working')} working · {count('needs')} need you · desktops {desktops} of {max.desktop} · browsers {list.length - desktops} of {max.browser}</span>}>
          <ToggleGroup type="single" value={filter} onValueChange={(v) => v && setFilter(v as Filter)} variant="outline" size="sm">
            <ToggleGroupItem value="all">All {list.length}</ToggleGroupItem>
            <ToggleGroupItem value="working">Working {count('working')}</ToggleGroupItem>
            <ToggleGroupItem value="needs">Needs you {count('needs')}</ToggleGroupItem>
            <ToggleGroupItem value="done">Done</ToggleGroupItem>
          </ToggleGroup>
        </PageHeader>
        {!sessions ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(330px,1fr))] gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-80 rounded-2xl" />)}</div>
        ) : shown.length ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(330px,1fr))] gap-3">
            {shown.map((s) => <Tile key={s.id} s={s} onAnswered={refresh} />)}
          </div>
        ) : (
          <div className="grid place-items-center gap-3 rounded-2xl border border-dashed bg-card px-6 py-20 text-center">
            <Monitor className="size-8 text-muted-foreground" />
            <p className="font-display text-xl font-semibold">{list.length ? 'Nothing here with this filter' : 'No desktops running'}</p>
            <p className="max-w-md text-muted-foreground">Give the agent a task and it gets its own Linux desktop to work on, until the task is done.</p>
            <Button size="lg" onClick={() => newTask()}><Plus />New task</Button>
          </div>
        )}
      </main>
      <aside aria-label="Activity" className="flex min-w-0 flex-[1_1_300px] flex-col gap-3 self-start rounded-2xl border bg-card p-4 lg:max-w-[360px]">
        <h2 className="text-base font-bold">Activity</h2>
        {feed.length ? (
          <ol className="grid gap-2.5">
            {feed.map((f, i) => (
              <li key={`${f.sessionId}-${f.at}-${i}`} className="grid grid-cols-[52px_1fr] gap-2 text-[13px] leading-snug">
                <span className="font-mono text-xs text-muted-foreground">{new Date(f.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                <span>
                  <Link href={`/s/${f.sessionId}`} className="font-medium hover:underline">{f.title}</Link>{' '}
                  <span className={cn('text-muted-foreground', f.tone === 'needs-you' && 'text-needs-you', f.tone === 'error' && 'text-destructive')}>{f.text}</span>
                </span>
              </li>
            ))}
          </ol>
        ) : <p className="text-sm text-muted-foreground">What the agents do shows up here.</p>}
      </aside>
    </div>
  );
}
