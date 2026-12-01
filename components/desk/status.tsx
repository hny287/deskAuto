import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import type { SessionStatus } from '@/lib/types';

const STATUS: Record<SessionStatus, { label: string; tone: string }> = {
  starting: { label: 'Starting', tone: 'bg-info/15 text-info' },
  running: { label: 'Working', tone: 'bg-primary/15 text-primary' },
  waiting_for_user: { label: 'Needs you', tone: 'bg-needs-you/15 text-needs-you' },
  idle: { label: 'Ready', tone: 'bg-muted text-muted-foreground' },
  stopped: { label: 'Stopped', tone: 'bg-muted text-muted-foreground' },
  budget_exhausted: { label: 'Limit reached', tone: 'bg-needs-you/15 text-needs-you' },
  error: { label: 'Failed', tone: 'bg-destructive/15 text-destructive' },
  dead: { label: 'Desktop gone', tone: 'bg-destructive/15 text-destructive' },
};

export const statusLabel = (s: SessionStatus) => STATUS[s].label;

/** The coloured dot used on tiles and lists. */
export function StatusDot({ status, className }: { status: SessionStatus; className?: string }) {
  const color = { running: 'bg-primary', waiting_for_user: 'bg-needs-you', budget_exhausted: 'bg-needs-you', starting: 'bg-info', error: 'bg-destructive', dead: 'bg-destructive' }[status as string] ?? 'bg-muted-foreground';
  return <span aria-hidden className={cn('size-2 shrink-0 rounded-full', color, status === 'running' && 'motion-safe:animate-pulse', className)} />;
}

/** closed: a session whose desktop is gone, where "ready" means it finished. */
export function StatusBadge({ status, closed, className }: { status: SessionStatus; closed?: boolean; className?: string }) {
  const s = closed && status === 'idle' ? { ...STATUS.idle, label: 'Finished' } : STATUS[status];
  return (
    <span className={cn('inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold', s.tone, className)}>
      {status === 'starting' && <Spinner className="size-3" />}
      {s.label}
    </span>
  );
}
