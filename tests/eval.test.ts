import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseArgs, selectTasks, summarise, type EvalTask } from '@/scripts/eval-lib';

const tasks = JSON.parse(readFileSync('eval/tasks.json', 'utf8')) as EvalTask[];

describe('eval tasks', () => {
  it('are well formed with unique ids and a check each', () => {
    expect(new Set(tasks.map((t) => t.id)).size).toBe(tasks.length);
    for (const t of tasks) { expect(t.prompt.length).toBeGreaterThan(10); expect(t.check.length).toBeGreaterThan(3); }
  });
  it('cover every tool layer', () => {
    expect(new Set(tasks.map((t) => t.layer))).toEqual(new Set(['shell', 'browser', 'screen', 'memory']));
  });
  it('leave the 2-hour soak out unless asked', () => {
    expect(selectTasks(tasks, {}).map((t) => t.id)).not.toContain('soak');
    expect(selectTasks(tasks, { soak: true }).map((t) => t.id)).toContain('soak');
    expect(selectTasks(tasks, { only: ['web-form'] }).map((t) => t.id)).toEqual(['web-form']);
  });
});

describe('eval arguments and summary', () => {
  it('parses flags', () => {
    expect(parseArgs(['--configs', 'a,b', '--soak', '--tasks', 'x'])).toEqual({ configs: ['a', 'b'], soak: true, only: ['x'] });
    expect(parseArgs([])).toEqual({ configs: undefined, soak: false, only: undefined });
  });
  it('reports pass rate, steps and tokens per configuration', () => {
    const s = summarise([
      { config: 'A', task: 't1', passed: true, steps: 4, seconds: 30, tokens: 1000 },
      { config: 'A', task: 't2', passed: false, steps: 10, seconds: 90, tokens: 3000, error: 'x' },
      { config: 'B', task: 't1', passed: true, steps: 2, seconds: 10, tokens: 500 },
    ]);
    expect(s).toEqual([
      { config: 'A', passed: 1, total: 2, passRate: 0.5, avgSteps: 7, avgSeconds: 60, tokens: 4000 },
      { config: 'B', passed: 1, total: 1, passRate: 1, avgSteps: 2, avgSeconds: 10, tokens: 500 },
    ]);
  });
});
