import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { clickRef, fillRef, readPage } from '@/lib/tools/browser';

// A tab the person is not looking at is not drawn, so real mouse and keyboard input never arrives. Then the agent
// clicks and types from inside the page. Here the page is made to report "hidden".
function findChrome(): string | undefined {
  const root = join(homedir(), '.cache/ms-playwright');
  if (!existsSync(root)) return undefined;
  for (const d of readdirSync(root).filter((n) => n.startsWith('chromium_headless_shell-')).sort().reverse()) {
    const p = join(root, d, 'chrome-headless-shell-linux64/chrome-headless-shell');
    if (existsSync(p)) return p;
  }
}
const chromePath = findChrome();

describe.skipIf(!chromePath)('clicking and typing in a tab that is not visible', () => {
  let browser: Browser;
  let page: Page;
  beforeAll(async () => {
    browser = await chromium.launch({ executablePath: chromePath });
    page = await browser.newPage();
  });
  afterAll(async () => { await browser?.close(); });

  const load = async (hidden: boolean) => {
    await page.goto('about:blank'); // a fresh document: an earlier test's 'hidden' must not carry over
    await page.setContent(`
      <button data-cua-ref="e1" onclick="document.title='clicked:' + event.isTrusted">Easy Apply</button>
      <input data-cua-ref="e2" oninput="window.typed = this.value">
      <form onsubmit="event.preventDefault(); document.title='submitted'"><input data-cua-ref="e3" name="q"></form>`);
    if (hidden) await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }));
  };

  it('a visible tab gets a real click', async () => {
    await load(false);
    expect(await clickRef(page, 'e1')).toMatchObject({ inPage: false });
    expect(await page.title()).toBe('clicked:true');
  });

  it('a hidden tab is clicked from inside the page', async () => {
    await load(true);
    expect(await clickRef(page, 'e1')).toMatchObject({ inPage: true });
    expect(await page.title()).toBe('clicked:false');
  });

  it('a hidden tab is typed into from inside the page, in a way the page notices, and can submit', async () => {
    await load(true);
    await fillRef(page, 'e2', 'Forward Deployed Engineer');
    expect(await page.evaluate(() => (window as unknown as { typed: string }).typed)).toBe('Forward Deployed Engineer');
    await fillRef(page, 'e3', 'FDE', { submit: true });
    expect(await page.title()).toBe('submitted');
  });

  it('a visible click shows a cursor gliding to the element, outside what browser_read sees', async () => {
    await load(false);
    await clickRef(page, 'e1');
    const cursor = await page.evaluate(() => {
      const host = document.querySelector('deskauto-cursor') as HTMLElement | null;
      const btn = document.querySelector('[data-cua-ref="e1"]')!.getBoundingClientRect();
      return host && { x: parseFloat(host.style.left), y: parseFloat(host.style.top), cx: btn.left + btn.width / 2, cy: btn.top + btn.height / 2, events: getComputedStyle(host).pointerEvents };
    });
    expect(cursor).not.toBeNull();
    expect(Math.abs(cursor!.x - cursor!.cx)).toBeLessThan(2);
    expect(Math.abs(cursor!.y - cursor!.cy)).toBeLessThan(2);
    expect(cursor!.events).toBe('none'); // it never takes a click itself
  });

  it('finds an element again when the site redrew it after the read (busy sites like Instagram)', async () => {
    await page.goto('about:blank');
    await page.setContent('<div id="list"><a href="#" onclick="document.title=\'opened Ravi\'; return false">Ravi Teja</a><a href="#">Someone else</a></div>');
    const snap = await readPage(page, 2000);
    const ravi = snap.elements.find((e) => e.name === 'Ravi Teja')!.ref;
    // the site replaces the list: same links, new elements, no labels
    await page.evaluate(() => { const l = document.getElementById('list')!; l.innerHTML = l.innerHTML.replace(/ data-cua-ref="[^"]*"/g, ''); });
    await clickRef(page, ravi);
    expect(await page.title()).toBe('opened Ravi');
  });

  it('an element that is really gone fails at once, not after 10 seconds', async () => {
    await page.goto('about:blank');
    await page.setContent('<button>Old</button>');
    const snap = await readPage(page, 2000);
    await page.setContent('<p>nothing to click</p>');
    const t0 = Date.now();
    await expect(clickRef(page, snap.elements[0].ref)).rejects.toThrow(/read the page again/);
    expect(Date.now() - t0).toBeLessThan(3000);
  });

  it('draws the cursor on sites that enforce Trusted Types (Instagram, Facebook)', async () => {
    await page.goto('about:blank');
    await page.setContent(`<meta http-equiv="Content-Security-Policy" content="require-trusted-types-for 'script'"><button>Send</button>`);
    const snap = await readPage(page, 2000);
    await clickRef(page, snap.elements[0].ref);
    expect(await page.evaluate(() => !!document.querySelector('deskauto-cursor')?.shadowRoot?.querySelector('svg'))).toBe(true);
  });

  it('a background tab the extension keeps drawn gets real clicks (not the in-page fallback)', async () => {
    await load(true); // reports hidden
    await page.evaluate(() => { Object.assign(window, { __deskautoDrawn: true, __deskautoBeat: Date.now() }); });
    expect(await clickRef(page, 'e1')).toMatchObject({ inPage: false });
    expect(await page.title()).toBe('clicked:true');
  });

  it('a stale keep-drawn signal (extension gone) does not count', async () => {
    await load(true);
    await page.evaluate(() => { Object.assign(window, { __deskautoDrawn: true, __deskautoBeat: Date.now() - 60_000 }); });
    expect(await clickRef(page, 'e1')).toMatchObject({ inPage: true });
  });
});
