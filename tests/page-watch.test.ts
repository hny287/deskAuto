import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { clickRef, readPage } from '@/lib/tools/browser';

// After a click, the agent learns what it did (a MutationObserver in the page) and waits until the page is quiet,
// instead of a fixed wait for a "load" that single-page sites never do.
function findChrome(): string | undefined {
  const root = join(homedir(), '.cache/ms-playwright');
  if (!existsSync(root)) return undefined;
  for (const d of readdirSync(root).filter((n) => n.startsWith('chromium_headless_shell-')).sort().reverse()) {
    const p = join(root, d, 'chrome-headless-shell-linux64/chrome-headless-shell');
    if (existsSync(p)) return p;
  }
}
const chromePath = findChrome();

describe.skipIf(!chromePath)('what a click changed', () => {
  let browser: Browser;
  let page: Page;
  beforeAll(async () => { browser = await chromium.launch({ executablePath: chromePath }); page = await browser.newPage(); });
  afterAll(async () => { await browser?.close(); });
  const open = async (html: string) => { await page.goto('about:blank'); await page.setContent(html); return (await readPage(page, 4000)).elements; };

  it('waits for a dialog that opens a moment later, and says so', async () => {
    const els = await open(`<button onclick="setTimeout(() => { const d = document.createElement('div'); d.setAttribute('role','dialog'); d.setAttribute('aria-label','Easy Apply'); d.textContent = 'Contact info'; document.body.append(d); }, 300)">Easy Apply</button>`);
    const r = await clickRef(page, els[0].ref);
    expect(r.change).toMatch(/dialog opened: Easy Apply/i);
  });

  it('says when nothing changed (the click probably missed)', async () => {
    const els = await open('<button>Does nothing</button>');
    const r = await clickRef(page, els[0].ref);
    expect(r.change).toBe('Nothing changed on the page.');
  });

  it('a ticking clock does not keep it waiting', async () => {
    const els = await open(`<span id="c">0</span><button onclick="document.title='x'">Go</button><script>let n=0;setInterval(()=>{document.getElementById('c').textContent=String(++n)},50)</script>`);
    const t0 = Date.now();
    const r = await clickRef(page, els[0].ref);
    expect(Date.now() - t0).toBeLessThan(2500);
    expect(r.change).not.toBe('Nothing changed on the page.'); // the title changed
  });

  it('reports a list that changed', async () => {
    const els = await open(`<ul id="l"><li>one</li></ul><button onclick="for (let i=0;i<5;i++){const li=document.createElement('li');li.textContent='item '+i;document.getElementById('l').append(li)}">More</button>`);
    const r = await clickRef(page, els[0].ref);
    expect(r.change).toMatch(/5 (elements|items) added/);
  });

  it('keeps refs on elements the site redraws while it watches', async () => {
    const els = await open(`<div id="list"><a href="#" onclick="return false">Ravi Teja</a></div><button onclick="const l=document.getElementById('list');l.innerHTML=l.innerHTML.replace(/ data-cua-ref=&quot;[^&quot;]*&quot;/g,'')">Redraw</button>`);
    const ravi = els.find((e) => e.name === 'Ravi Teja')!.ref;
    await clickRef(page, els.find((e) => e.name === 'Redraw')!.ref);
    expect(await page.locator(`[data-cua-ref="${ravi}"]`).count()).toBe(1);
  });

  it('a click that goes to another page reports it', async () => {
    // a real (routed) site: Chrome does not let pages navigate to data: addresses
    await page.route('http://deskauto.test/**', (route) => route.fulfill({ contentType: 'text/html',
      body: route.request().url().endsWith('/job') ? '<title>Job posting</title><h1>FDE</h1>' : '<a href="/job">Open posting</a>' }));
    await page.goto('http://deskauto.test/start');
    const els = (await readPage(page, 4000)).elements;
    const r = await clickRef(page, els[0].ref);
    expect(r.change).toMatch(/Opened .*Job posting/);
    await page.unroute('http://deskauto.test/**');
  });
});
