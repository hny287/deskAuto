/**
 * The agent loop for Your Chrome, run by the extension next to the shared tab (bundled into extension/panel/agent.js).
 * The server sends agent-run (instructions, the conversation so far, the message, its own tools); the loop thinks with a
 * model that forwards every call to the server (keys stay there), runs ask_user and the notebook on the server, and does
 * everything on the page itself: one direct DevTools command at a time, each with a time limit, no Playwright.
 * Its progress goes back as AI SDK stream parts (lib/ext-agent.ts turns them into the session's steps).
 */
import { jsonSchema, stepCountIs, streamText, tool, type ModelMessage, type ToolSet } from 'ai';
import { articleTextInPage, pasteInPage, clickInPage, keyInPage, linkInPage, pageInfo, pointInPage, scrollInPage, targetInPage } from '@/lib/tools/in-page';
import { createAx, type Mouse } from './ax';

type Msg = Record<string, unknown> & { type: string };
export type AgentIo = {
  send: (m: Msg) => void;
  /** A DevTools command on the shared tab (chrome.debugger.sendCommand). */
  cdp: (method: string, params?: object) => Promise<Record<string, unknown>>;
  /** Attach the debugger (the halo and pill show), and let go when the task ends. */
  attach: () => Promise<void>;
  detach: () => Promise<void>;
  /** A task ended: keep the debugger on the tab (the session stays connected until it is closed), hide the working halo and pill. */
  idle?: () => Promise<void>;
  /** The current step in words, for the corner card on the page: its number and when the task began. */
  status?: (s: { text: string; n: number; t0: number }) => void;
  /** Browser tools turned off in this browser's settings (src/settings.tsx). */
  toolsOff?: () => Promise<string[]>;
  /** Files the person attached in the side panel, for browser_upload (they stay in the browser). */
  files?: () => Promise<{ name: string; type: string; data: string }[]>;
  /** Put text and a rich (HTML) version on the system clipboard, for a real paste. */
  copy?: (html: string, text: string) => Promise<void>;
  mac?: () => Promise<boolean>;
  /** Move the mouse and type like a person (this browser's settings; on unless turned off). */
  human?: () => Promise<boolean>;
  /** The tabs of the DeskAuto group: the shared tab and the ones the agent opened. cdp goes to the one in use. */
  tabs?: {
    list: () => Promise<TabInfo[]>;
    open: (url: string) => Promise<TabInfo>;
    use: (tabId: number) => Promise<TabInfo>;
    close: (tabId: number) => Promise<void>;
  };
};

export type TabInfo = { id: number; title: string; url: string; inUse: boolean; shared: boolean };
const STEP_MS = 10_000;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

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

/**
 * The browser controls. The page is read as Chrome's accessibility tree and acted on by id (src/ax.ts, ported from
 * browser-use); every action answers with what happened (navigated / page changed / no change) and the page as it is
 * now, so the agent does not spend a model call on a separate look.
 */
type ServerCall = (name: string, args: unknown) => Promise<unknown>;

function page(io: AgentIo, human = false, server?: ServerCall) {
  const cdp = (method: string, params?: object) => timed(io.cdp(method, params), STEP_MS, method);
  async function run<A, R>(fn: (a: A) => R, arg?: A, ms = STEP_MS): Promise<Awaited<R>> {
    const expression = `(${fn.toString()})(${arg === undefined ? '' : JSON.stringify(arg)})`;
    const r = await timed(io.cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }), ms, 'the page');
    const ex = r.exceptionDetails as { exception?: { description?: string }; text?: string } | undefined;
    if (ex) throw new Error((ex.exception?.description ?? ex.text ?? 'The page refused.').split('\n')[0].replace(/^Error: /, ''));
    return (r.result as { value?: unknown } | undefined)?.value as Awaited<R>;
  }
  /**
   * The pointer goes to x, y like a hand: a gently curved path that speeds up and slows into the target (minimum-jerk
   * timing), through real mouse moves, with the agent's cursor drawn along it. Off (settings): the cursor just glides.
   */
  let at: { x: number; y: number } | null = null;
  async function move(x: number, y: number) {
    if (!human) { await run(pointInPage, { x, y }, 3_000).catch(() => {}); return; }
    const from = at ?? await run(pageInfo, undefined, 2_000).then((i) => ({ x: i.w / 2, y: i.h / 2 }), () => ({ x, y }));
    const dx = x - from.x, dy = y - from.y, dist = Math.hypot(dx, dy);
    if (dist >= 2) {
      const ms = Math.min(650, 150 + dist * 0.35), steps = Math.max(8, Math.min(28, Math.round(ms / 22)));
      const bend = (Math.random() - 0.5) * Math.min(120, dist * 0.25); // a hand never moves in a straight line
      const cx = from.x + dx / 2 - (dy / dist) * bend, cy = from.y + dy / 2 + (dx / dist) * bend;
      for (let k = 1; k <= steps; k++) {
        const t = k / steps, e = t * t * t * (10 - 15 * t + 6 * t * t);
        const px = (1 - e) * (1 - e) * from.x + 2 * (1 - e) * e * cx + e * e * x;
        const py = (1 - e) * (1 - e) * from.y + 2 * (1 - e) * e * cy + e * e * y;
        await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: px, y: py });
        void run(pointInPage, { x: px, y: py, instant: true }, 1_000).catch(() => {});
        await sleep(ms / steps);
      }
    }
    await run(pointInPage, { x, y, instant: true, ring: true }, 1_000).catch(() => {});
    at = { x, y };
  }
  const ax = createAx(cdp, { point: (x, y) => run(pointInPage, { x, y }, 3_000), move, human: () => human });
  // The model sees screenshots at most 1280×800: bigger ones are shrunk by the model's API without telling us, and its
  // clicks then land off target. We shrink them ourselves and map the model's picture positions back to the page.
  let pictureScale = 1;
  const toPage = (v: number) => v / pictureScale;
  const visible = () => run(() => document.visibilityState === 'visible').catch(() => false);
  const idOf = (ref: string | number) => {
    const id = Number(String(ref).replace(/[^\d]/g, ''));
    if (!id) throw new Error(`"${ref}" is not an id from the page state: use the number in brackets, e.g. 1400 for [1400].`);
    return id;
  };
  async function key(name: string) {
    const parts = name.split('+');
    const k = parts.pop()!;
    const modifiers = parts.reduce((m, p) => m | (MODS[p] ?? 0), 0);
    const [code, text] = KEYS[k] ?? [k.toUpperCase().charCodeAt(0), k.length === 1 ? k : undefined];
    const typed = modifiers & 6 ? undefined : text; // Control/Meta shortcuts type nothing
    const base = { key: k === 'Space' ? ' ' : k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k, windowsVirtualKeyCode: code, modifiers };
    await cdp('Input.dispatchKeyEvent', { ...base, type: typed ? 'keyDown' : 'rawKeyDown', ...(typed ? { text: typed } : {}) });
    await cdp('Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
  }
  /** A small picture of the tab after a step, for the person's chat only (never sent to the model). Skipped when off screen. */
  /**
   * A picture of the tab: captured as it is drawn (no clip, no scale: a scaled capture makes Chrome resize the page for
   * a moment, and a heavy page like Google Sheets re-lays out, which looked like a refresh on every click), then cut
   * and shrunk here. crop: a part of the page in CSS pixels; out: the picture's size in pixels.
   */
  async function capture(i: { w: number; h: number; dpr: number }, out: { w: number; h: number }, quality: number, crop?: { x: number; y: number; width: number; height: number }, ms = STEP_MS) {
    const r = await timed(io.cdp('Page.captureScreenshot', { format: 'jpeg', quality: 92, optimizeForSpeed: true, captureBeyondViewport: false }), ms, 'the picture');
    const bytes = Uint8Array.from(atob(String(r.data)), (c) => c.charCodeAt(0));
    const img = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
    const k = img.width / i.w; // device pixels per CSS pixel, as captured
    const src = crop ? { x: crop.x * k, y: crop.y * k, w: crop.width * k, h: crop.height * k } : { x: 0, y: 0, w: img.width, h: img.height };
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(out.w)), Math.max(1, Math.round(out.h)));
    const g = canvas.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, src.x, src.y, src.w, src.h, 0, 0, canvas.width, canvas.height);
    img.close();
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: quality / 100 });
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let j = 0; j < buf.length; j += 0x8000) bin += String.fromCharCode(...buf.subarray(j, j + 0x8000));
    return btoa(bin);
  }
  let viewport = { w: 0, h: 0 };
  async function view(): Promise<{ __view?: string }> {
    try {
      const i = await run(pageInfo, undefined, 2_000);
      viewport = { w: i.w, h: i.h };
      if (!(await visible())) return {};
      return { __view: await capture(i, { w: i.w / 2, h: i.h / 2 }, 55, undefined, 3_000) };
    } catch { return {}; }
  }
  /** An action's answer: its line, the page now, and the chat's picture. */
  const after = async (line: string, max?: number) => {
    let t = Date.now();
    const state = await ax.state(max);
    ax.timing.lap('look', t);
    t = Date.now();
    const pic = await view();
    ax.timing.lap('picture', t);
    return { line, state, ...pic };
  };
  /** For a key, a scroll or a click at a point (no id): what changed, from a probe before and after. */
  async function around(what: string, body: () => Promise<void>) {
    const before = await ax.probe().catch(() => null);
    let t = Date.now();
    await body();
    ax.timing.lap('act', t);
    ax.acted();
    t = Date.now();
    const settled = await ax.settle(800, 80, Date.now());
    ax.timing.lap('settle', t);
    return after(`[ok] ${what} -> ${ax.change(before, settled.probe)}`);
  }

  type Action = { click?: string | number; type?: { id: string | number; text: string; enter?: boolean }; key?: string; scroll?: 'up' | 'down' };
  const one = async (a: Action): Promise<string> => {
    if (a.click !== undefined) return ax.click(idOf(a.click));
    if (a.type) return ax.type(idOf(a.type.id), a.type.text, !!a.type.enter);
    if (a.key) { const before = await ax.probe().catch(() => null); await key(a.key); ax.acted(); return `[ok] key ${a.key} -> ${ax.change(before, (await ax.settle(800, 80, Date.now())).probe)}`; }
    if (a.scroll) { await run(scrollInPage, a.scroll === 'down'); ax.acted(); return `[ok] scroll ${a.scroll}`; }
    throw new Error('Each action is one of: click, type, key, scroll.');
  };

  return {
    label: (id: string | number) => ax.label(Number(String(id).replace(/\D/g, '')) || 0),
    timing: ax.timing,
    /** Where this step's mouse went, with the page's size, for the replay. */
    pointer: { get: () => { const p = ax.pointer.get(); return p && viewport.w ? { x: Math.round(p.x), y: Math.round(p.y), vw: viewport.w, vh: viewport.h } : null; }, reset: () => ax.pointer.set(null) },
    /** The page as text only (no picture): for the first message of a task. */
    look: (max?: number) => ax.state(max),
    read: async (max?: number) => {
      let t = Date.now();
      const state = await ax.state(max);
      ax.timing.lap('look', t);
      t = Date.now();
      const pic = await view();
      ax.timing.lap('picture', t);
      return { state, ...pic };
    },
    /** The state's lines that match a description ("search box", "Easy Apply"): much smaller than the whole page. */
    async find(query: string) {
      const words = query.toLowerCase().split(/\W+/).filter((w) => w.length > 1);
      const lines = (await ax.state(200_000)).split('\n').filter((l) => /^\*?\[\d+\]/.test(l));
      const hits = lines.map((l) => ({ l, score: words.filter((w) => l.toLowerCase().includes(w)).length })).filter((x) => x.score).sort((a, b) => b.score - a.score).slice(0, 20);
      return { matches: hits.length ? hits.map((x) => x.l).join('\n') : 'Nothing matches: try other words, or browser_read.' };
    },
    click: async (ref: string, m: Mouse = {}) => after(await ax.click(idOf(ref), m)),
    /** Hover: over an element by id, or a point of the latest screenshot. */
    async hover(target: { ref?: string | number; x?: number; y?: number }) {
      if (target.ref !== undefined) return after(await ax.hover(idOf(target.ref)));
      const x = toPage(target.x ?? 0), y = toPage(target.y ?? 0);
      return around(`hover at ${target.x},${target.y}`, async () => { await move(x, y); ax.pointer.set({ x, y }); await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); });
    },
    /** Drag from one element or point to another (sliders, reordering lists, drag-and-drop uploads). */
    async drag(from: { ref?: string | number; x?: number; y?: number }, to: { ref?: string | number; x?: number; y?: number }) {
      if (!(await visible())) return { line: '[failed] The tab is not on screen, so a drag cannot reach it: ask the user to bring the tab to the front.' };
      const where = async (t: { ref?: string | number; x?: number; y?: number }) => (t.ref !== undefined ? ax.pointOf(idOf(t.ref)) : { x: toPage(t.x ?? 0), y: toPage(t.y ?? 0) });
      const a = await where(from), b = await where(to);
      return around('drag', async () => {
        await move(a.x, a.y);
        await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x, y: a.y });
        await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: a.x, y: a.y, button: 'left', clickCount: 1 });
        for (let i = 1; i <= 10; i++) await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x + ((b.x - a.x) * i) / 10, y: a.y + ((b.y - a.y) * i) / 10, button: 'left', buttons: 1 });
        void run(pointInPage, { ...b, instant: true }, 1_000).catch(() => {});
        at = b;
        ax.pointer.set(b);
        await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: b.x, y: b.y, button: 'left', clickCount: 1 });
      });
    },
    scrollTo: async (ref: string | number) => after(await ax.scrollTo(idOf(ref))),
    async wait(seconds: number) {
      await sleep(Math.min(30, Math.max(1, seconds)) * 1000);
      ax.acted();
      return after(`[ok] waited ${seconds} s`);
    },
    /** The main text of an article or post, without menus: for reading long pages. */
    text: (max = 20_000) => run(articleTextInPage, max),
    /** Files into a file field: attached in the side panel (by name), or on the person's computer (by full path). */
    async upload(ref: string | number, names: string[] = [], paths: string[] = []) {
      const id = idOf(ref);
      if (paths.length) return after(await ax.uploadPaths(id, paths));
      const all = (await io.files?.()) ?? [];
      const files = names.map((n) => all.find((f) => f.name === n));
      const missing = names.filter((_, i) => !files[i]);
      if (!names.length || missing.length) return { line: `[failed] ${missing.length ? `No attached file named ${missing.map((m) => `"${m}"`).join(', ')}.` : 'Say which file.'} Attached: ${all.map((f) => f.name).join(', ') || 'none'}. Ask the user to attach it with the paperclip in the DeskAuto panel, or for its full path on their computer.` };
      return after(await ax.upload(id, files as { name: string; type: string; data: string }[]));
    },
    fill: async (ref: string, text: string, submit?: boolean) => after(await ax.type(idOf(ref), text, !!submit)),
    /** Several actions in one step, in order; stops at the first that fails or leaves the page. */
    async many(actions: Action[]) {
      const lines: string[] = [];
      for (const a of actions) {
        try {
          const line = await one(a);
          lines.push(line);
          if (/-> navigated to /.test(line)) { if (a !== actions.at(-1)) lines.push('(stopped: the page changed to another one; the rest were not done)'); break; }
        } catch (e) {
          lines.push(`[failed] ${message(e)}`);
          if (a !== actions.at(-1)) lines.push('(stopped here; the rest were not done)');
          break;
        }
      }
      return after(lines.join('\n'));
    },
    /** Click a point of the screenshot (CSS pixels): for pages drawn on a canvas, like the cells of Google Sheets or a Docs page. */
    async clickAt(px: number, py: number, m: Mouse = {}) {
      if (!(await visible())) return { line: '[failed] The tab is not on screen, so a click at a point cannot reach it: ask the user to bring the tab to the front.' };
      const x = toPage(px), y = toPage(py);
      return around(`click at ${Math.round(px)},${Math.round(py)}`, async () => {
        await ax.mouse(x, y, m);
      });
    },
    /** Type where the cursor is (after a click): Tab and Enter as keys, so a spreadsheet moves to the next cell and row. */
    async type(text: string) {
      // a model sometimes writes the codes out ("Name\\tTitle\\n") instead of the characters: they mean Tab and Enter
      if (!/[\t\n]/.test(text) && /\\[tn]/.test(text)) text = text.replace(/\\t/g, '\t').replace(/\\n/g, '\n');
      if (!(await visible())) return { line: '[failed] The tab is not on screen, so typing cannot reach it: ask the user to bring the tab to the front, or use browser_fill.' };
      return around(`type ${JSON.stringify(text.length > 40 ? `${text.slice(0, 40)}…` : text)}`, async () => {
        for (const part of text.split(/(\t|\n)/)) {
          if (part === '\t') await key('Tab');
          else if (part === '\n') await key('Enter');
          else if (part) await ax.typeText(part);
        }
      });
    },
    async press(name: string) {
      if (!(await visible())) return around(`key ${name} (from inside the page)`, () => run(keyInPage, name.split('+').pop()!));
      return around(`key ${name}`, () => key(name));
    },
    async scroll(down: boolean) {
      const r = await run(scrollInPage, down);
      ax.acted();
      return after(`[ok] scroll ${down ? 'down' : 'up'}${r.atEnd ? (down ? ' (already at the bottom)' : ' (already at the top)') : ''}`);
    },
    async open(url: string) {
      const full = /^[a-z]+:/i.test(url) ? url : `https://${url}`;
      // a link to it on this page: click it, with the cursor, as a person would
      const link = await run(linkInPage, full).catch(() => null);
      const before = await ax.probe().catch(() => null);
      if (link) {
        const p = await run(targetInPage, link);
        if (p?.visible) {
          await run(pointInPage, { x: p.x, y: p.y }, 3_000).catch(() => {});
          for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
        } else await run(clickInPage, link);
      } else await cdp('Page.navigate', { url: full });
      ax.acted();
      const settled = await ax.settle(800, 80, Date.now());
      return after(`[ok] open ${full}${link ? ' (clicked the link to it on the page)' : ''} -> ${ax.change(before, settled.probe)}`);
    },
    /** The tabs of the DeskAuto group: list, open a page in a new one, use one, close one the agent opened. */
    async tabs(action: 'list' | 'open' | 'use' | 'close', o: { url?: string; tab?: number }) {
      if (!io.tabs) return { line: '[failed] Tabs are not available here.' };
      const listing = async () => (await io.tabs!.list()).map((t) => `${t.inUse ? '* ' : '  '}[tab ${t.id}] ${t.title || '(untitled)'} | ${t.url}${t.shared ? ' (the tab the user shared)' : ''}`).join('\n');
      if (action === 'list') return { line: `[ok] tabs in the DeskAuto group (* = in use):\n${await listing()}` };
      if (action === 'open') {
        if (!o.url) return { line: '[failed] Say which page to open (url).' };
        const t = await io.tabs.open(/^[a-z]+:/i.test(o.url) ? o.url : `https://${o.url}`);
        at = null; ax.acted();
        return after(`[ok] opened [tab ${t.id}] in the DeskAuto group, now in use`);
      }
      if (o.tab === undefined) return { line: `[failed] Say which tab (its number from list):\n${await listing()}` };
      if (action === 'use') { const t = await io.tabs.use(o.tab); at = null; ax.acted(); return after(`[ok] now using [tab ${t.id}] ${t.title}`); }
      await io.tabs.close(o.tab);
      at = null;
      return after(`[ok] closed [tab ${o.tab}]; now using the tab marked * below\n${await listing()}`);
    },
    /**
     * Paste the clipboard (what the agent collected, kept on the server) where the cursor is, with a real paste: a
     * table arrives as cells (Google Sheets splits it itself), a cell's own line breaks stay in it. Nothing retyped.
     */
    async paste() {
      if (!server) return { line: '[failed] The clipboard is not available here.' };
      const c = await server('clipboard_read', {}) as { summary: string; tsv: string; html: string };
      if (!c?.tsv) return { line: '[failed] Your clipboard is empty: collect into it with clipboard_add first.' };
      if (!(await visible())) {
        return around(`paste ${c.summary} (from inside the page)`, () => run(pasteInPage, { html: c.html, text: c.tsv }).then(() => {}));
      }
      if (!io.copy) return { line: '[failed] The clipboard is not available here.' };
      await io.copy(c.html, c.tsv);
      const mod = (await io.mac?.().catch(() => false)) ? 4 : 2; // ⌘ on a Mac, Ctrl elsewhere
      return around(`paste ${c.summary}`, async () => {
        await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'v', code: 'KeyV', windowsVirtualKeyCode: 86, modifiers: mod, commands: ['paste'] });
        await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'v', code: 'KeyV', windowsVirtualKeyCode: 86, modifiers: mod });
      });
    },
    /** A close-up of part of the latest screenshot (its pixels): small text, dense tables. */
    async zoom(r: { x: number; y: number; width: number; height: number }) {
      const i = await run(pageInfo);
      const clip = { x: toPage(r.x), y: toPage(r.y), width: Math.max(8, toPage(r.width)), height: Math.max(8, toPage(r.height)) };
      const fit = Math.min(4, 1280 / clip.width, 800 / clip.height); // larger than the page shows it, up to 4x
      const data = await capture(i, { w: clip.width * fit, h: clip.height * fit }, 85, clip);
      return { __workspaceMedia: true as const, text: `A close-up of ${r.x},${r.y} ${r.width}×${r.height} of the last screenshot, enlarged. Its positions are not for browser_click_at: use the full screenshot's.`, mediaType: 'image/jpeg', data };
    },
    async screenshot() {
      const i = await run(pageInfo);
      // at most 1280×800 (a Mac's 2x screen counted as CSS pixels): browser_click_at maps the picture's positions back
      pictureScale = Math.min(1, 1280 / i.w, 800 / i.h);
      const w = Math.round(i.w * pictureScale), h = Math.round(i.h * pictureScale);
      const data = await capture(i, { w, h }, 75);
      return { __workspaceMedia: true as const, text: `${i.title} (${i.url}). The picture is ${w}×${h} pixels: give browser_click_at positions in this picture's pixels.`, mediaType: 'image/jpeg', data };
    },
  };
}

/** What the model gets from a step: the action's line and the page state as plain text; never the chat's picture. */
const forModel = ({ output }: { output: unknown }) => {
  const { __view: _v, __timing: _t, __pointer: _p, line, state, ...rest } = (output ?? {}) as Record<string, unknown>;
  void _v; void _t; void _p;
  const extra = Object.keys(rest).length ? JSON.stringify(rest) : '';
  return { type: 'text' as const, value: [line, extra, state].filter(Boolean).join('\n') };
};

/** A step's JSON for the model, without the trace's own fields. */
const plainJson = ({ output }: { output: unknown }) => {
  const { __timing: _t, __pointer: _p, ...rest } = (output ?? {}) as Record<string, unknown>;
  void _t; void _p;
  return { type: 'json' as const, value: rest as never };
};

const schema = <T,>(properties: Record<string, object>, required: string[] = []) => jsonSchema<T>({ type: 'object', properties, required, additionalProperties: false } as never);
const ID = { type: ['string', 'integer'], description: 'The id in brackets from the page state, e.g. 1400 for [1400]' };
const MOUSE = {
  button: { type: 'string', enum: ['left', 'right'], description: 'right opens a context menu' },
  clicks: { type: 'integer', enum: [1, 2, 3], description: '2 double-clicks (select a word, open an item), 3 triple-clicks (select a line or cell)' },
};
const AT = { type: 'object', additionalProperties: false, description: 'An element by id, or a point of the latest screenshot', properties: { ref: ID, x: { type: 'number', minimum: 0 }, y: { type: 'number', minimum: 0 } } };

function browserTools(io: AgentIo, attached: { name: string; type: string; data: string }[] = [], human = false, server?: ServerCall, p = page(io, human, server)): ToolSet {
  return inOrder(withTiming(p.timing, p.pointer, {
    browser_read: tool({
      description: 'Look at the whole page, not just the part on screen: one line per control, `[id] role "name" = value states`, `## headings` and the text shown, in page order (`*` marks ids new since your last look). Every action already returns this, so read only when you need a fresh look.',
      inputSchema: schema<{ max?: number }>({ max: { type: 'integer', minimum: 1000, maximum: 60_000, description: 'Characters (default 20000, the whole page for most sites); a longer page keeps its top and its last fifth.' } }),
      execute: ({ max }: { max?: number }) => p.read(max),
      toModelOutput: forModel,
    }),
    browser_find: tool({
      description: 'The page state\'s lines that match a description ("search box", "Easy Apply", "Next"): the ids you need without the whole page.',
      inputSchema: schema<{ query: string }>({ query: { type: 'string', minLength: 1, maxLength: 200 } }, ['query']),
      execute: ({ query }: { query: string }) => p.find(query),
      toModelOutput: plainJson,
    }),
    browser_click: tool({
      description: 'Click a control by its id from the page state. Answers what happened (navigated / page changed / no change) and the page now. If something covers it, it says what: close that first.',
      inputSchema: schema<{ ref: string | number; button?: 'left' | 'right'; clicks?: 1 | 2 | 3 }>({ ref: ID, ...MOUSE }, ['ref']),
      execute: ({ ref, button, clicks }: { ref: string | number; button?: 'left' | 'right'; clicks?: 1 | 2 | 3 }) => p.click(String(ref), { button, clicks }),
      toModelOutput: forModel,
    }),
    browser_fill: tool({
      description: 'Type into a field by its id, replacing its text (submit presses Enter after). Also picks a native select option by its text, and sets date inputs (ISO format). Never click a select.',
      inputSchema: schema<{ ref: string | number; text: string; submit?: boolean }>({ ref: ID, text: { type: 'string' }, submit: { type: 'boolean' } }, ['ref', 'text']),
      execute: ({ ref, text, submit }: { ref: string | number; text: string; submit?: boolean }) => p.fill(String(ref), text, submit),
      toModelOutput: forModel,
    }),
    browser_do: tool({
      description: 'Several actions in one step, in order: chain what you already know (fill a form, then submit) instead of one model call per action. Each action is {click: id}, {type: {id, text, enter?}}, {key: "Escape"} or {scroll: "down"}. Stops at the first that fails or opens another page, and answers each line and the page now.',
      inputSchema: schema<{ actions: { click?: string | number; type?: { id: string | number; text: string; enter?: boolean }; key?: string; scroll?: 'up' | 'down' }[] }>({
        actions: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', additionalProperties: false, properties: {
          click: ID,
          type: { type: 'object', additionalProperties: false, properties: { id: ID, text: { type: 'string' }, enter: { type: 'boolean' } }, required: ['id', 'text'] },
          key: { type: 'string' }, scroll: { type: 'string', enum: ['up', 'down'] },
        } } },
      }, ['actions']),
      execute: ({ actions }) => p.many(actions),
      toModelOutput: forModel,
    }),
    browser_click_at: tool({
      description: 'Click a point on the page, in pixels of the latest browser_screenshot (x from the left, y from the top). For pages drawn on a canvas with no control to click, like a cell in Google Sheets or the page of a Google Doc. Prefer browser_click with an id when there is one.',
      inputSchema: schema<{ x: number; y: number; button?: 'left' | 'right'; clicks?: 1 | 2 | 3 }>({ x: { type: 'number', minimum: 0 }, y: { type: 'number', minimum: 0 }, ...MOUSE }, ['x', 'y']),
      execute: ({ x, y, button, clicks }: { x: number; y: number; button?: 'left' | 'right'; clicks?: 1 | 2 | 3 }) => p.clickAt(x, y, { button, clicks }),
      toModelOutput: forModel,
    }),
    browser_type: tool({
      description: 'Type text where the cursor is now (click first). A tab character presses Tab and a newline presses Enter, so in Google Sheets "Name\\tTitle\\nAna\\tCISO\\n" fills two rows of two cells. A cell cannot hold a line break (it would start the next row and shift everything after it): put multi-line text, like a message draft, on one line with spaces. For canvas editors (Google Sheets, Docs) and anything browser_fill cannot reach.',
      inputSchema: schema<{ text: string }>({ text: { type: 'string', minLength: 1, maxLength: 20_000 } }, ['text']),
      execute: ({ text }: { text: string }) => p.type(text),
      toModelOutput: forModel,
    }),
    browser_press: tool({
      description: 'Press a key or shortcut on the page, e.g. Enter, Escape, Tab, ArrowDown, Control+A.',
      inputSchema: schema<{ key: string }>({ key: { type: 'string', minLength: 1, maxLength: 40 } }, ['key']),
      execute: ({ key }: { key: string }) => p.press(key),
      toModelOutput: forModel,
    }),
    browser_scroll: tool({
      description: 'Scroll the page up or down by about one screen, or bring an element into view (to: its id). Rarely needed: the page state already lists the whole page, and clicks bring their element into view. Use it for lists that load more as you scroll, and canvas apps. Answers with the page now.',
      inputSchema: schema<{ direction?: 'up' | 'down'; to?: string | number }>({ direction: { type: 'string', enum: ['up', 'down'] }, to: ID }),
      execute: ({ direction, to }: { direction?: 'up' | 'down'; to?: string | number }) => (to !== undefined ? p.scrollTo(to) : p.scroll(direction !== 'up')),
      toModelOutput: forModel,
    }),
    browser_tabs: tool({
      description: 'The tabs of the DeskAuto group (the orange group in the user\'s tab strip): "list" them, "open" a page in a new tab there (it becomes the tab in use: compare several pages without losing your place), "use" one by its number, or "close" one you opened. You can never close the tab the user shared. Every other tool acts on the tab in use.',
      inputSchema: schema<{ action: 'list' | 'open' | 'use' | 'close'; url?: string; tab?: number }>({ action: { type: 'string', enum: ['list', 'open', 'use', 'close'] }, url: { type: 'string' }, tab: { type: 'integer' } }, ['action']),
      execute: ({ action, url, tab }: { action: 'list' | 'open' | 'use' | 'close'; url?: string; tab?: number }) => p.tabs(action, { url, tab }),
      toModelOutput: forModel,
    }),
    browser_paste: tool({
      description: 'Paste your clipboard (what you collected with clipboard_add) where the cursor is, with a real paste: a table arrives as cells, so in Google Sheets select the first cell (Name box "A1") and paste the whole table at once; a cell\'s line breaks stay in it. Never retype what is in your clipboard. It uses the user\'s system clipboard.',
      inputSchema: schema<Record<string, never>>({}),
      execute: () => p.paste(),
      toModelOutput: forModel,
    }),
    browser_hover: tool({
      description: 'Move the pointer over an element (by id) or a point of the latest screenshot: for menus and tooltips that open on hover.',
      inputSchema: schema<{ ref?: string | number; x?: number; y?: number }>(AT.properties),
      execute: (t: { ref?: string | number; x?: number; y?: number }) => p.hover(t),
      toModelOutput: forModel,
    }),
    browser_drag: tool({
      description: 'Drag from one element or point to another: sliders, reordering a list, dropping onto a target.',
      inputSchema: schema<{ from: { ref?: string | number; x?: number; y?: number }; to: { ref?: string | number; x?: number; y?: number } }>({ from: AT, to: AT }, ['from', 'to']),
      execute: ({ from, to }) => p.drag(from, to),
      toModelOutput: forModel,
    }),
    browser_wait: tool({
      description: 'Wait for the page (something loading, a process finishing), 1 to 30 seconds, then look again. Actions already wait for the page to settle: use this only when the page says to wait.',
      inputSchema: schema<{ seconds: number }>({ seconds: { type: 'number', minimum: 1, maximum: 30 } }, ['seconds']),
      execute: ({ seconds }: { seconds: number }) => p.wait(seconds),
      toModelOutput: forModel,
    }),
    browser_text: tool({
      description: 'The main text of an article, post or document on the page, without menus: faster than the page state for reading long pages.',
      inputSchema: schema<{ max?: number }>({ max: { type: 'integer', minimum: 1000, maximum: 100_000 } }),
      execute: ({ max }: { max?: number }) => p.text(max),
      toModelOutput: plainJson,
    }),
    file_read: tool({
      description: `Read a file the user attached in the DeskAuto panel (text, JSON, CSV, Markdown…), in parts: give offset (a character position) for the next part of a big file. ${attached.length ? `Attached: ${attached.map((f) => `"${f.name}"`).join(', ')}.` : 'Nothing is attached now: ask the user to attach it with the paperclip.'}`,
      inputSchema: schema<{ name: string; offset?: number; maxChars?: number }>({ name: { type: 'string' }, offset: { type: 'integer', minimum: 0 }, maxChars: { type: 'integer', minimum: 1000, maximum: 60_000 } }, ['name']),
      execute: async ({ name, offset = 0, maxChars = 30_000 }: { name: string; offset?: number; maxChars?: number }) => {
        const f = ((await io.files?.()) ?? []).find((x) => x.name === name);
        if (!f) return { error: `No attached file named "${name}". Attached: ${attached.map((x) => x.name).join(', ') || 'none'}.` };
        const bytes = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
        if (/^(image|video|audio)\//.test(f.type) || /\.(pdf|png|jpe?g|gif|zip|docx?|xlsx?)$/i.test(f.name)) return { error: `${name} is not a text file: it can be uploaded into a site (browser_upload), not read here.` };
        const text = new TextDecoder().decode(bytes);
        const part = text.slice(offset, offset + maxChars);
        return { name, total: text.length, offset, text: part, ...(offset + part.length < text.length ? { next: offset + part.length, note: `More follows: read again with offset ${offset + part.length}.` } : {}) };
      },
      toModelOutput: plainJson,
    }),
    browser_upload: tool({
      description: `Put files into a file field (its id: a "file" line in the page state, maybe "(hidden)" behind a styled Upload button). ${attached.length ? `Files the user attached in the DeskAuto panel: ${attached.map((f) => `"${f.name}" (${Math.round((f.data.length * 3) / 4 / 1024)} KB)`).join(', ')}.` : 'The user has attached no files: ask them to attach one with the paperclip in the DeskAuto panel, or for its full path on their computer.'} Give files (attached names) or paths (full paths on the user's computer).`,
      inputSchema: schema<{ ref: string | number; files?: string[]; paths?: string[] }>({ ref: ID, files: { type: 'array', items: { type: 'string' } }, paths: { type: 'array', items: { type: 'string' } } }, ['ref']),
      execute: ({ ref, files, paths }: { ref: string | number; files?: string[]; paths?: string[] }) => p.upload(ref, files, paths),
      toModelOutput: forModel,
    }),
    browser_open: tool({
      description: 'Open a URL in this tab (a link to it on the page is clicked instead). Answers with the page now.',
      inputSchema: schema<{ url: string }>({ url: { type: 'string', minLength: 1 } }, ['url']),
      execute: ({ url }: { url: string }) => p.open(url),
      toModelOutput: forModel,
    }),
    browser_screenshot: tool({
      description: 'See the page as an image (layout, images, charts, canvas apps, anything the page state misses). With region (pixels of the latest screenshot), a close-up of that part: small text, dense tables.',
      inputSchema: schema<{ region?: { x: number; y: number; width: number; height: number } }>({ region: { type: 'object', additionalProperties: false, required: ['x', 'y', 'width', 'height'], properties: { x: { type: 'number', minimum: 0 }, y: { type: 'number', minimum: 0 }, width: { type: 'number', minimum: 8 }, height: { type: 'number', minimum: 8 } } } }),
      execute: ({ region }: { region?: { x: number; y: number; width: number; height: number } }) => (region ? p.zoom(region) : p.screenshot()),
      toModelOutput: ({ output }) => {
        const o = output as { text: string; data: string; mediaType: string };
        return { type: 'content', value: [{ type: 'text', text: o.text }, { type: 'image-data', data: o.data, mediaType: o.mediaType }] };
      },
    }),
  }));
}

/** Step timing forensics: each step's result carries where its time went (act, settle, look, picture, total), for the trace only. */
function withTiming(timing: { get: () => Record<string, number>; reset: () => void }, pointer: { get: () => object | null; reset: () => void }, tools: ToolSet): ToolSet {
  return Object.fromEntries(Object.entries(tools).map(([name, t]) => [name, { ...t, execute: async (...a: unknown[]) => {
    timing.reset();
    pointer.reset();
    const t0 = Date.now();
    const out = await (t.execute as (...x: unknown[]) => unknown)(...a);
    if (out && typeof out === 'object' && !('__workspaceMedia' in out)) {
      (out as Record<string, unknown>).__timing = { ...timing.get(), total: Date.now() - t0 };
      const at = pointer.get();
      if (at) (out as Record<string, unknown>).__pointer = at; // where it clicked, for the replay
    }
    return out;
  } }])) as ToolSet;
}

/**
 * The page's steps run one at a time, in the order the model asked for them. A model often asks for "open" and "read"
 * together; run at once, the read saw the old page and the agent lost its way.
 */
function inOrder(tools: ToolSet): ToolSet {
  let last: Promise<unknown> = Promise.resolve();
  return Object.fromEntries(Object.entries(tools).map(([name, t]) => [name, { ...t, execute: (...a: unknown[]) => {
    const run = last.then(() => (t.execute as (...x: unknown[]) => unknown)(...a));
    last = run.catch(() => {});
    return run;
  } }])) as ToolSet;
}

/** Runs the agent for agent-run messages; hand it every agent-* message from the server. */
/** A tool call as a person would say it, for the card on the page. */
function stepWords(name: string, a: Record<string, unknown>, label: (id: string | number) => string): string {
  const host = (u: unknown) => { try { return new URL(String(u)).hostname.replace(/^www\./, ''); } catch { return 'a page'; } };
  switch (name) {
    case 'browser_click': return Number(a.clicks) > 1 ? `Double-clicking ${label(a.ref as string)}` : a.button === 'right' ? `Right-clicking ${label(a.ref as string)}` : `Clicking ${label(a.ref as string)}`;
    case 'browser_fill': case 'browser_type': return `Typing into ${a.ref !== undefined ? label(a.ref as string) : 'the page'}`;
    case 'browser_read': return 'Reading the page';
    case 'browser_find': return `Looking for “${String(a.query ?? '').slice(0, 40)}”`;
    case 'browser_open': return `Opening ${host(a.url)}`;
    case 'browser_scroll': return a.to !== undefined ? `Scrolling to ${label(a.to as string)}` : `Scrolling ${a.direction === 'up' ? 'up' : 'down'}`;
    case 'browser_press': return `Pressing ${String(a.key ?? a.keys ?? 'a key')}`;
    case 'browser_do': return 'Doing several steps';
    case 'browser_screenshot': return 'Looking at the screen';
    case 'browser_click_at': return 'Clicking on the picture';
    case 'browser_hover': return `Pointing at ${a.ref !== undefined ? label(a.ref as string) : 'the page'}`;
    case 'browser_drag': return 'Dragging';
    case 'browser_wait': return 'Waiting for the page';
    case 'browser_text': return 'Reading the article';
    case 'browser_tabs': return a.action === 'open' ? `Opening ${host(a.url)} in a new tab` : 'Switching tabs';
    case 'browser_paste': return 'Pasting';
    case 'browser_upload': return 'Uploading a file';
    case 'file_read': return `Reading ${String(a.name ?? 'a file')}`;
    case 'ask_user': return 'Waiting for your answer';
    default: return 'Working';
  }
}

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

  /** A server tool called by the page tools themselves (browser_paste reads the clipboard): never through the model. */
  const callServer = (runId: string, name: string, args: unknown) => new Promise<unknown>((ok, no) => {
    const callId = `x-${crypto.randomUUID()}`;
    tools.set(callId, { ok, no });
    io.send({ type: 'agent-tool', runId, callId, name, args });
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
      const human = await io.human?.().catch(() => true) ?? false;
      const pg = page(io, human, (name, args) => callServer(runId, name, args));
      // the page goes with the request, so the first step can act on it: 42% of tasks used to spend a whole model call just reading it
      let text = String(m.text ?? '');
      if (!off.has('browser_read')) {
        const now = await Promise.race([pg.look(), new Promise<null>((r) => setTimeout(() => r(null), 3_000))]).catch(() => null);
        if (now) text += `\n\n(The page in the tab now, read just before your first step: act on it directly; read again only after it changes.)\n${now}`;
      }
      const result = streamText({
        model: proxy(runId) as never,
        system: String(m.instructions ?? ''),
        messages: [...((m.history as ModelMessage[]) ?? []), { role: 'user', content: text }],
        tools: Object.fromEntries(Object.entries({ ...browserTools(io, await io.files?.().catch(() => []) ?? [], human, (name, args) => callServer(runId, name, args), pg), ...serverTools(runId, (m.tools ?? {}) as never) }).filter(([name]) => !off.has(name))),
        stopWhen: stepCountIs(Number(m.maxSteps) || 200),
        maxRetries: 1,
        abortSignal: ac.signal,
      });
      const t0 = Date.now();
      let n = 0;
      io.status?.({ text: 'Deciding what to do', n: 1, t0 });
      for await (const part of result.fullStream as AsyncIterable<Record<string, unknown>>) {
        if (part.type === 'tool-call') io.status?.({ text: stepWords(String(part.toolName), (part.input ?? {}) as Record<string, unknown>, pg.label), n: ++n, t0 });
        else if (part.type === 'tool-result' || part.type === 'tool-error') io.status?.({ text: 'Deciding the next step', n: n + 1, t0 });
        if (!['text-delta', 'reasoning-delta', 'tool-call', 'tool-result', 'tool-error', 'finish-step', 'error'].includes(String(part.type))) continue;
        io.send({ type: 'agent-part', runId, part: 'error' in part ? { ...part, error: message(part.error) } : part });
      }
      messages = await result.responseMessages; // every step's messages: the conversation for the next message
    } catch (e) {
      if (!ac.signal.aborted) error = message(e);
    } finally {
      runs.delete(runId);
      io.send({ type: 'agent-end', runId, messages, ...(error ? { error } : {}) });
      if (!runs.size) await (io.idle ?? io.detach)().catch(() => {}); // stays attached: only closing the session or unsharing lets go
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
