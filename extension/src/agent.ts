/**
 * The agent loop for Your Chrome, run by the extension next to the shared tab (bundled into extension/panel/agent.js).
 * The server sends agent-run (instructions, the conversation so far, the message, its own tools); the loop thinks with a
 * model that forwards every call to the server (keys stay there), runs ask_user and the notebook on the server, and does
 * everything on the page itself: one direct DevTools command at a time, each with a time limit, no Playwright.
 * Its progress goes back as AI SDK stream parts (lib/ext-agent.ts turns them into the session's steps).
 */
import { jsonSchema, stepCountIs, streamText, tool, type ModelMessage, type ToolSet } from 'ai';
import {
  clickInPage, describeChange, fillInPage, focusSelectInPage, formatElements, keyInPage, pageInfo, pointInPage,
  resolveInPage, scrollInPage, settleInPage, snapshotInPage, targetInPage, watchInPage, type Change,
} from '@/lib/tools/in-page';

type Msg = Record<string, unknown> & { type: string };
export type AgentIo = {
  send: (m: Msg) => void;
  /** A DevTools command on the shared tab (chrome.debugger.sendCommand). */
  cdp: (method: string, params?: object) => Promise<Record<string, unknown>>;
  /** Attach the debugger (the halo and pill show), and let go when the task ends. */
  attach: () => Promise<void>;
  detach: () => Promise<void>;
  /** Browser tools turned off in this browser's settings (src/settings.tsx). */
  toolsOff?: () => Promise<string[]>;
};

const STEP_MS = 10_000;
const QUIET_MS = 500, SETTLE_MAX_MS = 4000;
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const cleanRef = (ref: string) => ref.replace(/[^\w-]/g, '');

/** Never wait forever on the page: a command it does not answer fails with a clear message. */
function timed<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, no) => { t = setTimeout(() => no(new Error(`The page did not answer (${what}) within ${ms / 1000} s.`)), ms); })]).finally(() => clearTimeout(t));
}

const KEYS: Record<string, [number, string?]> = {
  Enter: [13, '\r'], Tab: [9], Escape: [27], Backspace: [8], Delete: [46], Space: [32, ' '],
  ArrowUp: [38], ArrowDown: [40], ArrowLeft: [37], ArrowRight: [39], PageUp: [33], PageDown: [34], Home: [36], End: [35],
};
const MODS: Record<string, number> = { Alt: 1, Control: 2, Ctrl: 2, Meta: 4, Cmd: 4, Shift: 8 };

/** The browser controls: each acts on the tab directly and says what changed. */
function page(io: AgentIo) {
  async function run<A, R>(fn: (a: A) => R, arg?: A, ms = STEP_MS, what = 'reading the page'): Promise<Awaited<R>> {
    const expression = `(${fn.toString()})(${arg === undefined ? '' : JSON.stringify(arg)})`;
    const r = await timed(io.cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }), ms, what);
    const ex = r.exceptionDetails as { exception?: { description?: string }; text?: string } | undefined;
    if (ex) throw new Error((ex.exception?.description ?? ex.text ?? 'The page refused.').split('\n')[0].replace(/^Error: /, ''));
    return (r.result as { value?: unknown } | undefined)?.value as Awaited<R>;
  }
  const visible = () => run(() => document.visibilityState === 'visible').catch(() => false);
  async function loaded() {
    for (const t0 = Date.now(); Date.now() - t0 < 15_000; await sleep(250)) {
      const i = await run(pageInfo, undefined, 2_000).catch(() => null); // a page that is still swapping documents does not answer
      if (i && i.ready !== 'loading') return i;
    }
    return run(pageInfo, undefined, 2_000).catch(() => ({ url: '', title: '', ready: '' }));
  }
  async function changed() {
    const r = await run(settleInPage, { quiet: QUIET_MS, max: SETTLE_MAX_MS }, SETTLE_MAX_MS + 4_000).catch(() => null) as Change | null;
    return r ? describeChange(r) : describeChange(null, await loaded()); // null: another page loaded
  }
  async function key(name: string) {
    const parts = name.split('+');
    const k = parts.pop()!;
    const modifiers = parts.reduce((m, p) => m | (MODS[p] ?? 0), 0);
    const [code, text] = KEYS[k] ?? [k.toUpperCase().charCodeAt(0), k.length === 1 ? k : undefined];
    const typed = modifiers & 6 ? undefined : text; // Control/Meta shortcuts type nothing
    const base = { key: k === 'Space' ? ' ' : k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k, windowsVirtualKeyCode: code, modifiers };
    await timed(io.cdp('Input.dispatchKeyEvent', { ...base, type: typed ? 'keyDown' : 'rawKeyDown', ...(typed ? { text: typed } : {}) }), 5_000, `pressing ${name}`);
    await timed(io.cdp('Input.dispatchKeyEvent', { ...base, type: 'keyUp' }), 5_000, `pressing ${name}`);
  }
  async function find(ref: string) {
    if (!(await run(resolveInPage, ref))) throw new Error(`Element ${ref} is no longer on the page: read the page again.`);
    const t = await run(targetInPage, ref);
    if (!t) throw new Error(`Element ${ref} is no longer on the page: read the page again.`);
    await run(pointInPage, ref, 3_000).catch(() => {}); // the cursor, for the person watching
    await run(watchInPage).catch(() => {});
    return t;
  }
  const NOT_ON_SCREEN = 'Done from inside the page (the tab is not on screen). If nothing changed, ask the user to bring the tab to the front.';

  return {
    async read(maxChars = 8000) {
      const snap = await run(snapshotInPage, maxChars);
      const i = await run(pageInfo);
      return { url: i.url, title: i.title, text: snap.text, elements: formatElements(snap.elements) };
    },
    async click(ref: string) {
      ref = cleanRef(ref);
      const t = await find(ref);
      if (!t.visible) await run(clickInPage, ref);
      else for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
        await timed(io.cdp('Input.dispatchMouseEvent', { type, x: t.x, y: t.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 }), 5_000, 'the click');
      }
      return { ok: true, change: await changed(), ...(t.visible ? {} : { note: NOT_ON_SCREEN }) };
    },
    async fill(ref: string, text: string, submit?: boolean) {
      ref = cleanRef(ref);
      const t = await find(ref);
      // Passwords only ever go in through the Vault, so they never reach the log.
      if (t.password) return { ok: false, error: 'This is a password field. Never type passwords yourself: ask the user to type it in the tab, with ask_user.' };
      if (!t.visible) await run(fillInPage, { ref, text, submit: !!submit });
      else {
        await run(focusSelectInPage, ref);
        if (text) await timed(io.cdp('Input.insertText', { text }), 5_000, 'typing');
        else await key('Backspace');
        if (submit) await key('Enter');
      }
      return { ok: true, change: await changed(), ...(t.visible ? {} : { note: NOT_ON_SCREEN }) };
    },
    async press(name: string) {
      await run(watchInPage).catch(() => {});
      if (await visible()) await key(name);
      else await run(keyInPage, name.split('+').pop()!);
      return { ok: true, change: await changed() };
    },
    async scroll(down: boolean) {
      const r = await run(scrollInPage, down);
      await sleep(300);
      return { ok: true, ...(r.atEnd ? { note: down ? 'Already at the bottom.' : 'Already at the top.' } : {}) };
    },
    async open(url: string) {
      await timed(io.cdp('Page.navigate', { url: /^[a-z]+:/i.test(url) ? url : `https://${url}` }), STEP_MS, 'opening the page');
      const i = await loaded();
      return { title: i.title, url: i.url };
    },
    async screenshot() {
      const i = await run(pageInfo);
      const r = await timed(io.cdp('Page.captureScreenshot', { format: 'jpeg', quality: 60 }), STEP_MS, 'the screenshot');
      return { __workspaceMedia: true as const, text: `${i.title} (${i.url})`, mediaType: 'image/jpeg', data: String(r.data) };
    },
  };
}

const schema = <T,>(properties: Record<string, object>, required: string[] = []) => jsonSchema<T>({ type: 'object', properties, required, additionalProperties: false } as never);

function browserTools(io: AgentIo): ToolSet {
  const p = page(io);
  return {
    browser_read: tool({
      description: 'Read the current page: its text and its interactive elements, each with a ref (e1, e2, …) to use with browser_click and browser_fill. Refs change after each read.',
      inputSchema: schema<{ maxChars?: number }>({ maxChars: { type: 'integer', minimum: 500, maximum: 50_000 } }),
      execute: ({ maxChars }: { maxChars?: number }) => p.read(maxChars),
    }),
    browser_click: tool({
      description: 'Click an element by its ref from the latest browser_read. Says what changed on the page.',
      inputSchema: schema<{ ref: string }>({ ref: { type: 'string' } }, ['ref']),
      execute: ({ ref }: { ref: string }) => p.click(ref),
    }),
    browser_fill: tool({
      description: 'Type text into a field by its ref from the latest browser_read, replacing what is there. Set submit to press Enter afterwards.',
      inputSchema: schema<{ ref: string; text: string; submit?: boolean }>({ ref: { type: 'string' }, text: { type: 'string' }, submit: { type: 'boolean' } }, ['ref', 'text']),
      execute: ({ ref, text, submit }: { ref: string; text: string; submit?: boolean }) => p.fill(ref, text, submit),
    }),
    browser_press: tool({
      description: 'Press a key or shortcut on the current page, e.g. Enter, Escape, Tab, ArrowDown, Control+A.',
      inputSchema: schema<{ key: string }>({ key: { type: 'string', minLength: 1, maxLength: 40 } }, ['key']),
      execute: ({ key }: { key: string }) => p.press(key),
    }),
    browser_scroll: tool({
      description: 'Scroll the current page up or down by about one screen, then use browser_read.',
      inputSchema: schema<{ direction: 'up' | 'down' }>({ direction: { type: 'string', enum: ['up', 'down'] } }, ['direction']),
      execute: ({ direction }: { direction: 'up' | 'down' }) => p.scroll(direction === 'down'),
    }),
    browser_open: tool({
      description: 'Open a URL in this tab. Then use browser_read to see the page.',
      inputSchema: schema<{ url: string }>({ url: { type: 'string', minLength: 1 } }, ['url']),
      execute: ({ url }: { url: string }) => p.open(url),
    }),
    browser_screenshot: tool({
      description: 'See the current page as an image (layout, images, charts, anything browser_read text misses).',
      inputSchema: schema<Record<string, never>>({}),
      execute: () => p.screenshot(),
      toModelOutput: ({ output }) => {
        const o = output as { text: string; data: string; mediaType: string };
        return { type: 'content', value: [{ type: 'text', text: o.text }, { type: 'image-data', data: o.data, mediaType: o.mediaType }] };
      },
    }),
  };
}

/** Runs the agent for agent-run messages; hand it every agent-* message from the server. */
export function createAgentRunner(io: AgentIo) {
  const runs = new Map<string, AbortController>();
  const models = new Map<string, ReadableStreamDefaultController<unknown>>();
  const tools = new Map<string, { ok: (v: unknown) => void; no: (e: Error) => void }>();

  /** The model: every call goes to the server, which makes it with the session's model and streams the parts back. */
  const proxy = (runId: string) => ({
    specificationVersion: 'v4' as const, provider: 'deskauto', modelId: 'server', supportedUrls: {},
    doGenerate: () => Promise.reject(new Error('Only streaming is used.')),
    async doStream(options: Record<string, unknown>) {
      const callId = crypto.randomUUID();
      const { abortSignal, ...rest } = options as { abortSignal?: AbortSignal };
      const stream = new ReadableStream({
        start: (c) => { models.set(callId, c); },
        cancel: () => { models.delete(callId); io.send({ type: 'agent-model-abort', callId }); },
      });
      abortSignal?.addEventListener('abort', () => {
        const c = models.get(callId);
        models.delete(callId);
        io.send({ type: 'agent-model-abort', callId });
        try { c?.error(new DOMException('Stopped.', 'AbortError')); } catch { /* closed */ }
      }, { once: true });
      io.send({ type: 'agent-model', runId, callId, options: rest });
      return { stream };
    },
  });

  function serverTools(runId: string, specs: Record<string, { description: string; inputSchema: object }>): ToolSet {
    return Object.fromEntries(Object.entries(specs).map(([name, spec]) => [name, tool({
      description: spec.description,
      inputSchema: jsonSchema<Record<string, unknown>>(spec.inputSchema as never),
      execute: (args, { toolCallId }) => new Promise((ok, no) => {
        tools.set(toolCallId, { ok, no });
        io.send({ type: 'agent-tool', runId, callId: toolCallId, name, args });
      }),
    })]));
  }

  async function start(m: Msg) {
    const runId = String(m.runId);
    for (const ac of runs.values()) ac.abort(); // one task at a time in a tab
    const ac = new AbortController();
    runs.set(runId, ac);
    let messages: unknown[] = [];
    let error: string | undefined;
    try {
      await io.attach();
      // tools the preset turns off (from the server) and those turned off in this browser's settings
      const off = new Set([...((m.disabled as string[] | undefined) ?? []), ...(await io.toolsOff?.().catch(() => []) ?? [])]);
      const result = streamText({
        model: proxy(runId) as never,
        system: String(m.instructions ?? ''),
        messages: [...((m.history as ModelMessage[]) ?? []), { role: 'user', content: String(m.text ?? '') }],
        tools: Object.fromEntries(Object.entries({ ...browserTools(io), ...serverTools(runId, (m.tools ?? {}) as never) }).filter(([name]) => !off.has(name))),
        stopWhen: stepCountIs(Number(m.maxSteps) || 200),
        maxRetries: 1,
        abortSignal: ac.signal,
      });
      for await (const part of result.fullStream as AsyncIterable<Record<string, unknown>>) {
        if (!['text-delta', 'reasoning-delta', 'tool-call', 'tool-result', 'tool-error', 'finish-step', 'error'].includes(String(part.type))) continue;
        io.send({ type: 'agent-part', runId, part: 'error' in part ? { ...part, error: message(part.error) } : part });
      }
      messages = await result.responseMessages; // every step's messages: the conversation for the next message
    } catch (e) {
      if (!ac.signal.aborted) error = message(e);
    } finally {
      runs.delete(runId);
      io.send({ type: 'agent-end', runId, messages, ...(error ? { error } : {}) });
      if (!runs.size) await io.detach().catch(() => {});
    }
  }

  return {
    onMessage(m: Msg) {
      switch (m.type) {
        case 'agent-run': void start(m); return;
        case 'agent-stop': runs.get(String(m.runId))?.abort(); return;
        case 'agent-model-part': {
          const part = m.part as Record<string, unknown>;
          if (part.type === 'response-metadata' && part.timestamp) part.timestamp = new Date(String(part.timestamp));
          try { models.get(String(m.callId))?.enqueue(part); } catch { /* stopped */ }
          return;
        }
        case 'agent-model-end': { const c = models.get(String(m.callId)); models.delete(String(m.callId)); try { c?.close(); } catch { /* stopped */ } return; }
        case 'agent-model-error': { const c = models.get(String(m.callId)); models.delete(String(m.callId)); try { c?.error(new Error(String(m.message))); } catch { /* stopped */ } return; }
        case 'agent-tool-result': {
          const t = tools.get(String(m.callId));
          tools.delete(String(m.callId));
          if (m.error !== undefined) t?.no(new Error(String(m.error))); else t?.ok(m.result);
          return;
        }
      }
    },
    /** The socket went away: stop whatever is running (its server side ended with it). */
    stopAll() { for (const ac of runs.values()) ac.abort(); for (const t of tools.values()) t.no(new Error('Disconnected.')); tools.clear(); },
  };
}
