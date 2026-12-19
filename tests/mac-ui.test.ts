import { describe, expect, it } from 'vitest';
import { planLine, stepTag, historyFilter, menuModel, welcomeNext, SETTINGS_TABS, initialWelcome } from '../mac/ui/src/ui/model';

describe('the windows’ view models', () => {
  it('planLine wording', () => {
    expect(planLine({ title: 'Export as PDF and email it', steps: 6, seconds: 18, cached: 2 })).toBe('Export as PDF and email it · plan · 6 steps · about 18 s · 2 steps from cache');
    expect(planLine({ title: 'Open Calculator', steps: 1, seconds: 1, cached: 0 })).toBe('Open Calculator · plan · 1 step · about 1 s');
  });
  it('stepTag maps cache, verified and approved', () => {
    expect(stepTag({ summary: 'Clicked → sheet opened', cached: true })).toEqual({ label: 'from cache', tone: 'violet' });
    expect(stepTag({ summary: 'Typed "x" (inserted, verified)' })).toEqual({ label: 'verified', tone: 'green' });
    expect(stepTag({ summary: 'Clicked “Send”', approved: true })).toEqual({ label: 'approved', tone: 'orange' });
    expect(stepTag({ summary: 'Scrolled down' })).toEqual({ label: null, tone: null });
  });
  it('historyFilter: via AI apps, Show me, stopped', () => {
    const rows = [
      { id: 'a', source: 'mcp', mode: 'do', outcome: 'done' },
      { id: 'b', source: 'local', mode: 'show', outcome: 'done' },
      { id: 'c', source: 'local', mode: 'do', outcome: 'stopped' },
    ];
    expect(historyFilter(rows, 'mcp').map((r) => r.id)).toEqual(['a']);
    expect(historyFilter(rows, 'guide').map((r) => r.id)).toEqual(['b']);
    expect(historyFilter(rows, 'stopped').map((r) => r.id)).toEqual(['c']);
    expect(historyFilter(rows, 'all')).toHaveLength(3);
  });
  it('menuModel shows the live task and the pause item', () => {
    const idle = menuModel({ task: null, mode: 'do', tunnel: { on: true, clients: 2, name: 'Cloudflare' }, server: { linked: true } });
    expect(idle.map((i) => i.id)).toContain('pause_hour');
    expect(idle.find((i) => i.id === 'mode_do')?.checked).toBe(true);
    expect(idle.find((i) => i.id === 'apps')?.text).toBe('AI apps · Cloudflare tunnel · 2 connected');
    const busy = menuModel({ task: { title: 'Export Q4 plan', step: 3, of: 6, seconds: 4 }, mode: 'do', tunnel: null, server: { linked: false } });
    expect(busy[0]).toMatchObject({ id: 'task', text: 'Working · step 3 of 6' });
  });
  it('welcome flows 1→4 and back; the AI step needs a passing check; permissions tick', () => {
    let s = initialWelcome;
    s = welcomeNext(s, { type: 'next' });
    expect(s.step).toBe(2);
    expect(welcomeNext(s, { type: 'next' }).step).toBe(2);
    s = welcomeNext(s, { type: 'checked', ok: true });
    s = welcomeNext(s, { type: 'next' });
    expect(s.step).toBe(3);
    expect(s.canContinue).toBe(false);
    s = welcomeNext(s, { type: 'permission', which: 'accessibility', granted: true });
    s = welcomeNext(s, { type: 'permission', which: 'screen', granted: true });
    expect(s.canContinue).toBe(true);
    s = welcomeNext(welcomeNext(s, { type: 'next' }), { type: 'back' });
    expect(s.step).toBe(3);
  });
  it('the settings tabs, in order', () => {
    expect(SETTINGS_TABS.map((t) => t.id)).toEqual(['general', 'ai', 'apps', 'approvals', 'voice', 'shortcuts', 'sounds', 'server', 'check']);
  });
});

describe('welcome: set up later', () => {
  it('the AI step can be skipped and done later in Settings', () => {
    let s = welcomeNext(initialWelcome, { type: 'next' });
    expect(s.canContinue).toBe(false);
    s = welcomeNext(s, { type: 'later' });
    expect(s.canContinue).toBe(true);
    expect(welcomeNext(s, { type: 'next' }).step).toBe(3);
  });
});

describe('updates in the menu', () => {
  it('a newer release shows as a menu item, above Settings', () => {
    const m = menuModel({ task: null, mode: 'do', tunnel: null, server: { linked: false }, update: '0.1.3' });
    const ids = m.map((i) => i.id);
    expect(m.find((i) => i.id === 'update')?.text).toBe('Update to 0.1.3…');
    expect(ids.indexOf('update')).toBeLessThan(ids.indexOf('settings'));
    expect(menuModel({ task: null, mode: 'do', tunnel: null, server: { linked: false } }).some((i) => i.id === 'update')).toBe(false);
  });
});
