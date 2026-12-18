import { describe, expect, it } from 'vitest';
import { rank, clearWinner, rulesDecider, jevDecider, decisionsDecider, TEMPLATES, THRESHOLDS, ask, type Fetch } from '../lib/decide';

const lines = [
  '[3] button "Export"',
  '[4] button "Export Settings…"',
  '[5] text field "Search"',
  '[6] menu item "Export as PDF…"',
  '[7] link "Help"',
];

describe('rank and clearWinner', () => {
  it('prefers the exact name and a fitting role', () => {
    const r = rank('the Export button', lines, 'click');
    expect(r[0].id).toBe('3');
    expect(r[0].score).toBeGreaterThan(r[1].score);
    expect(rank('the search box', lines, 'type')[0].id).toBe('5');
  });
  it('a role that does not fit the action loses', () => {
    const r = rank('Search', [...lines, '[8] button "Search"'], 'click');
    expect(r[0].id).toBe('8');
    expect(r.find((x) => x.id === '5')!.score).toBeLessThan(0.75);
  });
  it('clearWinner only when the top is well ahead', () => {
    expect(clearWinner(rank('Export button', lines, 'click'))).toBe('3');
    expect(clearWinner(rank('export', ['[1] button "Export"', '[2] button "Export"'], 'click'))).toBeNull();
    expect(clearWinner(rank('something else entirely', lines, 'click'))).toBeNull();
  });
});

describe('deciders', () => {
  it('the rules decider never chooses confidently and checks from signals only', async () => {
    const d = rulesDecider();
    const c = await d.choose({ evidence: { text: 'x' }, question: 'q', choices: [{ value: '3', description: 'a' }] });
    expect(c.confidence).toBe(0);
    expect((await d.check({ evidence: { text: 'no change' }, statement: 's' })).probability).toBe(0);
    expect((await d.check({ evidence: { text: 'sheet "Save" opened' }, statement: 's' })).probability).toBe(1);
  });
  it('jev request shape: provider jev, the fixed template, at most 8 candidates', async () => {
    const calls: { url: string; init: Parameters<Fetch>[1] }[] = [];
    const f: Fetch = async (url, init) => { calls.push({ url, init }); return new Response(JSON.stringify({ value: '3', confidence: 0.93 })); };
    const choices = Array.from({ length: 12 }, (_, i) => ({ value: String(i), description: `[${i}] button "B${i}"` }));
    const r = await jevDecider(f).choose({ evidence: { text: 'page' }, question: ask('target', { target: 'Export' }), choices });
    expect(r).toMatchObject({ value: '3', confidence: 0.93 });
    expect(calls[0].url).toBe('https://api.typesafe.ai/v1/systemone');
    expect(calls[0].init.provider).toBe('jev');
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.model).toBe('jev-latest');
    expect(body.question).toBe('Which element is "Export"?');
    expect(body.choices).toHaveLength(8);
  });
  it('decisions request shape', async () => {
    let seen: { url: string; body: Record<string, unknown>; provider: string } | undefined;
    const f: Fetch = async (url, init) => { seen = { url, body: JSON.parse(String(init.body)), provider: init.provider }; return new Response(JSON.stringify({ probability: 0.9 })); };
    const r = await decisionsDecider(f).check({ evidence: { text: 'page' }, statement: ask('done', { expect: 'the PDF is saved' }) });
    expect(r.probability).toBe(0.9);
    expect(seen).toMatchObject({ url: 'https://api.openai.com/v1/decisions', provider: 'openai' });
    expect(seen?.body.model).toBe('gpt-6-luna');
    expect(seen?.body.statement).toBe('Is this true now: the PDF is saved?');
  });
  it('templates are fixed strings', () => {
    expect(ask('risk', {})).toBe(TEMPLATES.risk);
    expect(() => ask('target', {})).toThrow();
    expect(THRESHOLDS).toEqual({ choose: 0.8, check: 0.85 });
  });
});
