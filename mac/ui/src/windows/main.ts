/**
 * The hidden main web view (spec 7): it never closes and runs the agent loop. Requests come from the command bar and
 * the chat ("ask"); Stop and the user taking over come from Rust ("shortcut", "run-input"); every step is passed on
 * to the chat window as it happens ("step").
 */
import { emitTo, listen } from '@tauri-apps/api/event';
import { createMacRunner, type RunRequest } from '../agent/loop';
import { tauriIo, type MacIo } from '../agent/io';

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
  },
};
const runner = createMacRunner(io);

await listen<RunRequest>('ask', async (e) => {
  if (runner.busy) {
    await emitTo('chat', 'tell', { run: '', message: 'DeskAuto is already working on something: stop it first (esc esc).' });
    return;
  }
  const out = await runner.run({ ...e.payload, source: e.payload.source ?? 'local' });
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
