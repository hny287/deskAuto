/**
 * pnpm eval [--configs <id|name>,…] [--tasks id,…] [--soak]
 * Runs each task on a fresh desktop for each model configuration and checks the result
 * with a shell command inside the desktop. Writes eval/results-<date>.json.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { listConfigs } from '../lib/providers/configs.ts';
import { startRun, stopRun } from '../lib/runs.ts';
import { createSession, killSession } from '../lib/sessions.ts';
import { parseArgs, selectTasks, summarise, type EvalResult, type EvalTask } from './eval-lib.ts';

const args = parseArgs(process.argv.slice(2));
const tasks = selectTasks(JSON.parse(readFileSync('eval/tasks.json', 'utf8')) as EvalTask[], args);
const all = await listConfigs();
const configs = args.configs
  ? all.filter((c) => args.configs!.includes(c.id) || args.configs!.includes(c.name))
  : all.filter((c) => c.enabled && c.vision);
const targets = configs.length ? configs.map((c) => ({ id: c.id, name: c.name })) : [{ id: undefined, name: 'environment (AGENT_MODEL)' }];

const results: EvalResult[] = [];
for (const target of targets) {
  for (const task of tasks) {
    const t0 = Date.now();
    const r: EvalResult = { config: target.name, task: task.id, passed: false, steps: 0, seconds: 0, tokens: 0 };
    process.stdout.write(`${target.name} · ${task.id} … `);
    const s = await createSession({ title: `eval ${task.id}`, modelConfigId: target.id }).catch((e: Error) => { r.error = e.message; return null; });
    if (s) {
      try {
        // the harness's own setup and checks are trusted (the agent's command blocklist would refuse e.g. the CDP check)
        if (task.setup) await (await s.sandbox!.trusted.spawnTrusted(task.setup)).wait();
        await startRun(s.id, task.prompt);
        const deadline = t0 + task.timeoutMinutes * 60_000;
        while ((s.status === 'running' || s.status === 'waiting_for_user') && Date.now() < deadline) await new Promise((res) => setTimeout(res, 1000));
        if (s.run) { stopRun(s.id); r.error = 'timed out'; }
        const check = await (await s.sandbox!.trusted.spawnTrusted(task.check)).wait();
        r.passed = check.exitCode === 0;
        const ev = s.events.since(0);
        r.steps = ev.filter((e) => e.type === 'usage').length;
        r.tokens = ev.reduce((n, e) => (e.type === 'usage' ? n + e.inputTokens + e.outputTokens : n), 0);
        const err = ev.find((e) => e.type === 'error');
        if (err && err.type === 'error') r.error ??= err.message;
      } catch (e) {
        r.error = (e as Error).message;
      } finally {
        await killSession(s.id);
      }
    }
    r.seconds = Math.round((Date.now() - t0) / 1000);
    results.push(r);
    console.log(r.passed ? `pass (${r.steps} steps, ${r.seconds}s)` : `FAIL${r.error ? `: ${r.error.slice(0, 120)}` : ''}`);
  }
}

mkdirSync('eval', { recursive: true });
const file = `eval/results-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), results, summary: summarise(results) }, null, 2));
console.table(summarise(results));
console.log(`Saved ${file}`);
process.exit(0);
