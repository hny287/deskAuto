/**
 * The loop's contract with the Rust side (mac/src-tauri/src/commands.rs and keys.rs). `tauriIo()` is the real one; tests
 * pass a fake. Keys never appear here: `fetch(provider)` asks Rust to add the key for that provider's host.
 */
import type { OverlayEvent } from '../ui/overlay-state';

export type Timing = { act_ms: number; settle_ms: number; look_ms: number };
export type ApprovalReq = { need: 'approval'; id: number; element: number | null; summary: string; detail: string; kind: string; via: unknown };
export type Need = ApprovalReq | { need: 'escalate'; app: string } | { need: 'user'; message: string } | { need: 'confirm'; what: string };
export type ToolResult = {
  ok: boolean; text: string; timing: Timing; pointer: [number, number] | null; change: string | null;
  screenshot: { id: string; media_type: string; data_b64: string; w: number; h: number } | null; needs: Need | null; data: Record<string, unknown> | null;
};
export type Call = { name: string; args: Record<string, unknown> };
export type ToolSpec = { description: string; inputSchema: Record<string, unknown> };
export type RunInfo = { run: string; target_window: number; app: string; unattended: boolean };
export type Outcome = 'approved' | 'cancelled' | 'timed_out';

export interface MacIo {
  toolSpecs(): Promise<Record<string, ToolSpec>>;
  tool(run: string, call: Call): Promise<ToolResult>;
  runBegin(meta: { text: string; mode: string; source: string; client?: string | null }): Promise<RunInfo>;
  runEnd(run: string, outcome: string): Promise<void>;
  stepSave(run: string, event: Record<string, unknown>, pictureB64?: string): Promise<void>;
  waitMs(ms: number): Promise<void>;
  approvalWait(run: string, id: number): Promise<Outcome>;
  /** A yes/no question to the person (in the chat or the bar). */
  confirm(run: string, question: string): Promise<boolean>;
  /** Tell the person something they have to do (a password, a system dialog). */
  tell(run: string, message: string): Promise<void>;
  fetch(provider: string): (url: string, init?: RequestInit) => Promise<Response>;
  cacheFind(run: string, wording: string): Promise<number | null>;
  cacheLearn(run: string, wording: string, id: number): Promise<void>;
  notesGet(): Promise<string>;
  notesSet(md: string): Promise<void>;
  setting<T>(k: string): Promise<T | null>;
  overlay(e: OverlayEvent): Promise<void>;
  /** Stop the running tool in Rust too (between steps, and any wait). */
  stop?(run: string): Promise<void>;
  /** Resume after the person took over. */
  resume?(run: string): Promise<void>;
}

/** A fetch whose response body streams from Rust over a Channel (raw chunks, then {end} or {error}). */
function rustFetch(provider: string, invoke: typeof import('@tauri-apps/api/core').invoke, Channel: typeof import('@tauri-apps/api/core').Channel) {
  return async (url: string, init: RequestInit = {}): Promise<Response> => {
    let push!: (c: Uint8Array) => void, done!: () => void, fail!: (e: Error) => void;
    const body = new ReadableStream<Uint8Array>({
      start(ctrl) {
        push = (c) => ctrl.enqueue(c);
        done = () => ctrl.close();
        fail = (e) => ctrl.error(e);
      },
    });
    const ch = new Channel<ArrayBuffer | { end?: boolean; error?: string }>();
    ch.onmessage = (m) => {
      if (m instanceof ArrayBuffer) push(new Uint8Array(m));
      else if (m && 'error' in m && m.error) fail(new Error(m.error));
      else done();
    };
    const headers = [...new Headers(init.headers).entries()];
    const head = await invoke<{ id: number; status: number; headers: [string, string][] }>('provider_fetch', {
      req: { provider, url, method: init.method ?? 'POST', headers, body: typeof init.body === 'string' ? init.body : init.body ? await new Response(init.body).text() : null },
      onChunk: ch,
    });
    init.signal?.addEventListener('abort', () => void invoke('provider_abort', { id: head.id }), { once: true });
    return new Response(body, { status: head.status, headers: head.headers });
  };
}

export async function tauriIo(ui: { confirm: MacIo['confirm']; tell: MacIo['tell'] }): Promise<MacIo> {
  const { invoke, Channel } = await import('@tauri-apps/api/core');
  return {
    toolSpecs: () => invoke('tool_specs'),
    tool: (run, call) => invoke('tool', { run, call }),
    runBegin: (meta) => invoke('run_begin', { meta }),
    runEnd: (run, outcome) => invoke('run_end', { run, outcome }),
    stepSave: (run, event, pictureB64) => invoke('step_save', { run, event, pictureB64: pictureB64 ?? null }),
    waitMs: (ms) => invoke('wait_ms', { ms }),
    approvalWait: (run, id) => invoke('approval_wait', { run, id }),
    confirm: ui.confirm,
    tell: ui.tell,
    fetch: (provider) => rustFetch(provider, invoke, Channel),
    cacheFind: (run, wording) => invoke('cache_find', { run, wording }),
    cacheLearn: (run, wording, id) => invoke('cache_learn', { run, wording, id }),
    notesGet: () => invoke('notes_get'),
    notesSet: (md) => invoke('notes_set', { md }),
    setting: (k) => invoke('setting_get', { k }),
    overlay: (event) => invoke('overlay', { event }),
    stop: (run) => invoke('run_stop', { run }),
    resume: (run) => invoke('run_input', { run, resume: true }),
  };
}
