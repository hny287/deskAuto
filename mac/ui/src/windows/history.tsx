/**
 * History and replay (spec 4.5, 7.2): every task, filtered and searchable; a player that replays the recorded
 * screens with the pointer and a caption per step, a strip of step pictures, and Continue / Run again / Delete.
 */
import { report } from '../ui/errors';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { emitTo } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { historyFilter, type HistoryFilter } from '../ui/model';
import { Seg } from '../ui/kit';
import '../ui/theme.css';

type Row = { id: string; text: string; app: string; source: string; client: string | null; mode: string; outcome: string | null; started: number; steps: number };
type Ev = { type: string; summary?: string; screenshotId?: string; ok?: boolean; pointer?: { x: number; y: number } };

const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
const time = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

function History() {
  const [rows, setRows] = useState<Row[]>([]);
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<Row | null>(null);
  const [frames, setFrames] = useState<{ ev: Ev; url: string | null }[]>([]);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => { void invoke<Row[]>('session_list', { q: { text: q || null, limit: 200 } }).then(setRows).catch((e: unknown) => report(e)); }, [q]);
  useEffect(() => {
    if (!sel) return;
    let urls: string[] = [];
    void invoke<{ events: Ev[] }>('session_get', { id: sel.id }).then(async (s) => {
      const steps = s.events.filter((e) => e.type === 'tool_result');
      const out = await Promise.all(steps.map(async (ev) => {
        if (!ev.screenshotId) return { ev, url: null };
        const buf = await invoke<ArrayBuffer>('picture', { id: ev.screenshotId }).catch(() => null);
        const url = buf ? URL.createObjectURL(new Blob([buf], { type: 'image/png' })) : null;
        if (url) urls.push(url);
        return { ev, url };
      }));
      setFrames(out);
      setAt(0);
      setPlaying(out.length > 1);
    });
    return () => { urls.forEach((u) => URL.revokeObjectURL(u)); urls = []; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per chosen task
  }, [sel?.id]);
  useEffect(() => {
    if (!playing || !frames.length) return;
    const t = setTimeout(() => (at + 1 < frames.length ? setAt(at + 1) : setPlaying(false)), 1400); // replay pacing (display only)
    return () => clearTimeout(t);
  }, [playing, at, frames.length]);

  const shown = historyFilter(rows, filter);
  const groups = shown.reduce<Record<string, Row[]>>((g, r) => { (g[day(r.started)] ??= []).push(r); return g; }, {});
  const lastPic = [...frames.slice(0, at + 1)].reverse().find((f) => f.url)?.url;
  const cur = frames[at];

  return (
    <div className="win dark">
      <div className="titlebar" data-tauri-drag-region style={{ gap: 12 }}>
        <b>History</b>
        <Seg label="Show" value={filter} onChange={setFilter} options={[['all', 'All'], ['done', 'Done'], ['mcp', 'Via AI apps'], ['guide', 'Show me'], ['stopped', 'Stopped']]} />
        <input className="text" aria-label="Search tasks" placeholder="Search tasks, apps, words" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginLeft: 'auto', width: 220 }} />
      </div>
      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        <div style={{ width: 300, overflow: 'auto', padding: 10, borderRight: '.5px solid rgba(255,255,255,.08)' }}>
          {Object.entries(groups).map(([d, rs]) => (
            <div key={d}>
              <div className="hint" style={{ padding: '8px 8px 4px' }}>{d}</div>
              {rs.map((r) => (
                <div key={r.id} className={`list-item${sel?.id === r.id ? ' sel' : ''}`} onClick={() => setSel(r)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setSel(r)}>
                  <span className="tile" style={{ width: 30, height: 30, borderRadius: 8 }} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.text}</div>
                    <div className="hint" style={{ color: r.outcome === 'not_verified' ? '#fca5a5' : undefined }}>{time(r.started)} · {r.app}{r.source === 'mcp' ? ` · via ${r.client ?? 'an AI app'}` : ''} · {(r.outcome ?? 'running').replace('_', ' ')}</div>
                  </div>
                </div>
              ))}
            </div>
          ))}
          {!shown.length && <div className="hint" style={{ padding: 12 }}>Nothing here yet.</div>}
        </div>
        <div style={{ flex: 1, padding: 18, display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
          {sel ? (
            <>
              <div style={{ position: 'relative', flex: 1, borderRadius: 12, overflow: 'hidden', background: '#1b1633', boxShadow: 'var(--hair)', display: 'grid', placeItems: 'center' }}>
                {lastPic ? <img src={lastPic} alt={`Step ${at + 1}`} style={{ maxWidth: '100%', maxHeight: '100%' }} /> : <span className="hint">No pictures for this task.</span>}
                {cur && <span className="up m" key={at} style={{ position: 'absolute', left: 14, bottom: 14, background: 'rgba(20,18,24,.85)', borderRadius: 8, padding: '6px 10px' }}>{at + 1} · {cur.ev.summary}</span>}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <button className="primary" aria-label={playing ? 'Pause' : 'Play'} style={{ borderRadius: '50%', width: 36, height: 36, padding: 0 }} onClick={() => { if (at + 1 >= frames.length) setAt(0); setPlaying(!playing); }}>{playing ? '❚❚' : '▶'}</button>
                <div style={{ flex: 1, display: 'flex', gap: 4, overflowX: 'auto' }}>
                  {frames.map((f, i) => (
                    <button key={i} aria-label={`Step ${i + 1}`} onClick={() => { setAt(i); setPlaying(false); }} style={{ width: 72, height: 44, padding: 0, flex: 'none', borderRadius: 6, overflow: 'hidden', boxShadow: i === at ? '0 0 0 2px #ff8a4c' : 'none', background: f.ev.ok === false ? 'rgba(248,113,113,.3)' : 'rgba(255,255,255,.08)' }}>
                      {f.url ? <img src={f.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span className="hint">{i + 1}</span>}
                    </button>
                  ))}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="primary" onClick={() => void invoke('window_open', { which: 'chat' })}>Continue this task</button>
                <button onClick={() => void emitTo('main', 'ask', { text: sel.text, mode: sel.mode, source: 'local' })}>Run again</button>
                <button style={{ marginLeft: 'auto', color: '#fca5a5', background: 'transparent' }} onClick={() => void invoke('session_delete', { id: sel.id }).then(() => { setSel(null); setRows((r) => r.filter((x) => x.id !== sel.id)); })}>Delete</button>
              </div>
            </>
          ) : <div className="hint" style={{ margin: 'auto' }}>Choose a task to replay it.</div>}
        </div>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<History />);
