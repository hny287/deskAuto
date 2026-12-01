export type EvalTask = { id: string; title: string; layer: string; setup?: string; prompt: string; check: string; timeoutMinutes: number; soak?: boolean };
export type EvalResult = { config: string; task: string; passed: boolean; steps: number; seconds: number; tokens: number; error?: string };
export type EvalArgs = { configs?: string[]; soak: boolean; only?: string[] };

export function parseArgs(argv: string[]): EvalArgs {
  const val = (flag: string) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1]?.split(',').filter(Boolean) : undefined; };
  return { configs: val('--configs'), soak: argv.includes('--soak'), only: val('--tasks') };
}

export function selectTasks(tasks: EvalTask[], o: { soak?: boolean; only?: string[] }): EvalTask[] {
  return tasks.filter((t) => (o.only ? o.only.includes(t.id) : !t.soak || o.soak));
}

export function summarise(results: EvalResult[]) {
  const by = new Map<string, EvalResult[]>();
  for (const r of results) by.set(r.config, [...(by.get(r.config) ?? []), r]);
  return [...by].map(([config, rs]) => {
    const passed = rs.filter((r) => r.passed).length;
    const avg = (k: 'steps' | 'seconds') => Math.round(rs.reduce((n, r) => n + r[k], 0) / rs.length);
    return { config, passed, total: rs.length, passRate: passed / rs.length, avgSteps: avg('steps'), avgSeconds: avg('seconds'), tokens: rs.reduce((n, r) => n + r.tokens, 0) };
  });
}
