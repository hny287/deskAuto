'use client';
import { useCallback, useEffect, useState } from 'react';
import { DesktopView } from '@/components/DesktopView';
import { SessionSidebar, type SessionRow } from '@/components/SessionSidebar';
import { StatusPill } from '@/components/StatusPill';
import { StepLog } from '@/components/StepLog';
import { Composer } from '@/components/Composer';
import { SessionDetails } from '@/components/SessionDetails';
import { useSessionEvents } from '@/components/useSessionEvents';
import type { NewSessionInput } from '@/components/NewSessionDialog';

async function api<T>(path: string, init?: RequestInit): Promise<{ data: T; res: Response }> {
  const res = await fetch(path, { ...init, headers: { 'content-type': 'application/json', ...init?.headers } });
  const data = res.status === 204 ? (null as T) : await res.json();
  if (!res.ok) throw new Error((data as { error?: string })?.error ?? `Request failed (${res.status})`);
  return { data, res };
}

export default function Workspace() {
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [max, setMax] = useState(3);
  const [selected, setSelected] = useState<string | null>(null);
  const [takeOver, setTakeOver] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const { events, status } = useSessionEvents(selected);

  const refresh = useCallback(async () => {
    const { data, res } = await api<SessionRow[]>('/api/sessions');
    setSessions(data);
    setMax(Number(res.headers.get('x-max-sessions')) || 3);
    setSelected((cur) => (cur && data.some((s) => s.id === cur) ? cur : data[0]?.id ?? null));
  }, []);

  useEffect(() => {
    refresh().catch((e) => setNotice(e.message));
    const t = setInterval(() => refresh().catch(() => {}), 5000);
    return () => clearInterval(t);
  }, [refresh]);

  async function create(i: NewSessionInput) {
    const { data } = await api<SessionRow>('/api/sessions', { method: 'POST', body: JSON.stringify(i) });
    await refresh();
    setSelected(data.id);
  }

  async function kill(id: string) {
    await api(`/api/sessions/${id}`, { method: 'DELETE' }).catch((e) => setNotice(e.message));
    await refresh();
  }

  const current = sessions.find((s) => s.id === selected) ?? null;
  const live = status ?? current?.status ?? null;

  return (
    <div className="grid h-full grid-cols-1 md:grid-cols-[240px_minmax(0,1fr)_minmax(280px,360px)]">
      <SessionSidebar sessions={sessions} selected={selected} max={max} onSelect={setSelected} onKill={kill} onCreate={create} />

      <main className="flex min-h-0 min-w-0 flex-col gap-3 p-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-display text-base font-semibold">{current?.title ?? 'No session selected'}</h2>
          {live && <StatusPill status={live} />}
          {current && (
            <label className="ml-auto flex items-center gap-2 text-sm">
              <input id="take-over" type="checkbox" checked={!!takeOver[current.id]}
                onChange={(e) => setTakeOver((t) => ({ ...t, [current.id]: e.target.checked }))} />
              Take over the desktop
            </label>
          )}
        </div>
        <DesktopView sessions={sessions} selected={selected} takeOver={takeOver} />
        {current && <Composer sessionId={current.id} running={live === 'running' || live === 'waiting_for_user'} onError={setNotice} />}
        {current && <SessionDetails sessionId={current.id} instructions={current.instructions ?? ''} />}
        {notice && <p role="alert" className="text-sm text-danger">{notice} <button className="underline" onClick={() => setNotice(null)}>Dismiss</button></p>}
      </main>

      <section aria-label="Step log" className="flex min-h-0 flex-col border-l border-line bg-surface p-3">
        <StepLog sessionId={selected} events={events} />
      </section>
    </div>
  );
}
