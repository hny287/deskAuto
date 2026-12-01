import type { NewEvent, SessionEvent } from './types';

const KEEP = 2000; // older events live in LibSQL (Task 9)

/** Per-session event log: numbered, replayable from a seq, observable. */
export class EventBuffer {
  private events: SessionEvent[] = [];
  private seq = 0;
  private subs = new Set<(e: SessionEvent) => void>();

  /** history: events restored after a restart; numbering continues after them. */
  constructor(history: SessionEvent[] = []) {
    this.events = history.slice(-KEEP);
    this.seq = history.at(-1)?.seq ?? 0;
  }

  push(e: NewEvent): SessionEvent {
    const ev = { ...e, seq: ++this.seq, at: new Date().toISOString() } as SessionEvent;
    this.events.push(ev);
    if (this.events.length > KEEP) this.events.splice(0, this.events.length - KEEP);
    for (const fn of this.subs) {
      try { fn(ev); } catch { /* a dead listener (e.g. a closed SSE stream) must not break the run */ }
    }
    return ev;
  }

  since(seq: number): SessionEvent[] {
    return this.events.filter((e) => e.seq > seq);
  }

  subscribe(fn: (e: SessionEvent) => void): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }
}
