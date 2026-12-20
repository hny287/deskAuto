/**
 * Every window reports its failures instead of hiding them: uncaught errors and rejected promises go to Rust
 * (Settings › Check › Copy diagnostics) and to the small banner `useErrors` shows.
 */
import { invoke } from '@tauri-apps/api/core';

const listeners = new Set<(m: string) => void>();
export function report(e: unknown, where = '') {
  const m = `${where ? `${where}: ` : ''}${e instanceof Error ? e.message : String(e)}`;
  void invoke('diag_log', { message: m }).catch(() => {});
  listeners.forEach((f) => f(m));
}
export const onReport = (f: (m: string) => void) => { listeners.add(f); return () => listeners.delete(f); };

addEventListener('error', (e) => report(e.error ?? e.message, 'error'));
addEventListener('unhandledrejection', (e) => report(e.reason, 'unhandled'));

/** invoke, but a failure is reported (and rethrown). */
export async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    report(e, cmd);
    throw e;
  }
}
