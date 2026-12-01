import { describe, expect, it } from 'vitest';
import { EventBuffer } from '@/lib/events';

describe('EventBuffer', () => {
  it('numbers events from 1 and replays after a seq', () => {
    const b = new EventBuffer();
    b.push({ type: 'text', delta: 'a' });
    b.push({ type: 'text', delta: 'b' });
    expect(b.since(1).map((e) => e.seq)).toEqual([2]);
    expect(b.since(0).map((e) => e.seq)).toEqual([1, 2]);
  });
  it('stamps each event with an ISO time', () => {
    const e = new EventBuffer().push({ type: 'status', status: 'idle' });
    expect(new Date(e.at).toISOString()).toBe(e.at);
  });
  it('notifies subscribers until they unsubscribe', () => {
    const b = new EventBuffer();
    const got: number[] = [];
    const off = b.subscribe((e) => got.push(e.seq));
    b.push({ type: 'text', delta: 'a' });
    off();
    b.push({ type: 'text', delta: 'b' });
    expect(got).toEqual([1]);
  });
  it('keeps only the last 2,000 events in memory', () => {
    const b = new EventBuffer();
    for (let i = 0; i < 2005; i++) b.push({ type: 'text', delta: 'x' });
    const all = b.since(0);
    expect(all).toHaveLength(2000);
    expect(all[0].seq).toBe(6);
  });
});

describe('a failing listener', () => {
  it('does not stop other listeners or the run that pushes events', () => {
    const b = new EventBuffer();
    const got: number[] = [];
    b.subscribe(() => { throw new Error('stream closed'); });
    b.subscribe((e) => got.push(e.seq));
    expect(() => b.push({ type: 'text', delta: 'a' })).not.toThrow();
    expect(got).toEqual([1]);
  });
});
