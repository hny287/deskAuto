/**
 * The hidden main web view (spec 7): it never closes and runs the agent loop. Requests come from the command bar and
 * the chat ("ask"); Stop and the user taking over come from Rust ("shortcut", "run-input"); every step is passed on
 * to the chat window as it happens ("step").
 */
import { report } from '../ui/errors';
import { emitTo, listen } from '@tauri-apps/api/event';
import { createMacRunner, type RunRequest } from '../agent/loop';
import { tauriIo, type MacIo } from '../agent/io';
import { menuModel } from '../ui/model';

let asked = 0;
/** A yes/no question shown in the chat (and the bar); no answer within 2 minutes counts as no. */
async function confirm(run: string, question: string): Promise<boolean> {
  const id = ++asked;
  await emitTo('chat', 'confirm', { run, id, question });
  await emitTo('bar', 'confirm', { run, id, question });
  return new Promise<boolean>((resolve) => {
    const un = listen<{ id: number; yes: boolean }>('confirm-answer', (e) => {
      if (e.payload.id !== id) return;
      void un.then((f) => f());
      resolve(e.payload.yes);
    });
    void io.waitMs(120_000).then(() => resolve(false));
  });
}
const tell = (run: string, message: string) => emitTo('chat', 'tell', { run, message });

const base = await tauriIo({ confirm, tell });
const io: MacIo = {
  ...base,
  stepSave: async (run, event, pic) => {
    await base.stepSave(run, event, pic);
    await emitTo('chat', 'step', { run, event, picture: Boolean(pic) });
    if (task && event.type === 'tool') { task = { ...task, step: task.step + 1, of: Math.max(task.of, task.step + 1) }; refreshMenu(); }
  },
};
const runner = createMacRunner(io);
const { invoke: call } = await import('@tauri-apps/api/core');

// the menu-bar menu follows the task, the mode and the pause (spec 4.5)
let task: { title: string; step: number; of: number; seconds: number } | null = null;
let update: string | null = null;
let mode: 'do' | 'show' | 'confirm' = ((await io.setting<string>('default_mode')) as 'do' | 'show' | 'confirm') ?? 'do';
const refreshMenu = () => void call('menu_set', { items: menuModel({ task, mode, tunnel: null, server: { linked: false }, update }) }).catch((e: unknown) => report(e));
refreshMenu();
await listen<{ latest: string }>('update-available', (e) => { update = e.payload.latest; refreshMenu(); });
await listen<string>('menu', async (e) => {
  const id = e.payload;
  if (id.startsWith('mode_')) {
    mode = id.slice(5) as typeof mode;
    await call('setting_set', { k: 'default_mode', v: mode });
    refreshMenu();
  } else if (id === 'update') {
    await call('window_open', { which: 'settings#check' });
  } else if (id === 'pause_hour') {
    await call('setting_set', { k: 'paused_until', v: Date.now() + 3_600_000 });
  }
});

await listen<RunRequest>('ask', async (e) => {
  const paused = (await io.setting<number>('paused_until')) ?? 0;
  if (paused > Date.now()) {
    await emitTo('chat', 'tell', { run: '', message: 'DeskAuto is paused for an hour (from the menu bar).' });
    return;
  }
  if (runner.busy && runner.current && /^(continue|go on|resume|carry on)\.?$/i.test(e.payload.text.trim())) {
    await io.resume?.(runner.current);
    return;
  }
  if (runner.busy) {
    await emitTo('chat', 'tell', { run: '', message: 'DeskAuto is already working on something: stop it first (esc esc).' });
    return;
  }
  task = { title: e.payload.text, step: 0, of: 0, seconds: 0 };
  refreshMenu();
  const out = await runner.run({ ...e.payload, mode: e.payload.mode ?? mode, source: e.payload.source ?? 'local' });
  task = null;
  refreshMenu();
  await emitTo('chat', 'run-end', out);
  await emitTo('bar', 'run-end', out);
});
await listen<string>('shortcut', (e) => {
  if (e.payload === 'stop') runner.stop();
});
await listen<{ run: string; signal: 'pause' | 'stop' }>('run-input', async (e) => {
  if (e.payload.signal === 'stop') runner.stop();
  else await emitTo('chat', 'tell', { run: e.payload.run, message: 'Paused: you took over. Say “continue” when you’re ready.' });
});

// hold to talk (spec 4.1): press records, release turns it into text for the bar, which sends it after a short cancel window
const { invoke } = await import('@tauri-apps/api/core');
await listen<{ down: boolean }>('talk', async (e) => {
  try {
    if (e.payload.down) await invoke('voice_start');
    else {
      const t = await invoke<{ text: string }>('voice_stop');
      await emitTo('bar', 'transcript', { text: t.text, final: true });
    }
  } catch (err) {
    await emitTo('bar', 'transcript', { text: '', final: true, error: String(err) });
  }
});

// the task suite (spec 12; eval/mac-tasks.json): run on the owner's Mac before a release, results in the chat
await listen<{ ownerAllowsIrreversible: boolean }>('suite', async (e) => {
  const { runSuite } = await import('../agent/suite');
  const tasks = (await import('../../../../eval/mac-tasks.json')).default as import('../agent/suite').SuiteTask[];
  const out = await runSuite(tasks, {
    ownerAllowsIrreversible: e.payload.ownerAllowsIrreversible,
    run: async (t) => {
      const events: { type: string; ok?: boolean; summary?: string }[] = [];
      const local: MacIo = { ...io, stepSave: async (run, ev, pic) => { events.push(ev as never); await io.stepSave(run, ev, pic); } };
      const r = await createMacRunner(local).run({ text: t.text, mode: t.id.startsWith('show-me') ? 'show' : 'do', source: 'local' });
      let checked = false;
      if (t.check.kind === 'ax' && r.run) {
        const found = await io.tool(r.run, { name: 'mac_find', args: { query: t.check.query } }).catch(() => null);
        checked = Boolean(found?.ok && !found.text.startsWith('Nothing matches'));
      }
      return { status: r.status, events, checked };
    },
  });
  await emitTo('chat', 'tell', { run: '', message: `Suite: ${out.summary.passed}/${out.summary.ran} passed, ${out.summary.wrongTarget} wrong-target actions. ${JSON.stringify(out.summary.byApp)} (file and script checks are manual: CHECKLIST.md)` });
});
