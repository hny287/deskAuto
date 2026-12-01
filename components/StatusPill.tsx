import type { SessionStatus } from '@/lib/types';

const TONE: Record<SessionStatus, string> = {
  starting: 'text-browser', idle: 'text-muted', running: 'text-accent', waiting_for_user: 'text-human',
  stopped: 'text-muted', budget_exhausted: 'text-human', error: 'text-danger', dead: 'text-danger',
};
const LABEL: Record<SessionStatus, string> = {
  starting: 'starting', idle: 'idle', running: 'running', waiting_for_user: 'needs you',
  stopped: 'stopped', budget_exhausted: 'budget used', error: 'error', dead: 'desktop gone',
};

export function StatusPill({ status }: { status: SessionStatus }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border border-current px-2 py-0.5 font-mono text-[11px] ${TONE[status]}`}>
      {status === 'running' && <span className="size-1.5 rounded-full bg-current motion-safe:animate-pulse" aria-hidden />}
      {LABEL[status]}
    </span>
  );
}
