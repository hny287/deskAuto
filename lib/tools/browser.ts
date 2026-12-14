/**
 * Browser tools: act on page elements over the DevTools protocol, in the desktop's own Chrome (desktop
 * sessions) or a Cloudflare headless browser (browser-only sessions). Exact and cheap (text, no screenshots).
 */
import { createTool } from '@mastra/core/tools';
import { chromium, type Browser, type Page } from 'playwright-core';
import { z } from 'zod';
import type { DockerDesktopSandbox } from '../sandbox/docker';
import { clickInPage, describeChange, fillInPage, formatElements, pointInPage, resolveInPage, settleInPage, snapshotInPage, watchInPage } from './in-page';
export { formatElements, type Element } from './in-page';

/** cdp: the session's browser (desktopCdp for a desktop, CloudBrowser.get for a browser-only session). */
/** yours: a tab shared from the person's own Chrome: never pulled to the front, they may be using another tab. */
type Owner = { id: string; cdp: () => Promise<Browser>; onSensitive?: (value: string) => Promise<void>; viewport?: Viewport; yours?: boolean };
export type Viewport = { width: number; height: number };
type Conn = { browser: Browser; active?: Page };


const g = globalThis as typeof globalThis & { __cuaBrowsers?: Map<string, Promise<Conn>> };
const conns = (g.__cuaBrowsers ??= new Map());

async function relaunchChrome(sb: DockerDesktopSandbox) {
  const { width, height } = await sb.computer.getScreenSize();
  await sb.trusted.spawnTrusted(
    `export DISPLAY=:1; rm -f /home/user/.chrome/Singleton*; exec google-chrome --no-sandbox --test-type --no-first-run --no-default-browser-check ` +
    `--remote-debugging-port=9221 --user-data-dir=/home/user/.chrome --window-position=0,0 --window-size=${width},${height} about:blank`,
  );
}

/** The desktop's own Chrome; relaunched if the agent or the user closed it. */
export const desktopCdp = (sb: DockerDesktopSandbox) => async (): Promise<Browser> => {
  const url = `http://127.0.0.1:${sb.info().cdpPort}`;
  try {
    return await chromium.connectOverCDP(url, { timeout: 5000 });
  } catch {
    await relaunchChrome(sb);
    for (let i = 0; i < 40; i++) {
      try { return await chromium.connectOverCDP(url, { timeout: 2000 }); } catch { await new Promise((r) => setTimeout(r, 250)); }
    }
    throw new Error('Chrome is not running on the desktop and could not be restarted.');
  }
};

async function connect(o: Owner): Promise<Conn> {
  return { browser: await o.cdp() };
}

async function conn(o: Owner): Promise<Conn> {
  let p = conns.get(o.id);
  if (p) {
    const c = await p.catch(() => undefined);
    if (c?.browser.isConnected()) return c;
  }
  p = connect(o);
  conns.set(o.id, p);
  p.catch(() => conns.delete(o.id));
  return p;
}

const pages = (c: Conn) => c.browser.contexts().flatMap((ctx) => ctx.pages());

const sized = new WeakSet<Page>();
async function activePage(c: Conn, viewport?: Viewport): Promise<Page> {
  if (!c.active || c.active.isClosed()) c.active = pages(c).at(-1) ?? await (c.browser.contexts()[0] ?? await c.browser.newContext()).newPage();
  if (viewport && !sized.has(c.active)) { await c.active.setViewportSize(viewport).catch(() => {}); sized.add(c.active); } // the session's window size
  return c.active;
}

/** The page the agent is on (for the browser-only live view). */
export async function currentPage(o: Owner): Promise<Page> {
  return activePage(await conn(o), o.viewport);
}

/**
 * One browser action at a time per session, in the order the model asked for them. The model often sends
 * several calls in one step (type the password, click Sign in); run in parallel, the click landed while
 * the password was still being typed, and a partial password was submitted.
 */
const queues = new Map<string, Promise<unknown>>();
export function serial<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
  const run = (queues.get(sessionId) ?? Promise.resolve()).then(fn, fn);
  const tail = run.catch(() => {});
  queues.set(sessionId, tail);
  void tail.then(() => { if (queues.get(sessionId) === tail) queues.delete(sessionId); });
  return run;
}
function inOrder<T extends Record<string, { execute?: (...a: never[]) => unknown }>>(o: Owner, tools: T): T {
  for (const t of Object.values(tools)) {
    const ex = t.execute;
    if (ex) t.execute = ((...a: never[]) => serial(o.id, async () => ex(...a))) as typeof t.execute;
  }
  return tools;
}

/**
 * Put a secret into a field in one step (no keystrokes to interleave with): the field by its ref from
 * browser_read, else the focused element. In order with the session's other browser actions.
 */
export function fillSecret(o: Owner, value: string, ref?: string): Promise<void> {
  return serial(o.id, async () => {
    const page = await activePage(await conn(o), o.viewport);
    if (ref) { await fillRef(page, ref, value); return; }
    const focused = page.locator('*:focus');
    if (await focused.count()) await focused.fill(value, { timeout: 10_000 });
    else await page.keyboard.insertText(value);
  });
}

export async function closeBrowser(sessionId: string): Promise<void> {
  const p = conns.get(sessionId);
  conns.delete(sessionId);
  const c = await p?.catch(() => undefined);
  await c?.browser.close().catch(() => {}); // disconnects; Chrome itself keeps running
}

const byRef = (page: Page, ref: string) => page.locator(`[data-cua-ref="${ref.replace(/[^\w-]/g, '')}"]`);
const settle = (page: Page) => page.waitForLoadState('domcontentloaded', { timeout: 10_000 }).catch(() => {});

/**
 * Chrome does not draw a tab the person is not looking at (another tab in front, a minimized or covered window), and
 * real mouse and keyboard input waits for a drawn frame, so it would wait forever. Reading still works there.
 */
const tabHidden = (page: Page) => page.evaluate(() => {
  if (document.visibilityState === 'visible') return false;
  // In your own Chrome the extension keeps a background tab drawn (a tiny screencast) and says so with a heartbeat.
  const w = window as unknown as { __deskautoDrawn?: boolean; __deskautoBeat?: number };
  return !(w.__deskautoDrawn && Date.now() - (w.__deskautoBeat ?? 0) < 5000);
}).catch(() => false);

/**
 * Show the agent's cursor gliding to the element before it acts, so a person watching the tab sees where it clicks
 * or types (a small ripple marks the click). Drawn in a shadow root that takes no clicks and holds no text, so
 * browser_read never sees it. Best effort: a page that refuses it changes nothing.
 */
async function pointAt(page: Page, ref: string): Promise<void> {
  await Promise.race([page.evaluate(pointInPage, ref), new Promise((ok) => setTimeout(ok, 3_000))]).catch(() => {});
}

const QUIET_MS = 500, SETTLE_MAX_MS = 4000;

/** Start watching the page before an action. */
const startWatch = (page: Page) => page.evaluate(watchInPage).catch(() => {});

/** After an action: wait until the page is quiet, then what changed, in a line the agent can act on. */
async function whatChanged(page: Page): Promise<string> {
  const r = await page.evaluate(settleInPage, { quiet: QUIET_MS, max: SETTLE_MAX_MS }).catch(() => null);
  if (!r) await settle(page); // another page loaded (the observer went with the old one)
  return describeChange(r, r ? undefined : { title: await page.title().catch(() => ''), url: page.url() });
}

/** Read the page: its text and interactive elements, each tagged with a ref. */
export const readPage = (page: Page, maxChars: number) => page.evaluate(snapshotInPage, maxChars);

/**
 * Busy sites (Instagram, LinkedIn, Gmail) redraw their lists all the time, and a redrawn element has lost its ref.
 * Find it again by what it was (role and name, kept by browser_read) and tag it again; if it is really gone, say so
 * at once instead of waiting.
 */
async function resolveRef(page: Page, ref: string): Promise<void> {
  const found = await page.evaluate(resolveInPage, ref.replace(/[^\w-]/g, '')).catch(() => true); // the page cannot answer: let the click itself report
  if (!found) throw new Error(`Element ${ref} is no longer on the page: read the page again.`);
}

/** Click by ref: a real click when the tab is visible, else from inside the page (the element's own click). */
export async function clickRef(page: Page, ref: string): Promise<{ inPage: boolean; change: string }> {
  await resolveRef(page, ref);
  const el = byRef(page, ref);
  if (!(await tabHidden(page))) {
    await pointAt(page, ref);
    await startWatch(page);
    await el.click({ timeout: 10_000 });
    return { inPage: false, change: await whatChanged(page) };
  }
  await startWatch(page);
  await page.evaluate(clickInPage, ref.replace(/[^\w-]/g, ''));
  return { inPage: true, change: await whatChanged(page) };
}

/** Type into a field by ref, replacing its value: real typing when the tab is visible, else set from inside the page. */
export async function fillRef(page: Page, ref: string, text: string, o: { submit?: boolean } = {}): Promise<{ inPage: boolean; change: string }> {
  await resolveRef(page, ref);
  const el = byRef(page, ref);
  if (!(await tabHidden(page))) {
    await pointAt(page, ref);
    await startWatch(page);
    await el.fill(text, { timeout: 10_000 });
    if (o.submit) await el.press('Enter');
    return { inPage: false, change: await whatChanged(page) };
  }
  await startWatch(page);
  await page.evaluate(fillInPage, { ref: ref.replace(/[^\w-]/g, ''), text, submit: !!o.submit });
  return { inPage: true, change: await whatChanged(page) };
}

export function browserTools(o: Owner) {
  return inOrder(o, {
    browser_open: createTool({
      id: 'browser_open',
      description: 'Open a URL in the browser (current tab, or a new tab). Then use browser_read to see the page.',
      inputSchema: z.object({ url: z.string().min(1), newTab: z.boolean().optional() }),
      execute: async ({ url, newTab }) => {
        const c = await conn(o);
        const page = newTab ? await (c.browser.contexts()[0] ?? await c.browser.newContext()).newPage() : await activePage(c, o.viewport);
        c.active = page;
        if (o.viewport && !sized.has(page)) { await page.setViewportSize(o.viewport).catch(() => {}); sized.add(page); }
        await page.goto(/^[a-z]+:/i.test(url) ? url : `https://${url}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
        if (!o.yours) await page.bringToFront();
        return { title: await page.title(), url: page.url() };
      },
    }),
    browser_read: createTool({
      id: 'browser_read',
      description: 'Read the current page: its text and its interactive elements, each with a ref (e1, e2, …) to use with browser_click and browser_fill. Refs change after each read.',
      inputSchema: z.object({ maxChars: z.number().int().min(500).max(50_000).optional() }),
      execute: async ({ maxChars }) => {
        const page = await activePage(await conn(o), o.viewport);
        const snap = await readPage(page, maxChars ?? 8000);
        return { url: page.url(), title: await page.title(), text: snap.text, elements: formatElements(snap.elements) };
      },
    }),
    browser_click: createTool({
      id: 'browser_click',
      description: 'Click an element by its ref from the latest browser_read.',
      inputSchema: z.object({ ref: z.string() }),
      execute: async ({ ref }) => {
        const page = await activePage(await conn(o), o.viewport);
        const { inPage, change } = await clickRef(page, ref);
        // change: what the click did (dialog, list, new page, or nothing); inPage: clicked from inside the page
        return { ok: true, url: page.url(), change, ...(inPage ? { note: 'Clicked from inside the page (the tab is not on screen). If nothing changed, ask the user to bring the tab to the front.' } : {}) };
      },
    }),
    browser_fill: createTool({
      id: 'browser_fill',
      description: 'Type text into a field by its ref from the latest browser_read, replacing what is there. Set submit to press Enter afterwards.',
      inputSchema: z.object({ ref: z.string(), text: z.string(), submit: z.boolean().optional() }),
      execute: async ({ ref, text, submit }) => {
        const page = await activePage(await conn(o), o.viewport);
        const el = byRef(page, ref);
        // Passwords only ever go in through the Vault (type_secret), so they never reach the log.
        if (await el.getAttribute('type', { timeout: 5_000 }).catch(() => null) === 'password') {
          await o.onSensitive?.(text);
          return { ok: false, error: `This is a password field. Never type passwords yourself. If the password is stored, use type_secret with its name and ref "${ref}"; if not, ask the user with ask_user and secretName, then use type_secret.` };
        }
        const { inPage, change } = await fillRef(page, ref, text, { submit });
        return { ok: true, url: page.url(), change, ...(inPage ? { note: 'Typed from inside the page (the tab is not on screen). Read the page to check it took.' } : {}) };
      },
    }),
    browser_tabs: createTool({
      id: 'browser_tabs',
      description: 'List open tabs, or switch to one by index.',
      inputSchema: z.object({ switchTo: z.number().int().min(0).optional() }),
      execute: async ({ switchTo }) => {
        const c = await conn(o);
        const all = pages(c);
        if (switchTo !== undefined) {
          if (!all[switchTo]) throw new Error(`No tab ${switchTo}; there are ${all.length}.`);
          c.active = all[switchTo];
          await c.active.bringToFront();
        }
        const active = await activePage(c, o.viewport);
        return { tabs: await Promise.all(all.map(async (p, index) => ({ index, title: await p.title(), url: p.url(), active: p === active }))) };
      },
    }),
  });
}

/**
 * Browser-only sessions have no desktop and no screen tools: these give the agent eyes and keys on the page.
 * The screenshot comes back in Mastra's workspace media shape, so the step log, pruning and caching treat it
 * like a desktop screenshot.
 */
export function pageTools(o: Owner) {
  const shot = async (page: Page, text: string) => ({
    __workspaceMedia: true as const, text, mediaType: 'image/png',
    data: (await page.screenshot({ type: 'png', timeout: 15_000 })).toString('base64'),
  });
  const toModelOutput = (out: unknown) => {
    const m = out as { __workspaceMedia?: boolean; text: string; data: string; mediaType: string };
    return m?.__workspaceMedia ? { type: 'content', value: [{ type: 'text', text: m.text }, { type: 'media', data: m.data, mediaType: m.mediaType }] } : undefined;
  };
  return inOrder(o, {
    browser_screenshot: createTool({
      id: 'browser_screenshot',
      description: 'See the current page as an image (layout, images, charts, anything browser_read text misses).',
      inputSchema: z.object({}),
      execute: async () => { const page = await activePage(await conn(o), o.viewport); return shot(page, `${await page.title()} (${page.url()})`); },
      toModelOutput,
    }),
    browser_press: createTool({
      id: 'browser_press',
      description: 'Press a key or shortcut on the current page, e.g. Enter, Escape, Tab, ArrowDown, Control+A.',
      inputSchema: z.object({ key: z.string().min(1).max(40) }),
      execute: async ({ key }) => {
        const page = await activePage(await conn(o), o.viewport);
        await page.keyboard.press(key);
        await settle(page);
        return { ok: true, url: page.url() };
      },
    }),
    browser_scroll: createTool({
      id: 'browser_scroll',
      description: 'Scroll the current page up or down by about one screen, then use browser_read or browser_screenshot.',
      inputSchema: z.object({ direction: z.enum(['up', 'down']) }),
      execute: async ({ direction }) => {
        const page = await activePage(await conn(o), o.viewport);
        await page.mouse.wheel(0, direction === 'down' ? 700 : -700);
        await page.waitForTimeout(300);
        return { ok: true };
      },
    }),
  });
}
