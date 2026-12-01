'use client';
import Link from 'next/link';
import type { SessionStatus } from '@/lib/types';
import { NewSessionDialog, type NewSessionInput } from './NewSessionDialog';
import { StatusPill } from './StatusPill';

export type SessionRow = { id: string; title: string; status: SessionStatus; profile: string | null; streamUrl: string; instructions?: string };

export function SessionSidebar(p: {
  sessions: SessionRow[]; selected: string | null; max: number;
  onSelect: (id: string) => void; onKill: (id: string) => void; onCreate: (i: NewSessionInput) => Promise<void>;
}) {
  return (
    <aside className="flex min-h-0 flex-col gap-3 border-r border-line bg-surface p-3">
      <div className="flex items-baseline justify-between">
        <h1 className="font-display text-base font-semibold">Desk</h1>
        <span className="font-mono text-[11px] text-muted">{p.sessions.length} / {p.max} desktops</span>
      </div>
      <NewSessionDialog onCreate={p.onCreate} disabled={p.sessions.length >= p.max} />
      <ul className="grid gap-1.5 overflow-y-auto" aria-label="Sessions">
        {p.sessions.map((s) => (
          <li key={s.id}>
            <div className={`group grid gap-1 rounded-md border p-2 ${s.id === p.selected ? 'border-accent bg-accent-soft/40' : 'border-line'}`}>
              <button type="button" onClick={() => p.onSelect(s.id)} className="grid gap-1 text-left">
                <span className="truncate font-medium">{s.title}</span>
                <span className="flex items-center gap-2">
                  <StatusPill status={s.status} />
                  <span className="truncate font-mono text-[11px] text-muted">{s.profile ?? 'throwaway'}</span>
                </span>
              </button>
              <button type="button" onClick={() => p.onKill(s.id)}
                className="justify-self-start text-xs text-muted underline-offset-2 hover:text-danger hover:underline">
                Close desktop
              </button>
            </div>
          </li>
        ))}
        {!p.sessions.length && <li className="p-2 text-sm text-muted">No desktops yet. Start one to give the agent a computer.</li>}
      </ul>
      <nav className="mt-auto grid gap-1 border-t border-line pt-3 text-sm" aria-label="Settings">
        <Link href="/prompts" className="text-muted hover:text-ink">Prompts</Link>
        <Link href="/providers" className="text-muted hover:text-ink">Model providers</Link>
        <Link href="/integrations" className="text-muted hover:text-ink">Integrations</Link>
        <Link href="/memory" className="text-muted hover:text-ink">Memory</Link>
        <Link href="/settings" className="text-muted hover:text-ink">Secrets and profiles</Link>
      </nav>
    </aside>
  );
}
