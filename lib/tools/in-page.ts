/**
 * Functions that run inside the page (passed to page.evaluate, or sent as source over the DevTools protocol by the
 * Chrome extension's agent). Each is self-contained: no imports, no helpers from outside its own body.
 */
export type Element = { ref: string; role: string; name: string; value?: string; href?: string };
const NAME_MAX = 100;

/** One line per element: `e3 textbox "Email" value="ana@example.com"`. */
export function formatElements(els: Element[]): string {
  if (!els.length) return '(no interactive elements)';
  return els.map((e) => {
    const name = e.name.length > NAME_MAX ? `${e.name.slice(0, NAME_MAX)}…` : e.name;
    const href = e.href && (e.href.length > 120 ? `${e.href.slice(0, 120)}…` : e.href);
    return [e.ref, e.role, name && `"${name}"`, e.value !== undefined && `value="${e.value.slice(0, 60)}"`, href && `→ ${href}`].filter(Boolean).join(' ');
  }).join('\n');
}

// Runs in the page: tag visible interactive elements with data-cua-ref and describe them.
export function snapshotInPage(maxChars: number) {
  const sel = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=option],[contenteditable=true]';
  document.querySelectorAll('[data-cua-ref]').forEach((e) => e.removeAttribute('data-cua-ref'));
  const shown = (e: HTMLElement) => {
    const r = e.getBoundingClientRect(); const st = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
  };
  const describe = (e: HTMLElement) => {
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
    const a = e as HTMLAnchorElement;
    const href = tag === 'a' && /^https?:/.test(a.href) && a.href.split('#')[0] !== location.href.split('#')[0] ? a.href : undefined;
    return { role, name: name.replace(/\s+/g, ' ').trim(), value, href };
  };
  const visible = [...document.querySelectorAll<HTMLElement>(sel)].filter(shown).slice(0, 300);
  const elements = visible.map((e, i) => {
    const ref = `e${i + 1}`;
    e.setAttribute('data-cua-ref', ref);
    return { ref, ...describe(e) };
  });
  // Kept in the page so a click can find an element again after the site redraws it (lib/tools/browser.ts resolveRef).
  const w = window as unknown as { __cuaFind?: unknown; __cuaRefs?: Record<string, { role: string; name: string }> };
  w.__cuaRefs = Object.fromEntries(elements.map((e) => [e.ref, { role: e.role, name: e.name }]));
  w.__cuaFind = (want: { role: string; name: string }) =>
    [...document.querySelectorAll<HTMLElement>(sel)].filter(shown).find((e) => { const d = describe(e); return d.role === want.role && d.name === want.name; });
  return { text: (document.body?.innerText ?? '').slice(0, maxChars), elements };
}

// Runs in the page: watch what changes (a MutationObserver) from just before an action. Ticking numbers (clocks,
// counters) and DeskAuto's own cursor and halo are ignored; elements the site redraws get their refs back.
export function watchInPage() {
  type W = { __cuaWatch?: { obs: MutationObserver; last: number; added: number; removed: number; text: number; dialogs: string[]; url: string; title: string };
    __cuaRefs?: Record<string, { role: string; name: string }>; __cuaFind?: (w: { role: string; name: string }) => HTMLElement | undefined };
  const w = window as unknown as W;
  w.__cuaWatch?.obs.disconnect();
  const DIALOG = '[role=dialog],[role=alertdialog],dialog[open],[aria-modal=true]';
  const ours = (n: Node | null) => !!(n instanceof globalThis.Element ? n : n?.parentElement)?.closest('deskauto-cursor,deskauto-halo,head');
  const label = (e: globalThis.Element) => (e.getAttribute('aria-label') || e.querySelector('h1,h2,h3,[role=heading]')?.textContent || e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const digitless = (t: string | null) => (t ?? '').replace(/\d+/g, '').trim();
  const st = { obs: null as unknown as MutationObserver, last: Date.now(), added: 0, removed: 0, text: 0, dialogs: [] as string[], url: location.href, title: document.title };
  st.obs = new MutationObserver((list) => {
    let changed = false, lostRefs = false;
    for (const m of list) {
      if (ours(m.target)) continue;
      if (m.type === 'characterData') {
        if (digitless(m.oldValue) !== digitless(m.target.nodeValue)) { st.text++; changed = true; }
      } else if (m.type === 'attributes') {
        const t = m.target as globalThis.Element;
        if (t.matches(DIALOG) && !st.dialogs.includes(label(t))) st.dialogs.push(label(t));
        changed = true;
      } else {
        const added = [...m.addedNodes].filter((n) => !ours(n)), removed = [...m.removedNodes];
        if (added.every((n) => n.nodeType === 3) && removed.every((n) => n.nodeType === 3)) { // text swapped: a clock?
          if (added.map((n) => digitless(n.textContent)).join() !== removed.map((n) => digitless(n.textContent)).join()) { st.text++; changed = true; }
          continue;
        }
        for (const n of added) if (n instanceof Element) {
          st.added++; changed = true;
          const d = n.matches(DIALOG) ? n : n.querySelector(DIALOG);
          if (d && !st.dialogs.includes(label(d))) st.dialogs.push(label(d));
        }
        for (const n of removed) if (n instanceof Element) {
          st.removed++; changed = true;
          if (n.matches('[data-cua-ref]') || n.querySelector('[data-cua-ref]')) lostRefs = true;
        }
      }
    }
    if (changed) st.last = Date.now();
    if (lostRefs && w.__cuaRefs && w.__cuaFind) { // the site redrew elements the agent read: give them their refs back
      for (const [ref, want] of Object.entries(w.__cuaRefs)) {
        if (document.querySelector(`[data-cua-ref="${ref}"]`)) continue;
        w.__cuaFind(want)?.setAttribute('data-cua-ref', ref);
      }
    }
  });
  st.obs.observe(document, { subtree: true, childList: true, characterData: true, characterDataOldValue: true, attributes: true, attributeFilter: ['open', 'hidden', 'aria-hidden', 'aria-modal'] });
  w.__cuaWatch = st;
}

// Runs in the page: wait until it has been quiet a moment (or a cap), then say what changed.
export function settleInPage(o: { quiet: number; max: number }) {
  type St = { obs: MutationObserver; last: number; added: number; removed: number; text: number; dialogs: string[]; url: string; title: string };
  const st = (window as unknown as { __cuaWatch?: St }).__cuaWatch;
  if (!st) return Promise.resolve(null); // a new document: the click went to another page
  const t0 = Date.now();
  return new Promise<{ added: number; removed: number; text: number; dialogs: string[]; urlChanged: string | null; title: string | null }>((done) => {
    const tick = () => {
      const now = Date.now();
      if (now - Math.max(st.last, t0) >= o.quiet || now - t0 >= o.max) { // quiet counts from after the action, not from when watching began
        st.obs.disconnect();
        done({ added: st.added, removed: st.removed, text: st.text, dialogs: st.dialogs,
          urlChanged: location.href !== st.url ? location.href : null, title: document.title !== st.title ? document.title : null });
      } else setTimeout(tick, 50);
    };
    tick();
  });
}

export type Change = { added: number; removed: number; text: number; dialogs: string[]; urlChanged: string | null; title: string | null };

/** What an action changed, in a line the agent can act on (r: settleInPage's answer; null when another page loaded). */
export function describeChange(r: Change | null, opened?: { title: string; url: string }): string {
  if (!r) return `Opened “${opened?.title ?? ''}” (${opened?.url ?? ''}).`;
  const parts: string[] = [];
  if (r.dialogs.length) parts.push(`A dialog opened: ${r.dialogs.filter(Boolean).join('; ') || 'untitled'}.`);
  if (r.urlChanged) parts.push(`The address is now ${r.urlChanged}.`);
  if (r.title) parts.push(`The page title is now “${r.title}”.`);
  if (r.added || r.removed) parts.push(`${r.added} elements added, ${r.removed} removed.`);
  else if (r.text && !parts.length) parts.push('Some text on the page changed.');
  return parts.length ? parts.join(' ') : 'Nothing changed on the page.';
}

// Runs in the page: find a ref's element again after the site redrew it (by the role and name browser_read saw).
export function resolveInPage(ref: string): boolean {
  if (document.querySelector(`[data-cua-ref="${ref}"]`)) return true;
  const w = window as unknown as { __cuaFind?: (want: { role: string; name: string }) => HTMLElement | undefined; __cuaRefs?: Record<string, { role: string; name: string }> };
  const want = w.__cuaRefs?.[ref];
  const e = want && w.__cuaFind?.(want);
  if (!e) return false;
  e.setAttribute('data-cua-ref', ref);
  return true;
}

// Runs in the page: the agent's cursor glides to the element (and a ripple marks the click). Drawn in a shadow root
// that takes no clicks and holds no text; built node by node (Trusted Types sites refuse HTML strings).
// target: an element's ref, or a point on the screen (CSS pixels, e.g. a cell in Google Sheets' canvas). instant: the
// cursor jumps there (the extension moves it along a hand-like path, one step at a time); ring: the click's ripple.
export async function pointInPage(target: string | { x: number; y: number; instant?: boolean; ring?: boolean }): Promise<void> {
  let x: number, y: number;
  const instant = typeof target !== 'string' && !!target.instant, ring = typeof target !== 'string' && !!target.ring;
  if (typeof target === 'string') {
    const e = document.querySelector(`[data-cua-ref="${target}"]`) as HTMLElement | null;
    if (!e) return;
    e.scrollIntoView({ block: 'center', inline: 'center' });
    const r = e.getBoundingClientRect();
    x = r.left + r.width / 2; y = r.top + r.height / 2;
  } else ({ x, y } = target);
  let host = document.querySelector('deskauto-cursor') as HTMLElement | null;
  if (!host) {
    host = document.createElement('deskauto-cursor');
    host.setAttribute('aria-hidden', 'true'); // ours: not part of the page the agent reads
    host.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;left:50vw;top:50vh;transition:left .22s ease,top .22s ease;width:0;height:0';
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = 'svg{position:absolute;left:-3px;top:-2px;width:22px;height:22px;filter:drop-shadow(0 1px 2px rgba(0,0,0,.45))}'
      + 'i{position:absolute;left:-14px;top:-14px;width:28px;height:28px;border-radius:50%;border:2px solid #ff8a4c;opacity:0}'
      + 'i.go{animation:r .45s ease-out}@keyframes r{from{transform:scale(.3);opacity:1}to{transform:scale(1.4);opacity:0}}';
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS(ns, 'path');
    for (const [k, v] of [['d', 'M3 2l7 19 2.6-7.6L20 11z'], ['fill', '#ff8a4c'], ['stroke', '#fff'], ['stroke-width', '1.5'], ['stroke-linejoin', 'round']]) path.setAttribute(k, v);
    svg.appendChild(path);
    root.append(style, svg, document.createElement('i'));
    document.documentElement.appendChild(host);
  }
  host.style.transition = instant ? 'none' : 'left .22s ease,top .22s ease';
  host.style.left = `${x}px`;
  host.style.top = `${y}px`;
  if (instant && !ring) return;
  if (!instant) await new Promise((ok) => setTimeout(ok, 240)); // let the glide land before the click
  const ripple = host.shadowRoot?.querySelector('i');
  ripple?.classList.remove('go'); void ripple?.getBoundingClientRect(); ripple?.classList.add('go');
}

// Runs in the page: where to click a ref (its centre, in CSS pixels of the viewport), and whether the page is on screen.
export function targetInPage(ref: string): { x: number; y: number; visible: boolean; password: boolean } | null {
  const e = document.querySelector(`[data-cua-ref="${ref}"]`) as HTMLElement | null;
  if (!e) return null;
  e.scrollIntoView({ block: 'center', inline: 'center' });
  const r = e.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, visible: document.visibilityState === 'visible', password: (e.getAttribute('type') ?? '').toLowerCase() === 'password' };
}

// Runs in the page: click from inside it (when real input cannot reach a tab that is not on screen). Pointer and
// mouse events first: many sites (React and others) listen for those, not only for click.
export function clickInPage(ref: string): void {
  const e = document.querySelector(`[data-cua-ref="${ref}"]`) as HTMLElement | null;
  if (!e) throw new Error(`Element ${ref} is no longer on the page: read the page again.`);
  e.scrollIntoView({ block: 'center' });
  e.focus?.();
  for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
    e.dispatchEvent(new (t.startsWith('pointer') ? PointerEvent : MouseEvent)(t, { bubbles: true, cancelable: true, view: window }));
  }
  e.click();
}

// Runs in the page: focus a field and select what is in it, so typed text replaces it.
export function focusSelectInPage(ref: string): void {
  const e = document.querySelector(`[data-cua-ref="${ref}"]`) as HTMLElement | null;
  if (!e) throw new Error(`Element ${ref} is no longer on the page: read the page again.`);
  e.focus();
  if (e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement) e.select();
  else if (e.isContentEditable) { const r = document.createRange(); r.selectNodeContents(e); const s = getSelection(); s?.removeAllRanges(); s?.addRange(r); }
}

// Runs in the page: set a field's value from inside it (a tab not on screen), the way frameworks notice (React).
export function fillInPage(a: { ref: string; text: string; submit: boolean }): void {
  const e = document.querySelector(`[data-cua-ref="${a.ref}"]`) as HTMLInputElement | HTMLTextAreaElement | HTMLElement | null;
  if (!e) throw new Error(`Element ${a.ref} is no longer on the page: read the page again.`);
  e.focus();
  if (e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement) {
    const proto = e instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(e, a.text);
  } else if (e.isContentEditable) {
    e.textContent = a.text;
  }
  e.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: a.text }));
  e.dispatchEvent(new Event('change', { bubbles: true }));
  if (a.submit) {
    const enter = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
    const go = e.dispatchEvent(new KeyboardEvent('keydown', enter));
    e.dispatchEvent(new KeyboardEvent('keyup', enter));
    const form = (e as HTMLInputElement).form;
    if (go && form) form.requestSubmit();
  }
}

// Runs in the page: press a key on whatever has focus (a tab not on screen).
export function keyInPage(key: string): void {
  const t = (document.activeElement ?? document.body) as HTMLElement;
  const o = { key, bubbles: true, cancelable: true };
  t.dispatchEvent(new KeyboardEvent('keydown', o));
  t.dispatchEvent(new KeyboardEvent('keyup', o));
}

// Runs in the page: scroll about one screen, the page itself or (sites like LinkedIn and Gmail) its biggest scrolling area.
export function scrollInPage(down: boolean): { atEnd: boolean } {
  const by = Math.round(innerHeight * 0.8) * (down ? 1 : -1);
  const can = (e: globalThis.Element) => e.scrollHeight > e.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(e).overflowY);
  const root = document.scrollingElement ?? document.documentElement;
  let el: globalThis.Element = root;
  if (root.scrollHeight <= innerHeight + 4) {
    let best = 0;
    for (const e of document.querySelectorAll('body *')) if (can(e) && e.clientHeight > best) { best = e.clientHeight; el = e; }
  }
  const before = el.scrollTop;
  el.scrollBy(0, by);
  return { atEnd: el.scrollTop === before };
}

// Runs in the page: where it is, and its size (for a screenshot at half scale).
export function pageInfo(): { url: string; title: string; ready: string; w: number; h: number; dpr: number } {
  return { url: location.href, title: document.title, ready: document.readyState, w: innerWidth, h: innerHeight, dpr: devicePixelRatio || 1 };
}

// Runs in the page: a visible link to this address, tagged so it can be clicked (with the cursor) instead of jumping there.
export function linkInPage(url: string): string | null {
  const norm = (u: string) => { try { const x = new URL(u, location.href); return (x.origin + x.pathname).replace(/\/$/, '') + x.search; } catch { return u; } };
  const want = norm(url);
  const a = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].find((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && norm(e.href) === want && (!e.target || e.target === '_self');
  });
  if (!a) return null;
  a.setAttribute('data-cua-ref', 'link');
  return 'link';
}

// Runs in the page: the main text of an article or post (its <article>, or the page's main region), without menus.
export function articleTextInPage(max: number): { title: string; url: string; text: string; cut: boolean } {
  const pick = () => {
    const arts = [...document.querySelectorAll('article')].sort((a, b) => b.innerText.length - a.innerText.length);
    return arts[0] ?? document.querySelector('main, [role=main]') ?? document.body;
  };
  const text = (pick() as HTMLElement).innerText.replace(/\n{3,}/g, '\n\n').trim();
  return { title: document.title, url: location.href, text: text.slice(0, max), cut: text.length > max };
}

// Runs in the page: a paste into what has focus, from inside it (a tab not on screen cannot take a real paste).
export function pasteInPage(a: { html: string; text: string }): void {
  const dt = new DataTransfer();
  dt.setData('text/plain', a.text);
  if (a.html) dt.setData('text/html', a.html);
  const t = (document.activeElement ?? document.body) as HTMLElement;
  const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
  if (t.dispatchEvent(ev) && (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement)) { // no one handled it: insert the text
    t.setRangeText(a.text, t.selectionStart ?? t.value.length, t.selectionEnd ?? t.value.length, 'end');
    t.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: a.text }));
  }
}
