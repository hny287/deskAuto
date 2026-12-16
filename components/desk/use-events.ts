'use client';
import { useEffect, useState } from 'react';
import type { SessionEvent, SessionStatus } from '@/lib/types';
import { apiToken, apiUrl, authHeaders } from '@/lib/client';
import { parseSse } from '@/lib/sse';

/**
 * With a token (the Chrome side panel): the same stream read with fetch, which can send the Authorization header;
 * reconnects after 2 s with Last-Event-ID, like EventSource.
 */
function fetchEvents(sessionId: string, onData: (data: string) => void): () => void {
  let stop = false;
  let lastId: string | undefined;
  const ctrl = new AbortController();
  void (async () => {
    while (!stop) {
      try {
        const res = await fetch(apiUrl(`/api/sessions/${sessionId}/events`), { headers: { ...authHeaders(), ...(lastId ? { 'last-event-id': lastId } : {}) }, signal: ctrl.signal });
        if (!res.ok || !res.body) throw new Error(String(res.status));
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let carry = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          const r = parseSse(value, carry);
          carry = r.carry;
          for (const e of r.events) { if (e.id) lastId = e.id; onData(e.data); }
        }
      } catch { /* dropped: try again */ }
      if (!stop) await new Promise((r) => setTimeout(r, 2000));
    }
  })();
  return () => { stop = true; ctrl.abort(); };
}

/** Live events for one session over SSE. The browser's EventSource reconnects with Last-Event-ID on its own. */
export function useEvents(sessionId: string | null) {
  const [events, setEvents] = useState<SessionEvent[]>([]);
  useEffect(() => {
    setEvents([]);
    if (!sessionId) return;
    const onData = (data: string) => {
      const e = JSON.parse(data) as SessionEvent;
      setEvents((prev) => (prev.length && prev[prev.length - 1].seq >= e.seq ? prev : [...prev, e]));
      // A live question from the agent: notify if the tab is in the background (replayed history stays quiet).
      if (e.type === 'ask_user' && document.hidden && Date.now() - Date.parse(e.at) < 60_000 && 'Notification' in window) {
        if (Notification.permission === 'granted') new Notification('The agent needs you', { body: e.question });
        else if (Notification.permission === 'default') void Notification.requestPermission();
      }
    };
    if (apiToken()) return fetchEvents(sessionId, onData);
    const es = new EventSource(`/api/sessions/${sessionId}/events`);
    es.onmessage = (m) => onData(m.data);
    return () => es.close();
  }, [sessionId]);
  const last = [...events].reverse().find((e) => e.type === 'status');
  const status: SessionStatus | null = last?.type === 'status' ? last.status : null;
  return { events, status };
}
