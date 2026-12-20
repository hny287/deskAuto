/**
 * The command bar (spec 4.1): ⌥Space to talk, ⌥⌘Space to type. Shows what will run, "Show me how instead",
 * recipes and recent tasks, and which AI and app it will use. Speech is sent after a short cancel window.
 */
import { report } from '../ui/errors';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { emitTo, listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Keys, setting } from '../ui/kit';
import '../ui/theme.css';

type Recent = { id: string; text: string; app: string; outcome: string | null };
type Setup = { kind: 'one'; model: { model: string } } | { kind: 'decoupled'; planner: { model: string }; decider: string };

function Bar() {
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const [sending, setSending] = useState<number | null>(null);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [sel, setSel] = useState(0);
  const [note, setNote] = useState('');
  const input = useRef<HTMLInputElement>(null);

  const load = () => {
    void invoke<Recent[]>('session_list', { q: { limit: 5 } }).then(setRecent).catch((e: unknown) => report(e));
    void setting<Setup>('setup').then(setSetup);
    setTimeout(() => input.current?.focus(), 30);
  };
  useEffect(() => {
    load();
    const uns = [
      listen<{ down: boolean }>('talk', (e) => { setListening(e.payload.down); if (e.payload.down) { setText(''); setNote(''); } }),
      listen<{ text: string; error?: string }>('transcript', (e) => {
        setListening(false);
        if (e.payload.error) { setNote(e.payload.error); return; }
        setText(e.payload.text);
        if (e.payload.text.trim()) setSending(Date.now()); // sent after a short cancel window
      }),
      getCurrentWindow().onFocusChanged(({ payload }) => { if (payload) load(); }),
    ];
    return () => { uns.forEach((u) => void u.then((f) => f())); };
  }, []);
  useEffect(() => {
    if (sending === null) return;
    const t = setTimeout(() => void go('do'), 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new transcript starts the cancel window
  }, [sending]);

  async function go(mode: 'do' | 'show') {
    const t = text.trim();
    setSending(null);
    if (!t) return;
    await emitTo('main', 'ask', { text: t, mode, source: 'local' });
    setText('');
    await invoke('window_hide', { which: 'bar' });
  }

  const items = [{ kind: 'run' as const, label: text.trim() || 'Say or type what you need' }, ...recent.map((r) => ({ kind: 'recent' as const, label: r.text, app: r.app }))];
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { if (sending !== null) setSending(null); else void invoke('window_hide', { which: 'bar' }); }
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(items.length - 1, s + 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (sel > 0) { setText(items[sel].label); setSel(0); return; }
      void go(e.metaKey ? 'show' : 'do');
    }
  };
  const brain = setup ? (setup.kind === 'one' ? `${setup.model.model}` : `${setup.planner.model} plans · ${setup.decider === 'rules' ? 'rules check' : `${setup.decider} decides`}`) : 'Choose an AI in Settings';

  return (
    <div className="win dark up m" style={{ borderRadius: 16 }} onKeyDown={onKey}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 18px', borderBottom: '.5px solid rgba(255,255,255,.08)' }}>
        <span className="tile" style={{ width: 28, height: 28, borderRadius: 8, display: 'grid', placeItems: 'center' }} aria-hidden="true">
          <svg width="15" height="13" viewBox="0 0 20 17"><rect x="1" y="1" width="18" height="12" rx="3" fill="none" stroke="#fff" strokeWidth="2" /><path d="M5.5 5.5l2.5 2-2.5 2M10.5 9.5h4" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" /></svg>
        </span>
        <label htmlFor="ask" style={{ position: 'absolute', left: -9999 }}>Ask DeskAuto</label>
        <input id="ask" ref={input} value={text} onChange={(e) => { setText(e.target.value); setSending(null); }} placeholder={listening ? 'Listening…' : 'What do you need?'} style={{ flex: 1, background: 'transparent', border: 0, outline: 0, color: '#fff', font: '22px var(--font)' }} />
        {listening && <span aria-label="listening" style={{ display: 'flex', gap: 3, alignItems: 'center' }}>{[8, 16, 11, 18, 9].map((h, i) => <i key={i} className="m" style={{ width: 3, height: h, borderRadius: 2, background: '#ff8a4c', animation: `breathe .${5 + i}s ease-in-out infinite` }} />)}</span>}
        {sending !== null && <span className="hint">Sending… <kbd>esc</kbd> to cancel</span>}
      </div>
      <div style={{ flex: 1, padding: 8, overflow: 'auto' }}>
        <div className="hint" style={{ padding: '6px 10px' }}>Run</div>
        {items.map((it, i) => (
          <div key={i} className={`list-item${i === sel ? ' sel' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => (i === 0 ? void go('do') : setText(it.label))}>
            <span className="tile" style={it.kind === 'recent' ? { background: 'linear-gradient(140deg,#60a5fa,#1d4ed8)' } : undefined} />
            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.label}</span>
            {it.kind === 'run' ? <span className="hint">Do it <kbd>↩</kbd> · Show me how instead <kbd>⌘</kbd><kbd>↩</kbd></span> : <span className="hint">{it.app}</span>}
            {i === 0 && recent.length > 0 && <span />}
          </div>
        )).flatMap((el, i) => (i === 1 ? [<div key="h" className="hint" style={{ padding: '10px 10px 4px' }}>Recent</div>, el] : [el]))}
        {note && <div className="hint" role="alert" style={{ padding: 10, color: '#fca5a5' }}>{note}</div>}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 14px', borderTop: '.5px solid rgba(255,255,255,.08)', fontSize: 12, color: 'rgba(255,255,255,.55)' }}>
        <span>{brain}</span>
        <span style={{ marginLeft: 'auto' }}>Run <Keys k="↩" /></span>
        <span>Talk <Keys k="⌥ Space" /></span>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Bar />);
