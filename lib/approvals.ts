/** Pending questions to the user (ask_user) and write-tool approvals, keyed by tool call id. */
const g = globalThis as typeof globalThis & { __cuaWaits?: Map<string, (v: unknown) => void> };
const waits = (g.__cuaWaits ??= new Map());

export function waitFor(callId: string, signal?: AbortSignal): Promise<unknown> {
  return new Promise((resolve, reject) => {
    waits.set(callId, resolve);
    signal?.addEventListener('abort', () => { waits.delete(callId); reject(new Error('The run was stopped before the user answered.')); }, { once: true });
  });
}

/** Deliver an answer. False when nothing is waiting for this id. */
export function answer(callId: string, value: unknown): boolean {
  const resolve = waits.get(callId);
  if (!resolve) return false;
  waits.delete(callId);
  resolve(value);
  return true;
}

export const pending = () => [...waits.keys()];
