/**
 * Browser tools: act on page elements in the desktop's own Chrome over the DevTools protocol.
 * Exact and cheap (text, no screenshots), and every action shows in the live view.
 */
import { createTool } from '@mastra/core/tools';
import { chromium, type Browser, type Page } from 'playwright-core';
import { z } from 'zod';
import type { DockerDesktopSandbox } from '../sandbox/docker';

export type Element = { ref: string; role: string; name: string; value?: string };
type Owner = { id: string; sandbox: DockerDesktopSandbox; onSensitive?: (value: string) => Promise<void> };
type Conn = { browser: Browser; active?: Page };

const NAME_MAX = 100;

/** One line per element: `e3 textbox "Email" value="ana@example.com"`. */
export function formatElements(els: Element[]): string {
  if (!els.length) return '(no interactive elements)';
  return els.map((e) => {
    const name = e.name.length > NAME_MAX ? `${e.name.slice(0, NAME_MAX)}…` : e.name;
    return [e.ref, e.role, name && `"${name}"`, e.value !== undefined && `value="${e.value.slice(0, 60)}"`].filter(Boolean).join(' ');
  }).join('\n');
}

// Runs in the page: tag visible interactive elements with data-cua-ref and describe them.
function snapshotInPage(maxChars: number) {
  const sel = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=option],[contenteditable=true]';
  document.querySelectorAll('[data-cua-ref]').forEach((e) => e.removeAttribute('data-cua-ref'));
  const visible = [...document.querySelectorAll<HTMLElement>(sel)].filter((e) => {
    const r = e.getBoundingClientRect(); const st = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
  }).slice(0, 300);
  const elements = visible.map((e, i) => {
    const ref = `e${i + 1}`;
    e.setAttribute('data-cua-ref', ref);
    const tag = e.tagName.toLowerCase();
    const type = (e.getAttribute('type') ?? '').toLowerCase();
    const role = e.getAttribute('role')
      ?? (tag === 'a' ? 'link' : tag === 'button' || ['button', 'submit', 'reset'].includes(type) ? 'button'
        : tag === 'select' ? 'combobox' : type === 'checkbox' ? 'checkbox' : type === 'radio' ? 'radio'
        : tag === 'input' || tag === 'textarea' ? 'textbox' : tag);
    const input = e as HTMLInputElement;
    const name = (e.getAttribute('aria-label') ?? input.labels?.[0]?.innerText ?? e.innerText?.trim() ?? '')
      || e.getAttribute('placeholder') || e.getAttribute('title') || e.getAttribute('name') || '';
    const value = ['input', 'textarea', 'select'].includes(tag) && type !== 'password' && input.value ? input.value : undefined;
    return { ref, role, name: name.replace(/\s+/g, ' ').trim(), value };
  });
  return { text: (document.body?.innerText ?? '').slice(0, maxChars), elements };
}

const g = globalThis as typeof globalThis & { __cuaBrowsers?: Map<string, Promise<Conn>> };
const conns = (g.__cuaBrowsers ??= new Map());

async function relaunchChrome(sb: DockerDesktopSandbox) {
  const { width, height } = await sb.computer.getScreenSize();
  await sb.trusted.spawnTrusted(
    `export DISPLAY=:1; rm -f /home/user/.chrome/Singleton*; exec google-chrome --no-sandbox --test-type --no-first-run --no-default-browser-check ` +
    `--remote-debugging-port=9221 --user-data-dir=/home/user/.chrome --window-position=0,0 --window-size=${width},${height} about:blank`,
  );
}

async function connect(o: Owner): Promise<Conn> {
  const url = `http://127.0.0.1:${o.sandbox.info().cdpPort}`;
  try {
    return { browser: await chromium.connectOverCDP(url, { timeout: 5000 }) };
  } catch {
    await relaunchChrome(o.sandbox); // Chrome was closed (by the agent or the user)
    for (let i = 0; i < 40; i++) {
      try { return { browser: await chromium.connectOverCDP(url, { timeout: 2000 }) }; } catch { await new Promise((r) => setTimeout(r, 250)); }
    }
    throw new Error('Chrome is not running on the desktop and could not be restarted.');
  }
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

async function activePage(c: Conn): Promise<Page> {
  if (c.active && !c.active.isClosed()) return c.active;
  c.active = pages(c).at(-1) ?? await (c.browser.contexts()[0] ?? await c.browser.newContext()).newPage();
  return c.active;
}

export async function closeBrowser(sessionId: string): Promise<void> {
  const p = conns.get(sessionId);
  conns.delete(sessionId);
  const c = await p?.catch(() => undefined);
  await c?.browser.close().catch(() => {}); // disconnects; Chrome itself keeps running
}

const byRef = (page: Page, ref: string) => page.locator(`[data-cua-ref="${ref.replace(/[^\w-]/g, '')}"]`);
const settle = (page: Page) => page.waitForLoadState('domcontentloaded', { timeout: 10_000 }).catch(() => {});

export function browserTools(o: Owner) {
  return {
    browser_open: createTool({
      id: 'browser_open',
      description: 'Open a URL in the desktop Chrome (current tab, or a new tab). Then use browser_read to see the page.',
      inputSchema: z.object({ url: z.string().min(1), newTab: z.boolean().optional() }),
      execute: async ({ url, newTab }) => {
        const c = await conn(o);
        const page = newTab ? await (c.browser.contexts()[0] ?? await c.browser.newContext()).newPage() : await activePage(c);
        c.active = page;
        await page.goto(/^[a-z]+:/i.test(url) ? url : `https://${url}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
        await page.bringToFront();
        return { title: await page.title(), url: page.url() };
      },
    }),
    browser_read: createTool({
      id: 'browser_read',
      description: 'Read the current page: its text and its interactive elements, each with a ref (e1, e2, …) to use with browser_click and browser_fill. Refs change after each read.',
      inputSchema: z.object({ maxChars: z.number().int().min(500).max(50_000).optional() }),
      execute: async ({ maxChars }) => {
        const page = await activePage(await conn(o));
        const snap = await page.evaluate(snapshotInPage, maxChars ?? 8000);
        return { url: page.url(), title: await page.title(), text: snap.text, elements: formatElements(snap.elements) };
      },
    }),
    browser_click: createTool({
      id: 'browser_click',
      description: 'Click an element by its ref from the latest browser_read.',
      inputSchema: z.object({ ref: z.string() }),
      execute: async ({ ref }) => {
        const page = await activePage(await conn(o));
        await byRef(page, ref).click({ timeout: 10_000 });
        await settle(page);
        return { ok: true, url: page.url() };
      },
    }),
    browser_fill: createTool({
      id: 'browser_fill',
      description: 'Type text into a field by its ref from the latest browser_read, replacing what is there. Set submit to press Enter afterwards.',
      inputSchema: z.object({ ref: z.string(), text: z.string(), submit: z.boolean().optional() }),
      execute: async ({ ref, text, submit }) => {
        const page = await activePage(await conn(o));
        const el = byRef(page, ref);
        // Passwords only ever go in through the Vault (type_secret), so they never reach the log.
        if (await el.getAttribute('type', { timeout: 5_000 }).catch(() => null) === 'password') {
          await o.onSensitive?.(text);
          return { ok: false, error: 'This is a password field. Never type passwords yourself. If the password is stored, click the field and use type_secret with its name; if not, ask the user with ask_user and secretName, then use type_secret.' };
        }
        await el.fill(text, { timeout: 10_000 });
        if (submit) { await el.press('Enter'); await settle(page); }
        return { ok: true, url: page.url() };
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
        const active = await activePage(c);
        return { tabs: await Promise.all(all.map(async (p, index) => ({ index, title: await p.title(), url: p.url(), active: p === active }))) };
      },
    }),
  };
}
