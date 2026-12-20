/**
 * The overlay panels (spec 4.2–4.4): `full` (one per display: glow, pointer, ring, marks; click-through), `card`
 * (the progress card) and `hud` (the countdown beside an irreversible action). All driven by `overlay` events.
 */
import { report } from '../ui/errors';
import { useEffect, useReducer, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { listen, emitTo } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { initialOverlay, overlayReducer, type Mark, type OverlayEvent, type Rect } from '../ui/overlay-state';
import '../ui/theme.css';

const q = new URLSearchParams(location.search);
const kind = q.get('kind') ?? 'full';
const origin = { x: Number(q.get('x') ?? 0), y: Number(q.get('y') ?? 0) };
const local = (r: Rect): Rect => ({ x: r.x - origin.x, y: r.y - origin.y, w: r.w, h: r.h });

function useOverlay() {
  const [s, dispatch] = useReducer(overlayReducer, initialOverlay);
  useEffect(() => {
    const un = listen<OverlayEvent>('overlay', (e) => dispatch(e.payload));
    return () => { void un.then((f) => f()); };
  }, []);
  return s;
}

const Pointer = ({ x, y, clicks }: { x: number; y: number; clicks: number }) => (
  <div className="pointer m" style={{ transform: `translate(${x - origin.x - 3}px, ${y - origin.y - 2}px)` }}>
    {clicks > 0 && <i key={clicks} className="ripple m" />}
    <svg width="26" height="26" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 1l11 6-5 1.4L5.6 14z" fill="#ff8a4c" stroke="#fff" strokeWidth="1.2" strokeLinejoin="round" /></svg>
  </div>
);

function MarkView({ m }: { m: Mark }) {
  const r = m.rects.map(local);
  const a = r[0];
  const cx = a.x + a.w / 2, cy = a.y + a.h / 2;
  const stroke = { fill: 'none', stroke: '#ff8a4c', strokeWidth: 3.5, strokeLinecap: 'round' as const };
  let shape: React.ReactNode = null;
  if (m.style === 'circle') {
    const rx = a.w / 2 + 14, ry = a.h / 2 + 10;
    shape = <ellipse className="draw m" style={{ ['--len' as string]: 7 * Math.max(rx, ry) }} cx={cx} cy={cy} rx={rx} ry={ry} {...stroke} />;
  } else if (m.style === 'arrow' && r.length > 1) {
    const b = r[1], bx = b.x + b.w / 2, by = b.y;
    const d = `M${cx} ${a.y + a.h} C ${cx} ${(a.y + by) / 2}, ${bx} ${(a.y + by) / 2 - 60}, ${bx} ${by - 6}`;
    shape = <><path className="draw m" style={{ ['--len' as string]: 2000 }} d={d} {...stroke} /><path d={`M${bx - 9} ${by - 16} L${bx} ${by - 5} L${bx + 9} ${by - 16}`} {...stroke} /></>;
  } else if (m.style === 'underline') {
    shape = <path className="draw m" style={{ ['--len' as string]: a.w + 20 }} d={`M${a.x - 4} ${a.y + a.h + 4} q ${a.w / 2} 6 ${a.w + 8} 0`} {...stroke} />;
  } else if (m.style === 'box' || m.style === 'highlight') {
    shape = <rect className={m.style === 'box' ? 'draw m' : ''} style={{ ['--len' as string]: 2 * (a.w + a.h) + 40 }} x={a.x - 6} y={a.y - 6} width={a.w + 12} height={a.h + 12} rx={8} fill={m.style === 'highlight' ? 'rgba(255,138,76,.25)' : 'none'} stroke="#ff8a4c" strokeWidth={m.style === 'box' ? 3 : 0} />;
  } else if (m.style === 'spotlight') {
    shape = <><defs><mask id={`h${m.id}`}><rect width="100%" height="100%" fill="white" /><rect x={a.x - 10} y={a.y - 10} width={a.w + 20} height={a.h + 20} rx={12} fill="black" /></mask></defs><rect width="100%" height="100%" fill="rgba(0,0,0,.45)" mask={`url(#h${m.id})`} /></>;
  }
  const numbered = m.style === 'steps' ? r : [a];
  return (
    <>
      <svg className="marks" width="100%" height="100%">{shape}</svg>
      {numbered.map((x, i) => (m.style === 'steps' || m.style === 'circle' || m.style === 'arrow') && (
        <span key={i} className="badge m" style={{ left: x.x - 34, top: x.y - 8 }}>{m.style === 'steps' ? i + 1 : m.badge}</span>
      ))}
      {m.text && <div className="callout m" style={{ left: a.x + a.w + 20, top: a.y + a.h + 10 }}>{m.text}</div>}
    </>
  );
}

function Full() {
  const s = useOverlay();
  const ring = s.ring && local(s.ring);
  return (
    <>
      {s.glow && <div className="glow m" />}
      {ring && <div className="ring m" style={{ left: ring.x - 4, top: ring.y - 4, width: ring.w + 8, height: ring.h + 8 }} />}
      {s.marks.map((m) => <MarkView key={m.id} m={m} />)}
      {s.pointer && <Pointer {...s.pointer} />}
    </>
  );
}

function Card() {
  const s = useOverlay();
  const c = s.card;
  const secs = c ? Math.max(0, Math.round((Date.now() - c.t0) / 1000)) : 0;
  return (
    <div className="card" data-tauri-drag-region>
      <span className="icon" data-tauri-drag-region><svg width="18" height="16" viewBox="0 0 20 17" aria-hidden="true"><rect x="1" y="1" width="18" height="12" rx="3" fill="none" stroke="#fff" strokeWidth="2" /><path d="M5.5 5.5l2.5 2-2.5 2M10.5 9.5h4" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" /></svg></span>
      <div className="words" data-tauri-drag-region aria-live="polite">
        {c?.prev && <span key={`was-${c.n}`} className="was m">{c.prev}</span>}
        <span key={`now-${c?.n ?? 0}`} className="now m">{c?.text ?? 'Starting'}</span>
        <span className="meta">Step {c?.n ?? 1} · {secs} s</span>
      </div>
      <kbd>esc</kbd><kbd>esc</kbd>
      <button onClick={() => void emitTo('main', 'shortcut', 'stop')}>Stop</button>
      <span className="bar m"><i /></span>
    </div>
  );
}

function Hud() {
  const s = useOverlay();
  const c = s.countdown;
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!c) return;
    setLeft(c.secs);
    void invoke('sound_play', { name: 'countdown' }).catch((e: unknown) => report(e));
    const t = setInterval(() => setLeft((n) => {
      if (n > 1) void invoke('sound_play', { name: 'countdown' }).catch((e: unknown) => report(e));
      return Math.max(0, n - 1);
    }), 1000); // the on-screen number only; the countdown itself is timed in Rust
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restart only for a new countdown, not on every event
  }, [c?.id]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!c) return;
      if (e.key === 'Escape') void answer(false);
      if (e.key === 'Enter') void answer(true);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });
  if (!c) return null;
  const answer = (yes: boolean) => invoke('approval_answer', { run: c.run, id: c.id, yes });
  return (
    <div className="hud" role="alertdialog" aria-label={c.summary}>
      <div className="row">
        <div key={c.id} className="dial m" style={{ ['--secs' as string]: `${c.secs}s` }}><span>{left}</span></div>
        <div><b>{c.summary}</b><small>{c.detail}</small><span className="warn">Can’t be undone</span></div>
      </div>
      <div className="buttons">
        <button onClick={() => void answer(false)}>Cancel <kbd>esc</kbd></button>
        <button className="primary" onClick={() => void answer(true)}>Send now <kbd>↩</kbd></button>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(kind === 'card' ? <Card /> : kind === 'hud' ? <Hud /> : <Full />);
