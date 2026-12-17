// Drawn into the shared tab while a task runs (through the debugger connection, so no extra site permissions): an
// orange glow inside the page edge, a ring around the element being acted on, and in the bottom-right corner a
// DeskAuto button with the current step in words, its number and time, and Stop. It removes itself if the extension stops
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
      + '.spot{position:fixed;border-radius:12px;box-shadow:0 0 0 2px #ff8a4c,0 0 16px 3px rgba(255,138,76,.6);transition:all .35s cubic-bezier(.2,.8,.2,1);opacity:0}'
      + '.spot.on{opacity:1}'
      + '.fab{position:fixed;right:18px;bottom:18px;display:flex;align-items:center;gap:10px;flex-direction:row-reverse;font:500 13px/1.3 system-ui,sans-serif}'
      + '.btn{width:48px;height:48px;border-radius:50%;background:#1c1917;display:grid;place-items:center;position:relative;flex:none;box-shadow:0 8px 24px rgba(0,0,0,.35)}'
      + '.btn::before{content:"";position:absolute;inset:-3px;border-radius:50%;border:3px solid transparent;border-top-color:#ff8a4c;border-right-color:#ff8a4c;animation:s 1.1s linear infinite}'
      + '@keyframes s{to{transform:rotate(360deg)}}'
      + '.card{display:grid;gap:3px;background:rgba(28,25,23,.95);color:#fff;border-radius:14px;padding:9px 9px 9px 13px;max-width:320px;box-shadow:0 8px 24px rgba(0,0,0,.3);pointer-events:auto}'
      + '.row{display:flex;align-items:center;gap:10px}.t{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
      + '.m{color:#b9b2aa;font-size:12px}'
      + 'button{all:unset;cursor:pointer;padding:5px 11px;border-radius:999px;background:#ff8a4c;color:#111;font:600 12px/1 system-ui,sans-serif}'
      + '@media (prefers-reduced-motion:reduce){.halo,.btn::before{animation:none}.spot{transition:none}}'));
    const spot = el('div', 'spot');
    const fab = el('div', 'fab');
    const btn = el('div', 'btn');
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 20 20'); svg.setAttribute('width', '22'); svg.setAttribute('height', '22');
    const box = document.createElementNS(ns, 'rect');
    for (const [k, v] of [['x', '2'], ['y', '4'], ['width', '16'], ['height', '11'], ['rx', '2'], ['fill', 'none'], ['stroke', '#ff8a4c'], ['stroke-width', '2']]) box.setAttribute(k, v);
    const mark = document.createElementNS(ns, 'path');
    for (const [k, v] of [['d', 'M6 9l2 2-2 2M10 13h4'], ['stroke', '#fff'], ['stroke-width', '1.6'], ['fill', 'none'], ['stroke-linecap', 'round']]) mark.setAttribute(k, v);
    svg.append(box, mark);
    btn.append(svg);
    const card = el('div', 'card');
    const row = el('div', 'row');
    const text = el('span', 't', 'DeskAuto is working here');
    const stop = el('button', '', 'Stop');
    stop.onclick = () => { try { window.__deskautoStop('stop'); } catch {} };
    row.append(text, stop);
    const meta = el('span', 'm', '');
    card.append(row, meta);
    fab.append(btn, card);
    root.append(el('div', 'halo'), spot, fab);
    document.documentElement.appendChild(host);
    // the current step, in words, with its number and the time since the task began
    const paint = () => {
      const s = window.__deskautoS;
      if (!s) return;
      text.textContent = s.text || 'DeskAuto is working here';
      meta.textContent = 'step ' + (s.n || 1) + ' · ' + ((Date.now() - (s.t0 || Date.now())) / 1000).toFixed(1) + ' s';
    };
    window.__deskautoPaint = (fresh) => { if (fresh) spot.classList.remove('on'); paint(); }; // a new step: the ring waits for its element
    window.__deskautoSpot = (r) => {
      if (!r) { spot.classList.remove('on'); return; }
      Object.assign(spot.style, { left: (r.x - 5) + 'px', top: (r.y - 5) + 'px', width: (r.w + 10) + 'px', height: (r.h + 10) + 'px' });
      spot.classList.add('on');
    };
    paint();
    const t = setInterval(() => {
      if (Date.now() - (window.__deskautoBeat || 0) > 5000) { host.remove(); clearInterval(t); return; }
      paint();
    }, 500);
  };
  // after a navigation this runs before the page exists: draw once it does
  if (document.documentElement) draw(); else document.addEventListener('DOMContentLoaded', draw, { once: true });
})()`;

export const OVERLAY_OFF = `document.querySelector('deskauto-halo')?.remove(); window.__deskautoBeat = 0;`;
/** The heartbeat; drawn: the extension keeps the tab drawn in the background (a tiny screencast), so real input works there. */
export const BEAT = (drawn) => `window.__deskautoBeat = Date.now(); window.__deskautoDrawn = ${drawn ? 'true' : 'false'};`;
/** The current step for the corner card: { text, n, t0 } (also sent with every heartbeat, so a new page shows it at once). */
export const STATUS = (s, fresh = true) => `window.__deskautoS = ${JSON.stringify(s ?? null)}; window.__deskautoPaint?.(${fresh});`;
