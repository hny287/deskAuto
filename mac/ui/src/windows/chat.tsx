/**
 * The chat window (spec 4.5): chats and recipes on the left; the conversation with a plan card that fills in live
 * (each step's spinner turns into a dot, tagged from cache / verified / approved), approvals and questions inline, and
 * the message box with mode, model and mic.
 */
import { onReport, report } from '../ui/errors';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { emitTo, listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import type { ModelMessage } from 'ai';
import { stepTag } from '../ui/model';
import { Seg, setting } from '../ui/kit';
import '../ui/theme.css';

type Step = { callId: string; name: string; summary?: string; ok?: boolean; approved?: boolean; cached?: boolean; picture?: boolean };
type Turn = { request: string; steps: Step[]; answer?: string; status?: string; asks: { id: number; question: string; kind: 'confirm' | 'approval'; run: string; done?: boolean }[]; notes: string[] };
type Row = { id: string; text: string; app: string; source: string; client: string | null; outcome: string | null; started: number };

const DOTS: Record<string, string> = { violet: '#a78bfa', green: '#34d399', orange: '#ff8a4c' };

function Chat() {
  const [rows, setRows] = useState<Row[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'do' | 'show' | 'confirm'>('do');
  const [busy, setBusy] = useState(false);
  const [model, setModel] = useState('');
  const history = useRef<ModelMessage[]>([]);
  const end = useRef<HTMLDivElement>(null);

  const patch = (f: (t: Turn) => Turn) => setTurns((ts) => (ts.length ? [...ts.slice(0, -1), f(ts[ts.length - 1])] : ts));
  useEffect(() => {
    void invoke<Row[]>('session_list', { q: { limit: 40 } }).then(setRows).catch((e: unknown) => report(e));
    void setting<{ kind: string; model?: { model: string }; planner?: { model: string } }>('setup').then((s) => setModel(s?.model?.model ?? s?.planner?.model ?? 'Choose an AI'));
    const uns = [
      listen<{ event: Record<string, unknown> }>('step', ({ payload: { event: e } }) => {
        if (e.type === 'tool') patch((t) => ({ ...t, steps: [...t.steps, { callId: String(e.callId), name: String(e.name) }] }));
        if (e.type === 'tool_result') patch((t) => ({ ...t, steps: t.steps.map((s) => (s.callId === e.callId ? { ...s, ok: Boolean(e.ok), summary: String(e.summary), approved: String(e.summary).includes('approved') } : s)) }));
      }),
      listen<{ status: string; summary: string; messages: ModelMessage[] }>('run-end', ({ payload }) => {
        setBusy(false);
        history.current = [...history.current, ...payload.messages];
        patch((t) => ({ ...t, answer: payload.summary, status: payload.status }));
        void invoke<Row[]>('session_list', { q: { limit: 40 } }).then(setRows).catch((e: unknown) => report(e));
      }),
      listen<{ run: string; id: number; question: string }>('confirm', ({ payload }) => patch((t) => ({ ...t, asks: [...t.asks, { ...payload, kind: 'confirm' }] }))),
      listen<{ id: number; summary: string; detail: string }>('approval', ({ payload }) => patch((t) => ({ ...t, asks: [...t.asks, { id: payload.id, question: `${payload.summary} ${payload.detail}. It can’t be undone.`, kind: 'approval', run: '' }] }))),
      listen<{ message: string }>('tell', ({ payload }) => patch((t) => ({ ...t, notes: [...t.notes, payload.message] }))),
    ];
    return () => { uns.forEach((u) => void u.then((f) => f())); };
  }, []);
  useEffect(() => end.current?.scrollIntoView({ block: 'end' }), [turns]);
  useEffect(() => { const off = onReport((m) => setTurns((ts) => (ts.length ? [...ts.slice(0, -1), { ...ts[ts.length - 1], notes: [...ts[ts.length - 1].notes, `Error: ${m}`] }] : [{ request: '', steps: [], asks: [], notes: [`Error: ${m}`] }]))); return () => { off(); }; }, []);

  async function send() {
    const t = text.trim();
    if (!t || busy) return;
    setText('');
    setBusy(true);
    setTurns((ts) => [...ts, { request: t, steps: [], asks: [], notes: [] }]);
    await emitTo('main', 'ask', { text: t, mode, source: 'local', history: history.current });
  }
  async function answer(a: Turn['asks'][number], yes: boolean) {
    if (a.kind === 'confirm') await emitTo('main', 'confirm-answer', { id: a.id, yes });
    else {
      const err = await invoke('approval_answer', { run: a.run, id: a.id, yes }).then(() => null, (e: unknown) => String(e));
      if (err) { patch((t) => ({ ...t, notes: [...t.notes, err] })); return; } // keep the card: it can be answered again
    }
    patch((t) => ({ ...t, asks: t.asks.map((x) => (x === a ? { ...x, done: true } : x)) }));
  }
  const newChat = () => { history.current = []; setTurns([]); };

  return (
    <div className="win dark" style={{ flexDirection: 'row' }}>
      <aside style={{ width: 250, borderRight: '.5px solid rgba(255,255,255,.08)', padding: '44px 10px 12px', display: 'flex', flexDirection: 'column', gap: 3, background: 'rgba(255,255,255,.03)' }} data-tauri-drag-region>
        <button onClick={newChat} style={{ textAlign: 'left', background: 'linear-gradient(140deg,rgba(255,160,106,.22),rgba(255,106,61,.16))', marginBottom: 8 }}>＋ New chat <kbd style={{ float: 'right' }}>⌘N</kbd></button>
        <div className="hint" style={{ padding: '4px 8px' }}>Recent</div>
        {rows.map((r) => (
          <div key={r.id} className="list-item" title={r.text}>
            <span className="tile" style={{ background: r.source === 'mcp' ? 'linear-gradient(140deg,#34d399,#059669)' : undefined }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 13 }}>{r.text}</span>
          </div>
        ))}
      </aside>
      <main style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <div className="titlebar" data-tauri-drag-region style={{ paddingLeft: 20 }}><b>{turns[0]?.request ?? 'New chat'}</b></div>
        <div style={{ flex: 1, overflow: 'auto', padding: '20px 26px', display: 'flex', flexDirection: 'column', gap: 16 }} aria-live="polite">
          {turns.map((t, i) => (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="bubble up m">{t.request}</div>
              {(t.steps.length > 0 || !t.status) && (
                <div className="cardbox up m" style={{ maxWidth: 640, overflow: 'hidden' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 14px', borderBottom: '.5px solid rgba(255,255,255,.07)' }}>
                    {t.status ? <span style={{ color: '#34d399' }}>✓</span> : <span className="spin m" />}
                    <b style={{ fontSize: 13 }}>{t.status ? (t.status === 'done' ? 'Done' : t.status === 'stopped' ? 'Stopped' : t.status === 'not_verified' ? 'Not verified' : 'Stopped: something went wrong') : `Working · ${t.steps.length} step${t.steps.length === 1 ? '' : 's'}`}</b>
                    {!t.status && <button style={{ marginLeft: 'auto', fontSize: 12, padding: '3px 9px' }} onClick={() => void emitTo('main', 'shortcut', 'stop')}>Stop <kbd>esc esc</kbd></button>}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 9, padding: '12px 14px', fontSize: 13 }}>
                    {t.steps.map((s) => {
                      const tag = s.summary ? stepTag({ summary: s.summary, approved: s.approved }) : { label: null, tone: null };
                      return (
                        <div key={s.callId} className="up m" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          {s.summary === undefined ? <span className="spin m" /> : <i className="dot" style={{ background: s.ok ? DOTS[tag.tone ?? 'green'] : '#f87171' }} />}
                          <span style={{ flex: 1 }}>{s.summary ?? s.name.replace('mac_', '')}</span>
                          {tag.label && <span className={`tag ${tag.tone}`}>{tag.label}</span>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {t.notes.map((n, j) => <div key={j} className="hint">{n}</div>)}
              {t.asks.filter((a) => !a.done).map((a) => (
                <div key={`${a.kind}${a.id}`} className="cardbox up m" style={{ maxWidth: 520, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }} role="alertdialog">
                  <span>{a.question}</span>
                  <div style={{ display: 'flex', gap: 8 }}><button onClick={() => void answer(a, false)}>{a.kind === 'approval' ? 'Cancel' : 'No'}</button><button className="primary" onClick={() => void answer(a, true)}>{a.kind === 'approval' ? 'Approve' : 'Yes'}</button></div>
                </div>
              ))}
              {t.answer && <div className="up m" style={{ maxWidth: 600, fontSize: 14, lineHeight: 1.6 }}>{t.answer}</div>}
            </div>
          ))}
          <div ref={end} />
        </div>
        <div style={{ padding: '12px 20px 14px' }}>
          <div className="cardbox" style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label htmlFor="msg" style={{ position: 'absolute', left: -9999 }}>Message DeskAuto</label>
            <textarea id="msg" className="text" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask anything, or describe a task…" style={{ background: 'transparent', boxShadow: 'none', resize: 'none', fontSize: 15 }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } if (e.key === 'n' && e.metaKey) newChat(); }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Seg label="Mode" value={mode} onChange={setMode} options={[['do', 'Do it'], ['show', 'Show me'], ['confirm', 'Ask each step']]} />
              <span className="chip">{model}</span>
              <button aria-label="Hold to talk" className="primary" style={{ marginLeft: 'auto', width: 32, height: 32, padding: 0, borderRadius: 10 }}
                onPointerDown={() => void invoke('voice_start').catch((e: unknown) => report(e))}
                onPointerUp={() => void invoke<{ text: string }>('voice_stop').then((t) => setText((x) => `${x}${x ? ' ' : ''}${t.text}`)).catch((e: unknown) => report(e))}>🎙</button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Chat />);
