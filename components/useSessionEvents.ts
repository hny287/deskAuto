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
      // A live question from the agent: notify if the tab is in the background (replayed history stays quiet).
      if (e.type === 'ask_user' && document.hidden && Date.now() - Date.parse(e.at) < 60_000 && 'Notification' in window) {
        if (Notification.permission === 'granted') new Notification('The agent needs you', { body: e.question });
        else if (Notification.permission === 'default') void Notification.requestPermission();
      }
    };
    return () => es.close();
  }, [sessionId]);
  const last = [...events].reverse().find((e) => e.type === 'status');
  const status: SessionStatus | null = last?.type === 'status' ? last.status : null;
  return { events, status };
}
