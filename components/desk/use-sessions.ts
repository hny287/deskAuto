'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, type SessionView } from '@/lib/client';

/** Open desktops, refreshed every few seconds (summary, status and pending questions come with each). */
export function useSessions(everyMs = 3000) {
  const [sessions, setSessions] = useState<SessionView[] | null>(null);
  const [max, setMax] = useState({ desktop: 3, browser: 30 });
  const refresh = useCallback(async () => {
    const res = await fetch('/api/sessions');
    if (!res.ok) return;
    setSessions(await res.json());
    setMax({ desktop: Number(res.headers.get('x-max-sessions')) || 3, browser: Number(res.headers.get('x-max-browser-sessions')) || 30 });
  }, []);
  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), everyMs);
    return () => clearInterval(t);
  }, [refresh, everyMs]);
  return { sessions, max, refresh };
}

export const pendingCount = (s: SessionView[] | null) => (s ?? []).reduce((n, x) => n + x.pending.length, 0);
export { api };
