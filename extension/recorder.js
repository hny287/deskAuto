// Drawn into the shared tab while the person records a recipe (through the debugger connection; again on every page it
// opens). It notes what they do, in the words the page uses (role and name, like the agent's page state): clicks,
// what they typed into which field, choices in selects, Enter/Escape/Tab. Passwords are never recorded. Each step goes
// to the extension through the __deskautoRec binding; a small red pill says it is recording.

export const RECORDER = `(() => {
  if (window.top !== window) return;
  window.__deskautoRecording = true;
  const send = (s) => { if (window.__deskautoRecording) try { window.__deskautoRec(JSON.stringify(s)); } catch {} };
  const clip = (s, n) => { s = String(s || '').replace(/\\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };
  const roleOf = (e) => {
    const r = e.getAttribute('role'); if (r) return r;
    const t = e.tagName.toLowerCase(), type = (e.getAttribute('type') || '').toLowerCase();
    if (t === 'a') return 'link';
    if (t === 'button' || ['button', 'submit', 'reset'].includes(type)) return 'button';
    if (t === 'select') return 'select';
    if (type === 'checkbox' || type === 'radio') return type;
    if (t === 'input' && type === 'search') return 'searchbox';
    if (t === 'input' || t === 'textarea' || e.isContentEditable) return 'textbox';
    return t;
  };
  const nameOf = (e) => {
    const by = e.getAttribute('aria-labelledby');
    const labelled = by && by.split(/\\s+/).map((id) => document.getElementById(id)?.innerText || '').join(' ');
    return clip(e.getAttribute('aria-label') || labelled || e.labels?.[0]?.innerText || e.getAttribute('placeholder')
      || e.getAttribute('title') || e.getAttribute('alt') || (e.tagName !== 'INPUT' && e.tagName !== 'TEXTAREA' ? e.innerText : '') || e.value || e.getAttribute('name') || '', 80);
  };
  const describe = (e) => { const n = nameOf(e); return roleOf(e) + (n ? ' "' + n + '"' : ''); };
  const field = (e) => e && (e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' || e.isContentEditable);
  const valueOf = (e) => (e.type === 'password' ? '(password, not recorded)' : clip(e.isContentEditable ? e.innerText : e.value, 200));
  let lastEnter = 0;
  const typed = new WeakMap(); // the value last recorded per field: one step per change, not per key
  const commit = (e) => {
    if (!field(e) || ['checkbox', 'radio', 'submit', 'button', 'file'].includes(e.type)) return;
    const v = valueOf(e);
    if (typed.get(e) === v) return;
    typed.set(e, v);
    if (v) send({ kind: 'type', target: describe(e), value: v });
  };
  const pill = () => {
    if (document.querySelector('deskauto-rec')) return;
    const host = document.createElement('deskauto-rec');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:fixed;top:10px;right:10px;z-index:2147483647;pointer-events:none';
    const root = host.attachShadow({ mode: 'open' });
    const p = document.createElement('div');
    p.style.cssText = 'font:600 12px system-ui,sans-serif;color:#fff;background:#d92d20;border-radius:999px;padding:6px 12px;box-shadow:0 2px 10px rgba(0,0,0,.25);display:flex;gap:6px;align-items:center';
    const dot = document.createElement('span');
    dot.style.cssText = 'width:8px;height:8px;border-radius:50%;background:#fff';
    p.append(dot, document.createTextNode('Recording a recipe · stop it in DeskAuto'));
    root.append(p);
    document.documentElement.appendChild(host);
  };
  if (window.__deskautoRecListening) { pill(); return; } // recording again on this page: the listeners are there
  window.__deskautoRecListening = true;
  const CLICKABLE = 'a,button,summary,label,select,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=radio],[role=switch],[role=combobox],input[type=checkbox],input[type=radio],input[type=submit],input[type=button],[onclick],[tabindex]';
  document.addEventListener('click', (ev) => {
    const at = ev.composedPath()[0];
    if (!(at instanceof Element) || at.closest('deskauto-rec,deskauto-halo')) return;
    if (field(at) && !['checkbox', 'radio', 'submit', 'button'].includes(at.type)) return; // focusing a field: its typing is the step
    const e = at.closest(CLICKABLE) || at;
    // Enter in a form makes the browser click its submit button itself (detail 0): the Enter is the step, not this click
    if (ev.detail === 0 && Date.now() - lastEnter < 300 && (e.type === 'submit' || (e.tagName === 'BUTTON' && !e.type))) return;
    send({ kind: 'click', target: describe(e) });
  }, true);
  document.addEventListener('change', (ev) => {
    const e = ev.composedPath()[0];
    if (e instanceof HTMLSelectElement) send({ kind: 'select', target: describe(e), value: clip(e.selectedOptions[0]?.text || e.value, 120) });
    else commit(e);
  }, true);
  document.addEventListener('focusout', (ev) => commit(ev.composedPath()[0]), true);
  document.addEventListener('keydown', (ev) => {
    if (!['Enter', 'Escape', 'Tab'].includes(ev.key)) return;
    const e = ev.composedPath()[0];
    if (ev.key === 'Enter') lastEnter = Date.now();
    commit(e); // what they typed comes before the key that submits it
    send({ kind: 'key', key: ev.key, ...(field(e) ? { target: describe(e) } : {}) });
  }, true);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pill); else pill();
})()`;

export const RECORDER_OFF = `document.querySelector('deskauto-rec')?.remove(); window.__deskautoRecording = false;`;
