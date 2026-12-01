'use client';
import { useEffect, useState } from 'react';
import type { SessionEvent, SessionStatus } from '@/lib/types';

/** Live events for one session over SSE. The browser's EventSource reconnects with Last-Event-ID on its own. */
export function useSessionEvents(sessionId: string | null) {
  const [events, setEvents] = useState<SessionEvent[]>([]);
  useEffect(() => {
    setEvents([]);
    if (!sessionId) return;
    const es = new EventSource(`/api/sessions/${sessionId}/events`);
    es.onmessage = (m) => {
      const e = JSON.parse(m.data) as SessionEvent;
      setEvents((prev) => (prev.length && prev[prev.length - 1].seq >= e.seq ? prev : [...prev, e]));
    };
    return () => es.close();
  }, [sessionId]);
  const last = [...events].reverse().find((e) => e.type === 'status');
  const status: SessionStatus | null = last?.type === 'status' ? last.status : null;
  return { events, status };
}
