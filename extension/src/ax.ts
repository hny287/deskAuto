/**
 * The page as Chrome's accessibility tree, and actions by id: a port of browser-use's "Ultrafast mode"
 * (browser_use/ax.py, https://github.com/browser-use/browser-use), MIT License, Copyright (c) 2024 Gregor Zunic.
 * See THIRD_PARTY_NOTICES.md. The page scripts (PROBE_JS … VALUE_JS) are kept as they are there.
 *
 * Changed for DeskAuto's extension: TypeScript over chrome.debugger; no network tracking (the DOM-quiet wait covers it);
 * the agent's cursor glides to each click; a tab the person is not looking at is clicked and typed into from inside
 * the page; password fields are never typed (the person types them).
 *
 * state(): the page in order, one line per control `[id] role "name" = value states`, `## headings` and the text
 * actually shown; `*` marks ids new since the last look. Ids are Chrome backendNodeIds.
 * Each action says what happened: `navigated to <url>`, `page changed` or `no change`.
 */
type Cdp = (method: string, params?: object) => Promise<Record<string, unknown>>;
type AxNode = { nodeId: string; parentId?: string; ignored?: boolean; role?: { value?: unknown }; name?: { value?: unknown }; value?: { value?: unknown };
  properties?: { name: string; value?: { value?: unknown } }[]; childIds?: string[]; backendDOMNodeId?: number };
type Probe = { idle: number; ready: string; url: string; title: string; n: number; doc: number };

const CONTROLS = new Set('button link textbox searchbox combobox listbox option checkbox radio switch slider spinbutton tab menuitem menuitemcheckbox menuitemradio treeitem'.split(' '));
/** Text inside these is one line; text across them is not joined. */
const BLOCKS = new Set(['paragraph', 'listitem', 'row', 'LabelText']);
const NATIVE_INPUTS = new Set(['Date', 'DateTime', 'InputTime']);
const CONTEXT_LOSS = /Execution context was destroyed|Cannot find context|Cannot find default execution context|Inspected target navigated|Target closed|No frame/;

// URL, title, document identity, a counter of DOM mutations (style aside) and form input/change events. Same-origin
// iframes count as the page.
const PROBE_JS = `() => {
  const w = window;
  const watch = (win, counted) => {
    const doc = win.document;
    if (doc.__buWatched) return;
    doc.__buWatched = true;
    if (counted) { w.__buLast = performance.now(); w.__buN++; }
    const styled = new WeakMap();
    new MutationObserver((records) => {
      const now = performance.now();
      let real = false;
      for (const r of records) {
        if (r.attributeName && r.oldValue === r.target.getAttributeNS(r.attributeNamespace, r.attributeName)) continue;
        if (r.attributeName !== 'style') real = true;
        else if (now - (styled.get(r.target) ?? -1e9) > 200) real = true;
        if (r.attributeName === 'style') styled.set(r.target, now);
      }
      if (real) { w.__buLast = now; w.__buN++; }
    }).observe(doc, {subtree: true, childList: true, attributes: true, attributeOldValue: true, characterData: true});
    for (const type of ['input', 'change']) win.addEventListener(type, () => w.__buN++, true);
  };
  const first = !w.__buObs;
  if (first) { w.__buObs = true; w.__buLast = performance.now(); w.__buN = 0; w.__buDoc = Math.random(); watch(w, false); }
  const frames = (win) => {
    for (let i = 0; i < win.frames.length; i++) {
      let f;
      try { f = win.frames[i]; if (!f.document) continue; } catch { continue; }
      watch(f, !first);
      frames(f);
    }
  };
  frames(w);
  return { idle: performance.now() - w.__buLast, ready: document.readyState, url: location.href, title: document.title, n: w.__buN, doc: w.__buDoc };
}`;

// Text actually shown, lowercased with whitespace collapsed. The AX tree keeps opacity:0 text (pre-rendered success
// banners), which agents then report as success; checkVisibility with checkOpacity drops it.
const VISIBLE_JS = `() => {
  const out = [];
  const shown = new Map();
  const roots = [document];
  for (let i = 0; i < roots.length; i++) {
    const walk = document.createTreeWalker(roots[i], NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n.nodeType === Node.ELEMENT_NODE) {
        if (n.shadowRoot) roots.push(n.shadowRoot);
        if (n.contentDocument) roots.push(n.contentDocument);
        continue;
      }
      let e = n.parentElement;
      if (!e || !n.textContent?.trim()) continue;
      while (e.parentElement && getComputedStyle(e).display === 'contents') e = e.parentElement;
      if (!shown.has(e)) shown.set(e, e.checkVisibility({checkOpacity: true, checkVisibilityCSS: true}));
      if (shown.get(e)) out.push(n.textContent);
    }
  }
  return out.join(' ').replace(/\\s+/g, ' ').toLowerCase();
}`;

const POINT_JS = `function(editableCover) {
  const e = this.nodeType === Node.ELEMENT_NODE ? this : this.parentElement;
  if (!e || !e.isConnected) throw Error('Target detached');
  if (e.matches(':disabled') || e.closest('[inert]')) throw Error('Target disabled');
  if (e.matches('input[type=file]')) throw Error('File input: clicking opens the OS file chooser');
  if (!e.checkVisibility({checkOpacity:true, checkVisibilityCSS:true})) throw Error('Target hidden');
  const r = e.getBoundingClientRect(), x = r.x + r.width/2, y = r.y + r.height/2;
  if (!r.width || !r.height || x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) throw Error('Target outside viewport');
  const hit = e.getRootNode().elementFromPoint(x, y);
  const textField = (n) => n && (['INPUT','TEXTAREA'].includes(n.tagName) || n.isContentEditable);
  const covered = !e.contains(hit) && !(hit && hit.contains(e) && getComputedStyle(hit).pointerEvents !== 'none' && hit.tagName === 'LABEL') && !(editableCover && textField(e) && textField(hit));
  let px = x, py = y;
  for (let w = e.ownerDocument.defaultView; w && w.frameElement; w = w.parent) {
    const f = w.frameElement, fr = f.getBoundingClientRect(), cs = getComputedStyle(f);
    px += fr.x + f.clientLeft + parseFloat(cs.paddingLeft);
    py += fr.y + f.clientTop + parseFloat(cs.paddingTop);
  }
  return {x: px, y: py, covered, ours: covered && !!hit && hit.tagName === 'DESKAUTO-HALO'};
}`;
// DeskAuto: its own "working here" pill takes clicks (its Stop button); hidden for the instant of a click under it.
/** The ring around the element being acted on (overlay.js), in the top page's coordinates; null hides it. */
const SPOT = (r: { x: number; y: number; w: number; h: number } | null) => `() => window.__deskautoSpot?.(${JSON.stringify(r)})`;
const RECT_JS = `function() {
  const e = this.nodeType === Node.ELEMENT_NODE ? this : this.parentElement;
  const r = e.getBoundingClientRect();
  let x = r.x, y = r.y;
  for (let w = e.ownerDocument.defaultView; w && w.frameElement; w = w.parent) { const f = w.frameElement.getBoundingClientRect(); x += f.x; y += f.y; }
  return { x, y, w: r.width, h: r.height };
}`;
const HALO = (v: 'hidden' | '') => `() => { const h = document.querySelector('deskauto-halo'); if (h) h.style.visibility = '${v}'; }`;
const CENTER_JS = "function(){const e=this.nodeType===1?this:this.parentElement;e.scrollIntoView({block:'center',inline:'center',behavior:'instant'});}";
const KIND_JS = "function(){const e=this.nodeType===1?this:this.parentElement;if(!e||!e.isConnected)throw Error('Target detached');"
  + "if(e.matches(':disabled')||e.closest('[inert]'))throw Error('Target disabled');"
  + "if(!e.checkVisibility({checkVisibilityCSS:true}))throw Error('Target hidden');"
  + "return {tag:e.tagName,type:e.type||''};}";
const SELECT_JS = `function(want){
  const n = s => String(s).replace(/\\s+/g,' ').trim().toLowerCase(), opts = [...this.options].filter(o => !o.disabled);
  const pre = opts.filter(o => n(o.label).startsWith(n(want)));
  const o = opts.find(o => n(o.label) === n(want) || n(o.value) === n(want)) ?? (pre.length === 1 ? pre[0] : undefined);
  if (!o) throw Error((pre.length > 1 ? 'several options start with ' : 'no option ') + JSON.stringify(want) + '. Options: ' + (pre.length > 1 ? pre : opts).slice(0, 40).map(o => o.label).join(' | '));
  this.value = o.value;
  this.dispatchEvent(new Event('input',{bubbles:true})); this.dispatchEvent(new Event('change',{bubbles:true}));
  return o.label;
}`;
const DATE_JS = "function(v){const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set,old=this.value;"
  + "s.call(this,v);if(this.value!==v){s.call(this,old);throw Error('Invalid native date/time value; use its ISO format');}"
  + "this.dispatchEvent(new Event('input',{bubbles:true}));this.dispatchEvent(new Event('change',{bubbles:true}));}";
const MOVED_JS = 'function(){const e=this.nodeType===1?this:this.parentElement;let a=document.activeElement;'
  + 'while(a&&a.shadowRoot&&a.shadowRoot.activeElement)a=a.shadowRoot.activeElement;'
  + "return !!a&&a!==e&&!e.contains(a)&&(['INPUT','TEXTAREA'].includes(a.tagName)||a.isContentEditable);}";
const ACTIVE_VALUE_JS = `() => { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  return a ? (a.isContentEditable ? a.innerText : (a.value ?? '')) : ''; }`;
const VALUE_JS = "function(){const e=this.nodeType===1?this:this.parentElement;return e.isContentEditable?e.innerText:(e.value??'');}";
// DeskAuto: put files the person attached in the side panel into a file field (bytes, as base64), as a site expects.
const SET_FILES_JS = "function(files){const e=this.nodeType===1?this:this.parentElement;"
  + "if(!(e instanceof HTMLInputElement)||e.type!=='file')throw Error('not a file field: use the field that takes files (it may be hidden: look for [id] file in the page state)');"
  + "const dt=new DataTransfer();for(const f of files){const b=Uint8Array.from(atob(f.data),c=>c.charCodeAt(0));dt.items.add(new File([b],f.name,{type:f.type||'application/octet-stream'}));}"
  + "if(!e.multiple&&files.length>1)throw Error('this field takes one file');"
  + "e.files=dt.files;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return e.files.length;}";
// DeskAuto: for a tab that is not on screen (Chrome waits for a drawn frame before real input), act from inside the page.
const INPAGE_CLICK_JS = "function(){const e=this.nodeType===1?this:this.parentElement;e.scrollIntoView({block:'center'});e.focus?.();"
  + "for(const t of ['pointerdown','mousedown','pointerup','mouseup'])e.dispatchEvent(new (t.startsWith('pointer')?PointerEvent:MouseEvent)(t,{bubbles:true,cancelable:true,view:window}));e.click();}";
const INPAGE_TYPE_JS = "function(a){const e=this.nodeType===1?this:this.parentElement;e.focus();"
  + "if(e instanceof HTMLInputElement||e instanceof HTMLTextAreaElement){Object.getOwnPropertyDescriptor(e instanceof HTMLInputElement?HTMLInputElement.prototype:HTMLTextAreaElement.prototype,'value').set.call(e,a.text);}"
  + "else if(e.isContentEditable){e.textContent=a.text;}"
  + "e.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:a.text}));e.dispatchEvent(new Event('change',{bubbles:true}));"
  + "if(a.enter){const k={key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true,cancelable:true};const go=e.dispatchEvent(new KeyboardEvent('keydown',k));e.dispatchEvent(new KeyboardEvent('keyup',k));if(go&&e.form)e.form.requestSubmit();}}";

const norm = (s: unknown) => String(s ?? '').replace(/[ \t\n\f\r ]+/g, ' ').trim();
const fold = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
const quote = (s: string) => JSON.stringify(s);
const val = (o: { value?: unknown } | undefined) => o?.value;
const prop = (n: AxNode, name: string) => n.properties?.find((p) => p.name === name)?.value?.value;
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export type Ax = ReturnType<typeof createAx>;
export type Mouse = { button?: 'left' | 'right' | 'middle'; clicks?: 1 | 2 | 3 };
const MOUSE_WORDS = (m: Mouse) => `${m.button === 'right' ? 'right-' : m.button === 'middle' ? 'middle-' : ''}${m.clicks === 2 ? 'double-' : m.clicks === 3 ? 'triple-' : ''}click`;

/** cdp: a DevTools command on the shared tab, with a time limit. point: the agent's cursor glides to x, y (best effort). */
/**
 * point: the agent's cursor glides to x, y (best effort). move: the pointer travels there like a hand (real mouse moves
 * along a curved path; set when the person wants it to move like a person). human: type key by key, with a person's
 * rhythm, instead of all at once.
 */
export function createAx(cdp: Cdp, o: { point?: (x: number, y: number) => Promise<void>; move?: (x: number, y: number) => Promise<void>; human?: () => boolean } = {}) {
  let last: Map<number, [string, string]> | null = null; // the ids of the last look, for `*` (new since then)
  const known = new Map<number, [string, string]>(); // every id seen in this tab's looks, for finding a redrawn element again
  const remember = (id: number, what: [string, string]) => {
    known.delete(id);
    known.set(id, what);
    if (known.size > 5000) known.delete(known.keys().next().value!);
  };
  let actedAt = 0;

  async function evaluate<T>(src: string): Promise<T> {
    const r = await cdp('Runtime.evaluate', { expression: `(${src})()`, returnByValue: true, awaitPromise: true });
    const d = r.exceptionDetails as { exception?: { description?: string }; text?: string } | undefined;
    if (d) throw new Error(d.exception?.description ?? d.text ?? 'Page script failed.');
    return (r.result as { value?: T } | undefined)?.value as T;
  }
  async function onNode<T>(id: number, fn: string, arg?: unknown): Promise<T> {
    const { object } = await cdp('DOM.resolveNode', { backendNodeId: id }) as { object?: { objectId?: string } };
    if (!object?.objectId) throw new Error('Node unavailable.');
    try {
      const r = await cdp('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: fn, arguments: [arg === undefined ? {} : { value: arg }], returnByValue: true, awaitPromise: true });
      const d = r.exceptionDetails as { exception?: { description?: string } } | undefined;
      if (d) throw new Error((d.exception?.description ?? 'Node operation failed.').split('\n    at ')[0].replace(/^Error: /, ''));
      return (r.result as { value?: T } | undefined)?.value as T;
    } finally {
      void cdp('Runtime.releaseObject', { objectId: object.objectId }).catch(() => {});
    }
  }
  const probe = () => evaluate<Probe>(PROBE_JS);
  const visible = () => evaluate<boolean>("() => document.visibilityState === 'visible'").catch(() => false);

  /** Event-based wait, never a fixed sleep: the document parsed and no DOM change for quiet ms; at most cap ms (3 s while a page loads). */
  async function settle(cap = 800, quiet = 80, since = 0): Promise<{ why: string; probe: Probe | null }> {
    const start = Date.now();
    let limit = cap;
    let p: Probe | null = null;
    while (Date.now() - start < limit) {
      try {
        p = await probe();
        if (p.ready === 'loading') limit = Math.max(cap, 3000);
        p.idle = Math.min(p.idle, Date.now() - (since || start)); // quiet must be observed after this action began
        if (p.ready !== 'loading' && p.idle >= quiet) return { why: 'quiet', probe: p };
      } catch (e) {
        if (!CONTEXT_LOSS.test(message(e))) return { why: 'error', probe: null };
        p = null; // navigating: wait for the new document
      }
      await sleep(p && p.ready !== 'loading' ? Math.max(20, quiet - p.idle) : 40);
    }
    return { why: 'cap', probe: p };
  }

  /** AX trees of the main frame and of every same-process child frame (other frames fail and are skipped). */
  async function capture(): Promise<{ url: string; nodes: AxNode[] }[]> {
    for (let i = 0; ; i++) {
      try {
        const nodes = ((await cdp('Accessibility.getFullAXTree', {})).nodes ?? []) as AxNode[];
        const children: [string, string][] = [];
        const walk = (t: { childFrames?: { frame: { id: string; url?: string } }[] }) => {
          for (const c of t.childFrames ?? []) { children.push([c.frame.url ?? '', c.frame.id]); walk(c as never); }
        };
        walk(((await cdp('Page.getFrameTree', {})).frameTree ?? {}) as never);
        const frames = await Promise.all(children.map(async ([url, frameId]) => ({ url, nodes: ((await cdp('Accessibility.getFullAXTree', { frameId }).catch(() => ({ nodes: [] }))).nodes ?? []) as AxNode[] })));
        return [{ url: '', nodes }, ...frames];
      } catch (e) {
        if (i >= 20 || !CONTEXT_LOSS.test(message(e))) throw e;
        await sleep(50);
      }
    }
  }

  /** The page as one list in page order. */
  async function state(max = 20_000): Promise<string> { // the whole page in one read (Chrome gives the full tree in one call); leanPrompt keeps only the two newest
    const since = actedAt;
    actedAt = 0;
    const settled = await settle(3000, 80, since);
    const [frames, info, shownText] = await Promise.all([
      capture(),
      settled.probe ? Promise.resolve(settled.probe) : evaluate<{ url: string; title: string }>('() => ({ url: location.href, title: document.title })'),
      evaluate<string>(VISIBLE_JS).catch(() => null),
    ]);
    const previous = last;
    last = new Map();
    const lines: string[] = [];
    const text: string[] = [];
    const flush = () => { if (text.length) { lines.push(text.join(' ')); text.length = 0; } };

    for (const frame of frames) {
      const byId = new Map(frame.nodes.map((n) => [n.nodeId, n]));
      const start = lines.length;
      const walk = (n: AxNode | undefined, inside: string): void => {
        if (!n) return;
        const role = String(val(n.role) ?? '');
        const name = norm(val(n.name));
        const kids = n.childIds ?? [];
        if (n.ignored) { for (const c of kids) walk(byId.get(c), inside); return; }
        if (role === 'StaticText') {
          const t = fold(name);
          if (t && !inside.includes(t) && (shownText === null || shownText.includes(t))) text.push(name);
          return;
        }
        if (role === 'heading' && name) {
          flush();
          lines.push(`## ${name}`);
          for (const c of kids) walk(byId.get(c), fold(name));
          return;
        }
        const id = n.backendDOMNodeId;
        // Focusable wrappers (tabindex=-1 dialogs, <main>) are only controls if they carry a name, value or editing.
        const focusable = prop(n, 'focusable') && role !== 'RootWebArea' && (name || val(n.value) || prop(n, 'editable'));
        if (!id || !(CONTROLS.has(role) || focusable)) {
          if (!BLOCKS.has(role)) { for (const c of kids) walk(byId.get(c), inside); return; }
          flush();
          for (const c of kids) walk(byId.get(c), inside);
          flush();
          return;
        }
        flush();
        if (lines.length && lines[lines.length - 1].toLowerCase() === name.toLowerCase()) lines.pop(); // its label, printed as its name
        const value = norm(val(n.value));
        const checked = prop(n, 'checked'), expanded = prop(n, 'expanded');
        const states = [
          checked === undefined ? '' : checked === 'false' ? 'unchecked' : 'checked',
          expanded === undefined ? '' : expanded ? 'expanded' : 'collapsed',
          prop(n, 'selected') ? 'selected' : '',
          prop(n, 'disabled') && !prop(n, 'focusable') ? 'disabled' : '',
          prop(n, 'focused') ? 'focused' : '',
        ].filter(Boolean);
        // A native <select> keeps its options in a popup child: summarize them instead of listing each.
        const popup = kids.map((c) => byId.get(c)).find((c) => c && val(c.role) === 'MenuListPopup');
        const options: string[] = [];
        const collect = (c: AxNode | undefined): void => {
          if (!c) return;
          if (val(c.role) === 'option') options.push(norm(val(c.name)));
          else for (const k of c.childIds ?? []) collect(byId.get(k));
        };
        collect(popup);
        const shown = popup ? 'select' : role === 'button' && value ? 'file' : role === 'generic' && prop(n, 'editable') ? 'textbox' : role;
        last!.set(id, [shown, name]);
        remember(id, [shown, name]);
        const more = options.length > 5 ? ` | … ${options.length - 5} more` : '';
        lines.push(`${previous && !previous.has(id) ? '*' : ''}[${id}] ${shown}${name ? ` "${clip(name, 150)}"` : ''}${value ? ` = ${quote(clip(value, 100))}` : ''}${states.length ? ` ${states.join(' ')}` : ''}${options.length ? `  options: ${options.slice(0, 5).join(' | ')}${more}` : ''}`);
        if (popup || NATIVE_INPUTS.has(role)) return; // their children are the browser's own widget parts
        const said = fold(`${inside} ${clip(name, 150)} ${value}`); // only what the line showed counts as said
        for (const c of kids) walk(byId.get(c), said);
        flush();
      };
      walk(frame.nodes[0], '');
      flush();
      if (frame.url && lines.length > start) lines.splice(start, 0, `--- frame ${frame.url} ---`);
    }
    // Styled uploaders hide their file input, which drops it from the AX tree; its id still works for uploads.
    try {
      const { root } = await cdp('DOM.getDocument', { depth: 0 }) as { root: { nodeId: number } };
      const { nodeIds } = await cdp('DOM.querySelectorAll', { nodeId: root.nodeId, selector: 'input[type=file]' }) as { nodeIds: number[] };
      const hidden: string[] = [];
      for (const nodeId of nodeIds.slice(0, 20)) {
        const { node } = await cdp('DOM.describeNode', { nodeId }) as { node: { backendNodeId: number; attributes?: string[] } };
        if (last.has(node.backendNodeId)) continue;
        const a = node.attributes ?? [];
        const at = (k: string) => { for (let i = 0; i < a.length; i += 2) if (a[i] === k) return a[i + 1]; return undefined; };
        const name = at('aria-label') ?? at('name') ?? at('id') ?? '';
        last.set(node.backendNodeId, ['file', name]);
        hidden.push(`[${node.backendNodeId}] file "${name}" (hidden)`);
      }
      lines.unshift(...hidden);
    } catch { /* no DOM access: the visible file fields are listed anyway */ }
    const header = `[state] ${info.title} | ${info.url}`;
    const fit = (src: string[], budget: number) => { let size = 0; for (let i = 0; i < src.length; i++) { size += src[i].length + 1; if (size > budget) return i; } return src.length; };
    let body = lines.length ? lines : ['(nothing in the accessibility tree: the page is blank, or a popup hides it; take a screenshot to see it)'];
    // Over max, keep the top and the last fifth: a dialog's Done/Submit is usually its last line.
    if (fit(lines, max) < lines.length) {
      const head = fit(lines, max * 0.8);
      const tail = fit([...lines].reverse(), max * 0.2);
      body = [...lines.slice(0, head), `... ${lines.length - head - tail} lines cut here (browser_read with a larger max to see them)`, ...lines.slice(lines.length - tail)];
    }
    return `${header}\n${body.join('\n')}\n[/state]`;
  }

  /** An element as a person would name it: “Easy apply”, or its role. */
  const label = (id: number) => {
    const n = last?.get(id) ?? known.get(id);
    return n ? (n[1] ? `“${clip(n[1], 40)}”` : `the ${n[0]}`) : 'it';
  };
  const describe = (id: number) => {
    const n = last?.get(id) ?? known.get(id);
    return n ? `[${id}] ${n[0]}${n[1] ? ` "${clip(n[1], 60)}"` : ''}` : `[${id}]`;
  };

  /** Scroll into view and return a clickable, unobstructed center point, or say precisely what is in the way. */
  /** Ring the element about to be acted on (never waits for it, never fails the action). */
  const ring = (id: number) => { void onNode<{ x: number; y: number; w: number; h: number }>(id, RECT_JS).then((r) => evaluate(SPOT(r))).catch(() => {}); };
  async function point(id: number, editableCover = false): Promise<{ x: number; y: number }> {
    await cdp('DOM.scrollIntoViewIfNeeded', { backendNodeId: id }).catch(() => {});
    type P = { x: number; y: number; covered: boolean; ours?: boolean };
    let p = await onNode<P>(id, POINT_JS, editableCover);
    if (!p.covered) { ring(id); return p; }
    try { await onNode(id, CENTER_JS); p = await onNode<P>(id, POINT_JS, editableCover); } catch { /* keep the first answer */ }
    if (p.covered && p.ours) { // only DeskAuto's own pill is in the way: hide it until the click is done (see mouse)
      await evaluate(HALO('hidden')).catch(() => {});
      haloHidden = true;
      p = await onNode<P>(id, POINT_JS, editableCover);
    }
    if (!p.covered) { ring(id); return p; }
    let who = 'another element';
    try {
      const hit = await cdp('DOM.getNodeForLocation', { x: Math.floor(p.x + 0.5), y: Math.floor(p.y + 0.5) }) as { backendNodeId?: number };
      const tree = hit.backendNodeId ? ((await cdp('Accessibility.getPartialAXTree', { backendNodeId: hit.backendNodeId })).nodes ?? []) as AxNode[] : [];
      const byId = new Map(tree.map((a) => [a.nodeId, a]));
      let n = tree.find((a) => a.backendDOMNodeId === hit.backendNodeId);
      const top = n;
      while (n && val(n.role) !== 'RootWebArea' && (n.ignored || !(norm(val(n.name)) || String(val(n.role)).includes('dialog')))) n = n.parentId ? byId.get(n.parentId) : undefined;
      if (!n || val(n.role) === 'RootWebArea') n = top;
      if (n) who = `[${n.backendDOMNodeId}] ${String(val(n.role))} "${clip(norm(val(n.name)), 60)}"`;
      else if (hit.backendNodeId) who = `[${hit.backendNodeId}]`;
    } catch { /* name it vaguely */ }
    throw new Error(`Target covered by ${who}; nothing was clicked`);
  }

  let haloHidden = false;
  let pointer: { x: number; y: number } | null = null; // where this step's mouse went (for the replay)
  /** button and clicks: a right-click, or a double or triple click (selecting a word or a whole line or cell). */
  async function mouse(x: number, y: number, m: Mouse = {}) {
    const button = m.button ?? 'left', clicks = m.clicks ?? 1;
    pointer = { x, y };
    try {
      await (o.move ?? o.point)?.(x, y).catch(() => {});
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      for (let n = 1; n <= clicks; n++) {
        await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: n });
        await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: n });
      }
    } finally {
      if (haloHidden) { haloHidden = false; await evaluate(HALO('')).catch(() => {}); }
    }
  }
  async function key(k: string, code: number, text?: string) {
    const base = { key: k, code: k, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code };
    await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
    if (text) await cdp('Input.dispatchKeyEvent', { type: 'char', ...base, text, unmodifiedText: text });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  }

  /**
   * Type text into what has focus. Like a person (o.human): key by key, 40–110 ms apart, a little longer after a space
   * or punctuation; past 160 characters the rest goes in quick chunks, so a cover letter does not take minutes. Else
   * all at once, the last character as a key (datepickers and autocompletes react to key events, which insertText
   * never sends). Either way the text is exactly the one asked for.
   */
  async function typeText(text: string) {
    const chars = [...text];
    if (!o.human?.()) {
      const lastChar = chars.pop()!;
      if (chars.length) await cdp('Input.insertText', { text: chars.join('') });
      await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: lastChar, text: lastChar });
      await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: lastChar });
      return;
    }
    const HAND = 160;
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i];
      if (i === HAND) { // the rest in quick chunks
        const rest = chars.slice(i);
        for (let j = 0; j < rest.length; j += 24) { await cdp('Input.insertText', { text: rest.slice(j, j + 24).join('') }); await sleep(25); }
        return;
      }
      if (c === '\n') await key('Enter', 13, '\r');
      else if (/^[a-z0-9 ]$/i.test(c)) {
        // letters, digits and space as real key presses: their key codes are their own (A = 65, 0 = 48, space = 32)
        const code = c === ' ' ? 'Space' : /\d/.test(c) ? `Digit${c}` : `Key${c.toUpperCase()}`;
        await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: c, code, text: c, unmodifiedText: c, windowsVirtualKeyCode: c.toUpperCase().charCodeAt(0) });
        await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: c, code });
      } else {
        // everything else as text: a punctuation mark's character code is some other key's code (".", 46, is Delete),
        // so a key press would make the page drop it, or worse. Accents, emoji and other scripts go in the same way.
        await cdp('Input.insertText', { text: c });
      }
      await sleep(40 + Math.random() * 70 + (/[\s.,;:!?]/.test(c) ? 30 + Math.random() * 60 : 0) + (Math.random() < 0.04 ? 150 : 0));
    }
  }

  const change = (before: Probe | null, after: Probe | null) => {
    if (!before || !after) return 'page changed';
    if (after.doc !== before.doc || after.url !== before.url) return `navigated to ${after.url}`;
    return after.n !== before.n ? 'page changed' : 'no change';
  };

  /**
   * Persistent refs: busy sites (LinkedIn, Gmail) redraw their lists, and a redrawn element has a new id. An action on
   * an id that is gone finds the element again by what the last look saw (its role and name), once.
   */
  const GONE = /Target detached|No node with given id|Node unavailable|Could not find node|Cannot find context with specified id/;
  async function refind(id: number): Promise<number | null> {
    const want = known.get(id);
    if (!want || !want[1]) return null;
    const nodes = ((await cdp('Accessibility.getFullAXTree', {})).nodes ?? []) as AxNode[];
    const same = nodes.filter((n) => !n.ignored && n.backendDOMNodeId && n.backendDOMNodeId !== id && norm(val(n.name)) === want[1]
      && (String(val(n.role)) === want[0] || (want[0] === 'textbox' && prop(n, 'editable')) || (want[0] === 'select' && val(n.role) === 'combobox')));
    if (same.length !== 1) return null; // none, or several alike: not a guess worth clicking
    last?.set(same[0].backendDOMNodeId!, want);
    remember(same[0].backendDOMNodeId!, want);
    return same[0].backendDOMNodeId!;
  }

  /** Time spent per phase of the current step, for the trace (step timing forensics). */
  const timing: Record<string, number> = {};
  const lap = (phase: string, since: number) => { timing[phase] = (timing[phase] ?? 0) + (Date.now() - since); };

  /** Runs one action on id and says in one line what happened. */
  async function act(op: string, id: number, body: (id: number) => Promise<string>): Promise<string> {
    const before = await probe().catch(() => null);
    let detail: string;
    let t = Date.now();
    try {
      try { detail = await body(id); } catch (e) {
        const again = GONE.test(message(e)) ? await refind(id).catch(() => null) : null;
        if (!again) throw GONE.test(message(e)) ? new Error('it is no longer on the page (the site redrew or removed it): look at the page again') : e;
        detail = `${await body(again)} (found again: the page redrew it, now [${again}])`;
      }
    } catch (e) { throw new Error(`${op} ${describe(id)} failed: ${message(e)}`); }
    lap('act', t);
    actedAt = Date.now();
    t = Date.now();
    const settled = await settle(800, 80, actedAt);
    lap('settle', t);
    return `[ok] ${op} ${describe(id)}${detail} -> ${change(before, settled.probe)}`;
  }

  return {
    state, settle, describe, label,
    /** Where this step's mouse went (CSS pixels), for the replay; reset at the start of each step. */
    pointer: { get: () => pointer, set: (p: { x: number; y: number } | null) => { pointer = p; } },
    /** This step's time per phase so far; reset at the start of each step. */
    timing: { get: () => ({ ...timing }), reset: () => { for (const k of Object.keys(timing)) delete timing[k]; }, lap },
    click: (id: number, m: Mouse = {}) => act(MOUSE_WORDS(m), id, async (id) => {
      if (!(await visible())) {
        if (m.button && m.button !== 'left' || (m.clicks ?? 1) > 1) throw new Error('the tab is not on screen: only a plain click works there; ask the user to bring the tab to the front');
        await onNode(id, INPAGE_CLICK_JS);
        return ' (from inside the page: the tab is not on screen)';
      }
      const p = await point(id);
      await mouse(p.x, p.y, m);
      return '';
    }),
    /** Move the pointer over an element (menus and tooltips that open on hover). */
    hover: (id: number) => act('hover', id, async (id) => {
      const p = await point(id);
      pointer = { x: p.x, y: p.y };
      await o.point?.(p.x, p.y).catch(() => {});
      await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
      return '';
    }),
    /** Files the person attached in the side panel, into a file field. */
    upload: (id: number, files: { name: string; type: string; data: string }[]) => act('upload', id, async (id) => {
      await onNode<number>(id, SET_FILES_JS, files);
      return ` ${files.map((f) => f.name).join(', ')}`;
    }),
    /** Files on the person's computer, by path, into a file field. */
    uploadPaths: (id: number, paths: string[]) => act('upload', id, async (id) => {
      await cdp('DOM.setFileInputFiles', { backendNodeId: id, files: paths });
      return ` ${paths.join(', ')}`;
    }),
    /** Scroll an element into view (long lists, lazy-loaded pages). */
    scrollTo: (id: number) => act('scroll to', id, async (id) => { await cdp('DOM.scrollIntoViewIfNeeded', { backendNodeId: id }); await onNode(id, CENTER_JS).catch(() => {}); return ''; }),
    /** Where an element can be grabbed (its center, unobstructed): for drags. */
    pointOf: (id: number) => point(id),
    mouse, typeText,
    type: (id: number, text: string, enter = false) => act('type', id, async (id) => {
      const kind = await onNode<{ tag: string; type: string }>(id, KIND_JS);
      if (kind.tag === 'SELECT') return ` = ${quote(await onNode<string>(id, SELECT_JS, text))}`;
      if (kind.tag === 'INPUT' && ['date', 'time', 'datetime-local', 'month', 'week'].includes(kind.type)) { await onNode(id, DATE_JS, text); return ` = ${quote(text)}`; }
      if (kind.tag === 'INPUT' && kind.type === 'password') throw new Error('this is a password field: never type passwords; ask the user to type it in the tab (ask_user)');
      if (!(await visible())) { await onNode(id, INPAGE_TYPE_JS, { text, enter }); return ` = ${quote(clip(text, 60))} (from inside the page: the tab is not on screen)`; }
      const p = await point(id, true);
      await mouse(p.x, p.y);
      // Comboboxes often move focus to their own overlay input on click; type there, not into the hidden original.
      const moved = await onNode<boolean>(id, MOVED_JS).catch(() => false);
      if (!moved) await cdp('DOM.focus', { backendNodeId: id }).catch(() => {});
      const a = { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 };
      await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...a, commands: ['selectAll'] });
      await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...a });
      if (text === '') await key('Backspace', 8);
      else await typeText(text);
      const actual = await (moved ? evaluate<string>(ACTIVE_VALUE_JS) : onNode<string>(id, VALUE_JS)).catch(() => null);
      if (enter) await key('Enter', 13, '\r');
      return ` = ${quote(clip(text, 60))}${moved ? ' (into the focused overlay input)' : ''}${actual !== null && actual !== text ? ` (field now shows ${quote(clip(actual, 60))})` : ''}${enter ? ' +Enter' : ''}`;
    }),
    /** Mark that a non-id action (a key, a scroll, a click at a point) just happened: the next look waits for its quiet. */
    acted() { actedAt = Date.now(); },
    probe, change,
  };
}
