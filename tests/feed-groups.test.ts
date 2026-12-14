import { describe, expect, it } from 'vitest';
import { feedRows, groupWork, stepPhrase } from '@/components/desk/steps';
import { apiUrl, setApiBase } from '@/lib/client';
import type { SessionEvent } from '@/lib/types';

let seq = 0;
const at = (s: number) => new Date(Date.UTC(2026, 11, 14, 9, 0, s)).toISOString();
const ev = (e: Record<string, unknown>, s: number) => ({ ...e, seq: ++seq, at: at(s) }) as unknown as SessionEvent;

describe("the side panel's compact feed", () => {
  it('folds each run of thinking and steps into one line, keeping messages and visuals apart', () => {
    const events = [
      ev({ type: 'user', text: 'find jobs' }, 0),
      ev({ type: 'thinking', delta: 'I will search LinkedIn' }, 1),
      ev({ type: 'tool', callId: 'a', name: 'browser_read', args: {} }, 2),
      ev({ type: 'tool_result', callId: 'a', ok: true, summary: 'ok' }, 4),
      ev({ type: 'tool', callId: 'b', name: 'browser_click', args: { ref: 'e3' } }, 5),
      ev({ type: 'tool_result', callId: 'b', ok: true, summary: 'ok' }, 19),
      ev({ type: 'tool', callId: 'p', name: 'present', args: { title: 'Jobs', blocks: [] } }, 20),
      ev({ type: 'text', delta: 'Here are 8 jobs.' }, 21),
      ev({ type: 'tool', callId: 'c', name: 'browser_read', args: {} }, 22),
    ];
    const g = groupWork(feedRows(events));
    expect(g.map((r) => r.kind)).toEqual(['user', 'work', 'tool', 'agent', 'work']);
    const first = g[1] as Extract<typeof g[number], { kind: 'work' }>;
    expect(first.items.map((r) => r.kind)).toEqual(['thinking', 'tool', 'tool']);
    expect(first.seconds).toBe(18); // from the first thought to the last result
  });
});

describe('the client inside the extension', () => {
  it('sends requests to the connected DeskAuto', () => {
    expect(apiUrl('/api/sessions')).toBe('/api/sessions');
    setApiBase('https://desk.example.com');
    expect(apiUrl('/api/sessions')).toBe('https://desk.example.com/api/sessions');
    setApiBase(null);
  });
});

describe('steps in plain words', () => {
  it('reads like a person describing it', () => {
    expect(stepPhrase('browser_read', {})).toBe('Reading the page');
    expect(stepPhrase('browser_click', { ref: 'e21' })).toBe('Clicking');
    expect(stepPhrase('browser_fill', { ref: 'e4', text: 'Forward Deployed Engineer Manager' })).toBe('Typing “Forward Deployed Engineer Ma…”');
    expect(stepPhrase('browser_open', { url: 'https://www.linkedin.com/jobs' })).toBe('Opening linkedin.com');
    expect(stepPhrase('skill', { name: 'site-search' })).toBe('Using skill site-search');
  });
});
