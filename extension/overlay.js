// Drawn into the shared tab while a task runs (through the debugger connection, so no extra site permissions): an
// orange halo around the page and a "DeskAuto is working here · Stop" pill. It removes itself if the extension stops
// checking in (window.__deskautoBeat), e.g. after the debugger was detached from Chrome's own bar.
export const OVERLAY = `(() => {
  if (window.top !== window) return;
  window.__deskautoBeat = Date.now();
  const draw = () => {
    if (document.querySelector('deskauto-halo')) return;
    const host = document.createElement('deskauto-halo');
    host.setAttribute('aria-hidden', 'true'); // ours: never part of the page the agent reads (it could click our own Stop)
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483646;pointer-events:none';
    // Built node by node, not with innerHTML: sites that enforce Trusted Types (Instagram, Facebook) refuse HTML strings.
    const root = host.attachShadow({ mode: 'open' });
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
    root.append(el('style', '', '.halo{position:fixed;inset:0;border-radius:6px;box-shadow:inset 0 0 0 3px #ff8a4c,inset 0 0 28px 6px rgba(255,138,76,.55);animation:p 2.4s ease-in-out infinite}'
      + '@keyframes p{50%{box-shadow:inset 0 0 0 3px #ff8a4c,inset 0 0 40px 10px rgba(255,138,76,.35)}}'
      + '.pill{position:fixed;top:10px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:10px;padding:6px 8px 6px 14px;border-radius:999px;background:#1c1917;color:#fff;font:600 13px/1 system-ui,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.35);pointer-events:auto}'
      + '.dot{width:8px;height:8px;border-radius:50%;background:#ff8a4c;box-shadow:0 0 0 0 rgba(255,138,76,.7);animation:d 1.6s infinite}'
      + '@keyframes d{70%{box-shadow:0 0 0 8px rgba(255,138,76,0)}}'
      + 'button{all:unset;cursor:pointer;padding:5px 10px;border-radius:999px;background:#ff8a4c;color:#111;font:600 12px/1 system-ui,sans-serif}'));
    const pill = el('div', 'pill');
    const stop = el('button', '', 'Stop');
    stop.onclick = () => { try { window.__deskautoStop('stop'); } catch {} };
    pill.append(el('span', 'dot'), document.createTextNode('DeskAuto is working here'), stop);
    root.append(el('div', 'halo'), pill);
    document.documentElement.appendChild(host);
    const t = setInterval(() => { if (Date.now() - (window.__deskautoBeat || 0) > 5000) { host.remove(); clearInterval(t); } }, 1000);
  };
  // after a navigation this runs before the page exists: draw once it does
  if (document.documentElement) draw(); else document.addEventListener('DOMContentLoaded', draw, { once: true });
})()`;

export const OVERLAY_OFF = `document.querySelector('deskauto-halo')?.remove(); window.__deskautoBeat = 0;`;
/** The heartbeat; drawn: the extension keeps the tab drawn in the background (a tiny screencast), so real input works there. */
export const BEAT = (drawn) => `window.__deskautoBeat = Date.now(); window.__deskautoDrawn = ${drawn ? 'true' : 'false'};`;
