import { describe, expect, it } from 'vitest';
import { did, outcome, type Tool } from '@/components/desk/steps';

// Result summaries as the server stores them: the tool's JSON, cut at 300 characters.
const step = (name: string, args: unknown, summary?: string, ok = true): Tool => ({ kind: 'tool', key: 'k', n: 1, at: '2026-12-14T10:00:00.000Z', name, args, ...(summary !== undefined ? { result: { ok, summary } } : {}) });
const json = (o: object) => JSON.stringify(o).slice(0, 300);

describe('the trace in plain words', () => {
  it('says what a step did, with the names the page uses', () => {
    expect(did(step('browser_click', { ref: 12 }, json({ line: '[ok] click [12] button "Easy Apply" -> page changed', state: '[state] Jobs | https://x' })))).toBe('Clicked “Easy Apply”');
    expect(did(step('browser_fill', { ref: 3 }, json({ line: '[ok] type [3] combobox "Search" = "FDE manager" +Enter -> navigated to https://www.linkedin.com/jobs/search/' })))).toBe('Typed “FDE manager” in “Search”');
    expect(did(step('browser_do', { actions: [1, 2, 3] }, json({ line: '[ok] type [2] textbox "First" = "Ana" -> page changed\n[ok] type [3] textbox "Last" = "Silva" -> page changed\n[ok] click [9] button "Send" -> navigated to https://x/done' })))).toBe('Typed “Ana” in “First”, Typed “Silva” in “Last” and 1 more');
    expect(did(step('browser_click', { ref: 12 }))).toBe('Clicking'); // still running: what it is doing
    expect(did(step('browser_click', { ref: 91 }, 'click [91] button "Remote" failed: Target covered by [140] dialog "Sign in"; nothing was clicked', false))).toBe('Couldn’t click “Remote”');
  });

  it('says what happened after it', () => {
    expect(outcome(step('browser_fill', {}, json({ line: '[ok] type [3] combobox "Search" = "x" +Enter -> navigated to https://www.linkedin.com/jobs/search/?k=1' })))).toEqual({ text: '→ opened linkedin.com/jobs/search/' });
    expect(outcome(step('browser_click', {}, json({ line: '[ok] click [12] button "A" -> page changed' })))).toEqual({ text: '→ page changed' });
    expect(outcome(step('browser_click', {}, json({ line: '[ok] click [12] button "A" -> no change' })))).toEqual({ text: '→ nothing changed' });
    expect(outcome(step('browser_read', {}, json({ state: '[state] Jobs | LinkedIn | https://x\n[1] button "A"' })))).toEqual({ text: '“Jobs”' });
    expect(outcome(step('browser_click', {}, 'click [151] button "Buy" failed: Target covered by [146] dialog "Cookie banner"; nothing was clicked', false)))
      .toEqual({ text: 'Target covered by [146] dialog "Cookie banner"; nothing was clicked', bad: true });
  });
});
