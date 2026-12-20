/**
 * Settings (spec 4.9): a Raycast-style preferences window with icon tabs. Every row reads and writes one setting in
 * the store (setting_get / setting_set); keys go only to the Keychain (key_set), never back to this window.
 */
import { onReport, report } from '../ui/errors';
import { useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { SETTINGS_TABS } from '../ui/model';
import { Row, Seg, Toggle, setSetting, setting } from '../ui/kit';
import { checkModel, type ModelChoice, type Setup } from '../agent/providers';
import { tauriIo } from '../agent/io';
import '../ui/theme.css';

type Tab = (typeof SETTINGS_TABS)[number]['id'];

/** One setting, loaded once and saved on change. */
function useSetting<T>(k: string, fallback: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(fallback);
  useEffect(() => { void setting<T>(k).then((x) => { if (x !== null && x !== undefined) setV(x); }); }, [k]);
  return [v, (x: T) => { setV(x); void setSetting(k, x); }];
}

const Pane = ({ children }: { children: ReactNode }) => <div className="cardbox up m">{children}</div>;

function General() {
  const [mode, setMode] = useSetting<'do' | 'show' | 'confirm'>('default_mode', 'do');
  const [drive, setDrive] = useSetting('drive_default', false);
  const [days, setDays] = useSetting('history_days', 30);
  return (
    <Pane>
      <Row label="How it works by default"><Seg label="Default mode" value={mode} onChange={setMode} options={[['do', 'Do it'], ['show', 'Show me'], ['confirm', 'Ask each step']]} /></Row>
      <Row label="While it works"><Seg label="While it works" value={drive ? 'drive' : 'bg'} onChange={(v) => setDrive(v === 'drive')} options={[['bg', 'Behind your windows'], ['drive', 'Take over the pointer']]} /><span className="hint">Behind your windows switches to the pointer only when it must, and asks first.</span></Row>
      <Row label="Progress card"><button onClick={() => void setSetting('card_pos', null)}>Back to the bottom centre</button></Row>
      <Row label="Keep history for"><select className="text" aria-label="Keep history for" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 14, 30, 90, 365].map((d) => <option key={d} value={d}>{d} days</option>)}</select><span className="hint">Screens stay on this Mac.</span></Row>
    </Pane>
  );
}

function KeyRow({ provider, label }: { provider: string; label: string }) {
  const [has, setHas] = useState(false);
  const [key, setKey] = useState('');
  useEffect(() => { void invoke<boolean>('key_has', { provider }).then(setHas); }, [provider]);
  return (
    <Row label={label}>
      <input className="text" type="password" aria-label={`${label} key`} placeholder={has ? 'Saved in your Keychain' : 'Paste a key'} value={key} onChange={(e) => setKey(e.target.value)} style={{ flex: 1 }} />
      <button onClick={() => void invoke('key_set', { provider, key }).then(() => { setKey(''); setHas(true); })} disabled={!key}>Save</button>
      {has && <button onClick={() => void invoke('key_delete', { provider }).then(() => setHas(false))}>Remove</button>}
    </Row>
  );
}

function ModelPicker({ label, value, onChange }: { label: string; value: ModelChoice; onChange: (m: ModelChoice) => void }) {
  return (
    <Row label={label}>
      <select className="text" aria-label={`${label} provider`} value={value.provider} onChange={(e) => onChange({ ...value, provider: e.target.value as ModelChoice['provider'] })}>
        <option value="anthropic">Anthropic</option><option value="openai">OpenAI</option><option value="google">Google</option><option value="compatible">On this Mac / compatible</option>
      </select>
      <input className="text" aria-label={`${label} model`} value={value.model} onChange={(e) => onChange({ ...value, model: e.target.value })} style={{ width: 200 }} />
      {value.provider === 'compatible' && <input className="text" aria-label="Base URL" value={value.baseUrl ?? ''} placeholder="http://localhost:11434/v1" onChange={(e) => onChange({ ...value, baseUrl: e.target.value, name: value.name ?? 'local' })} style={{ flex: 1 }} />}
    </Row>
  );
}

function AI() {
  const fallback: ModelChoice = { provider: 'anthropic', model: 'claude-sonnet-5-5' };
  const [setup, save] = useSetting<Setup>('setup', { kind: 'one', model: fallback });
  const [stats, setStats] = useState<[number, number]>([0, 0]);
  const [check, setCheck] = useState('');
  const [imported, setImported] = useState<{ name: string; provider: string; model: string; has_key: boolean }[]>([]);
  useEffect(() => {
    void invoke<[number, number]>('cache_stats').then(setStats);
    void setting<typeof imported>('imported_models').then((x) => setImported(x ?? []));
  }, []);
  const main = setup.kind === 'one' ? setup.model : setup.planner;
  const saveMain = (m: ModelChoice) => {
    if (m.provider === 'compatible' && m.baseUrl) void setSetting('provider_bases', { [`compatible:${m.name ?? 'local'}`]: m.baseUrl });
    save(setup.kind === 'one' ? { kind: 'one', model: m } : { ...setup, planner: m });
  };
  const test = async () => {
    setCheck('Checking…');
    const r = await checkModel(main, await tauriIo({ confirm: async () => false, tell: async () => {} }));
    setCheck(r.tools ? `✓ Works · tools${r.images ? ', images' : ''} · ${r.ms} ms` : r.warning ?? 'Did not work');
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ textAlign: 'center' }}><Seg label="How DeskAuto thinks" value={setup.kind} onChange={(k) => save(k === 'one' ? { kind: 'one', model: main } : { kind: 'decoupled', planner: main, decider: 'rules', grounder: 'ax' })} options={[['one', 'One model'], ['decoupled', 'Decoupled']]} /></div>
      <Pane>
        {imported.length > 0 && (
          <Row label="From your server">
            <select className="text" aria-label="Imported models" value="" onChange={(e) => {
              const m = imported[Number(e.target.value)];
              if (m) saveMain({ provider: (['anthropic', 'openai', 'google'].includes(m.provider) ? m.provider : 'compatible') as ModelChoice['provider'], model: m.model });
            }}>
              <option value="">Choose a model from DeskAuto…</option>
              {imported.map((m, i) => <option key={i} value={i}>{m.name} · {m.model}{m.has_key ? '' : ' (add its key below)'}</option>)}
            </select>
          </Row>
        )}
        <ModelPicker label={setup.kind === 'one' ? 'Model' : 'Plans the task'} value={main} onChange={saveMain} />
        {setup.kind === 'decoupled' && (
          <>
            <Row label="Checks each step"><select className="text" aria-label="Decider" value={setup.decider} onChange={(e) => save({ ...setup, decider: e.target.value as 'jev' | 'decisions' | 'rules' })}><option value="rules">Rules only (free)</option><option value="jev">Jev</option><option value="decisions">OpenAI Decisions</option></select><span className="hint">fast yes/no on every step</span></Row>
            <Row label="Finds things on screen"><select className="text" aria-label="Grounder" value={setup.grounder === 'ax' ? 'ax' : 'vision'} onChange={(e) => save({ ...setup, grounder: e.target.value === 'ax' ? 'ax' : main })}><option value="ax">Built in (Accessibility)</option><option value="vision">A vision model (the planner)</option></select></Row>
          </>
        )}
        <Row label="Test"><button onClick={() => void test()}>Test the model</button><span className="hint" role="status">{check}</span></Row>
        <Row label="Reuse steps that worked"><span className="hint">{stats[0]} steps cached · {stats[1]} reused</span><button onClick={() => void invoke('cache_clear', { bundle: null }).then(() => setStats([0, 0]))}>Clear</button></Row>
      </Pane>
      <Pane>
        <KeyRow provider="anthropic" label="Anthropic" />
        <KeyRow provider="openai" label="OpenAI" />
        <KeyRow provider="google" label="Google" />
        <KeyRow provider="jev" label="Jev (TypeSafe)" />
      </Pane>
    </div>
  );
}

function Approvals() {
  type A = { countdown_secs: number; per_kind: Record<string, string>; linked: boolean };
  const [a, save] = useSetting<A>('approvals', { countdown_secs: 5, per_kind: {}, linked: false });
  const [blocked, setBlocked] = useSetting<string[]>('blocked_apps', []);
  const [roots, setRoots] = useSetting<string[]>('files_roots', []);
  const [shell, setShell] = useSetting<string[]>('shell_allow', []);
  const [remote, setRemote] = useSetting('allow_scripts_remote', false);
  const list = (v: string[], set: (x: string[]) => void, label: string, ph: string) => <input className="text" aria-label={label} style={{ flex: 1 }} placeholder={ph} defaultValue={v.join(', ')} onBlur={(e) => set(e.target.value.split(',').map((x) => x.trim()).filter(Boolean))} />;
  return (
    <Pane>
      <Row label="Everyday steps"><span>Pre-approved: opening, clicking, typing, saving, moving files</span></Row>
      <Row label="Can’t-undo steps"><select className="text" aria-label="How to approve" value={a.per_kind.send ?? 'countdown'} onChange={(e) => save({ ...a, per_kind: Object.fromEntries(['send', 'submit', 'delete', 'pay', 'post', 'credentials', 'shell', 'close-unsaved', 'quit'].map((k) => [k, e.target.value])) })}><option value="countdown">Countdown at the pointer</option><option value="chat">Ask in the chat</option><option value="dialog">A dialog</option></select><span className="hint">sending, deleting, paying, posting</span></Row>
      <Row label="Countdown length"><input type="range" min={3} max={10} value={a.countdown_secs} aria-label="Countdown seconds" onChange={(e) => save({ ...a, countdown_secs: Number(e.target.value) })} style={{ accentColor: '#ff7a45' }} /><span>{a.countdown_secs} s</span></Row>
      <Row label="When nobody is at the Mac"><span className="hint">Tasks from your phone or an AI app never use the countdown: they ask, and no answer means no.</span></Row>
      <Row label="Never touch">{list(blocked, setBlocked, 'Blocked apps', 'Bundle ids, e.g. com.apple.Terminal')}</Row>
      <Row label="Files DeskAuto may use">{list(roots, setRoots, 'Allowed folders', '~/Desktop, ~/Documents/Work')}</Row>
      <Row label="Commands without asking">{list(shell, setShell, 'Allowed command prefixes', 'ls , git status')}</Row>
      <Row label="Scripts for remote tasks"><Toggle label="Allow scripts, shell and files for phone and AI-app tasks" on={remote} onChange={setRemote} /></Row>
      <Row label="Password fields"><span className="hint">DeskAuto never types into secure fields. It asks you to.</span></Row>
    </Pane>
  );
}

function Voice() {
  const [p, setP] = useSetting('voice_provider', 'mac');
  return (
    <Pane>
      <Row label="Listen with"><Seg label="Voice provider" value={p} onChange={setP} options={[['mac', 'On this Mac'], ['deepgram', 'Deepgram'], ['openai', 'OpenAI']]} /></Row>
      {p !== 'mac' && <KeyRow provider={p} label={p === 'deepgram' ? 'Deepgram' : 'OpenAI'} />}
      <Row label="Spoken replies"><span className="hint">Off. DeskAuto answers on screen unless you ask it to speak.</span></Row>
    </Pane>
  );
}

const ACTIONS: [string, string][] = [['talk', 'Hold to talk'], ['type', 'Type a task'], ['stop', 'Stop'], ['pause', 'Pause / resume'], ['show_me', 'Show me on this screen'], ['chat', 'Open chat'], ['history', 'History']];
const DEFAULT_KEYS: Record<string, string> = { talk: 'Alt+Space', type: 'Alt+Super+Space', stop: 'Control+Alt+Super+Period', pause: 'Control+Alt+KeyP', show_me: 'Alt+KeyS', chat: 'Alt+KeyD', history: 'Shift+Super+KeyH' };
const pretty = (k: string) => k.replace(/Super/g, '⌘').replace(/Alt/g, '⌥').replace(/Control/g, '⌃').replace(/Shift/g, '⇧').replace(/Key/g, '').replace(/Period/, '.').replace(/\+/g, ' ');

const KEY_CHOICES: [string, string][] = [
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((c): [string, string] => [`Key${c}`, c]),
  ...'0123456789'.split('').map((c): [string, string] => [`Digit${c}`, c]),
  ['Space', 'Space'], ['Period', '.'], ['Comma', ','], ['Slash', '/'], ['Semicolon', ';'], ['Quote', "'"], ['BracketLeft', '['], ['BracketRight', ']'],
  ['Backquote', '`'], ['Minus', '-'], ['Equal', '='], ['Enter', 'Return'], ['Escape', 'Esc'],
  ...Array.from({ length: 12 }, (_, i): [string, string] => [`F${i + 1}`, `F${i + 1}`]),
];
const MODS: [string, string][] = [['Control', '⌃'], ['Alt', '⌥'], ['Shift', '⇧'], ['Super', '⌘']];

/** One shortcut's editor: modifier toggles and a key, or press the keys. Nothing here depends on key events reaching the window. */
function ShortcutEdit({ value, onSave, onCancel }: { value: string; onSave: (v: string) => void; onCancel: () => void }) {
  const parts = value.split('+');
  const [mods, setMods] = useState<string[]>(parts.filter((p) => MODS.some(([m]) => m === p)));
  const [key, setKey] = useState(parts.find((p) => !MODS.some(([m]) => m === p)) ?? 'Space');
  const [listening, setListening] = useState(false);
  useEffect(() => {
    if (!listening) return;
    void invoke('hotkeys_pause', { paused: true });
    const onKey = (e: KeyboardEvent) => {
      if (['Meta', 'Alt', 'Shift', 'Control'].includes(e.key)) return;
      e.preventDefault();
      setMods(MODS.map(([m]) => m).filter((m) => (m === 'Control' && e.ctrlKey) || (m === 'Alt' && e.altKey) || (m === 'Shift' && e.shiftKey) || (m === 'Super' && e.metaKey)));
      setKey(e.code);
      setListening(false);
    };
    addEventListener('keydown', onKey, true);
    return () => { removeEventListener('keydown', onKey, true); void invoke('hotkeys_pause', { paused: false }); };
  }, [listening]);
  const combo = [...MODS.map(([m]) => m).filter((m) => mods.includes(m)), key].join('+');
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
      {MODS.map(([m, sym]) => (
        <button key={m} aria-pressed={mods.includes(m)} aria-label={m} onClick={() => setMods((x) => (x.includes(m) ? x.filter((y) => y !== m) : [...x, m]))}
          style={{ minWidth: 34, background: mods.includes(m) ? 'rgba(255,138,76,.35)' : undefined }}>{sym}</button>
      ))}
      <select className="text" aria-label="Key" value={key} onChange={(e) => setKey(e.target.value)}>
        {!KEY_CHOICES.some(([c]) => c === key) && <option value={key}>{key}</option>}
        {KEY_CHOICES.map(([c, t]) => <option key={c} value={c}>{t}</option>)}
      </select>
      <button onClick={() => setListening(!listening)} style={listening ? { boxShadow: '0 0 0 2px #ff8a4c' } : undefined}>{listening ? 'Press keys…' : 'or press keys'}</button>
      <button className="primary" disabled={!mods.length} onClick={() => onSave(combo)}>Save</button>
      <button style={{ background: 'transparent' }} onClick={onCancel}>Cancel</button>
      {!mods.length && <span className="hint">Choose at least one of ⌃ ⌥ ⇧ ⌘.</span>}
    </div>
  );
}

function Shortcuts() {
  const [keys, save] = useSetting<Record<string, string>>('shortcuts', DEFAULT_KEYS);
  const [editing, setEditing] = useState<string | null>(null);
  const [clash, setClash] = useState<Record<string, string>>({});
  const [active, setActive] = useState<Record<string, string>>({});
  useEffect(() => {
    const uns = [
      listen<{ action: string; why: string }[]>('shortcut-clashes', (e) => setClash(Object.fromEntries(e.payload.map((c) => [c.action, c.why])))),
      listen<{ action: string; keys: string }[]>('shortcuts-active', (e) => setActive(Object.fromEntries(e.payload.map((c) => [c.action, c.keys])))),
    ];
    return () => { uns.forEach((u) => void u.then((f) => f())); };
  }, []);
  const set = (id: string, v: string) => { save({ ...DEFAULT_KEYS, ...keys, [id]: v }); setEditing(null); };
  return (
    <Pane>
      {ACTIONS.map(([id, name]) => {
        const v = keys[id] ?? DEFAULT_KEYS[id];
        return (
          <Row key={id} label={name}>
            {editing === id
              ? <ShortcutEdit value={v} onSave={(x) => set(id, x)} onCancel={() => setEditing(null)} />
              : <>
                  <kbd style={{ fontSize: 13, padding: '3px 9px' }}>{pretty(v)}</kbd>
                  <button onClick={() => setEditing(id)}>Edit</button>
                  {v !== DEFAULT_KEYS[id] && <button style={{ background: 'transparent' }} onClick={() => set(id, DEFAULT_KEYS[id])}>Reset</button>}
                  {clash[id]
                    ? <span className="hint" role="alert" style={{ color: '#fca5a5' }}>{clash[id]}</span>
                    : active[id] === v && <span className="hint" style={{ color: '#6ee7b7' }}>✓ active</span>}
                </>}
          </Row>
        );
      })}
      <Row label="Approve now / cancel"><span><kbd>↩</kbd> / <kbd>esc</kbd> on the countdown</span></Row>
    </Pane>
  );
}

function Sounds() {
  const [muted, setMuted] = useSetting('sounds_muted', false);
  const [vol, setVol] = useSetting('sounds_volume', 60);
  const SOUNDS: [string, string][] = [['listen', 'Listening'], ['step', 'Each step'], ['countdown', 'Countdown'], ['done', 'Done'], ['needs', 'Needs you'], ['error', 'Error or stuck']];
  return (
    <Pane>
      <Row label="Sounds"><Toggle label="Sounds on" on={!muted} onChange={(v) => setMuted(!v)} /><span className="hint">Volume</span><input type="range" min={0} max={100} value={vol} aria-label="Volume" onChange={(e) => setVol(Number(e.target.value))} style={{ accentColor: '#ff7a45' }} /></Row>
      {SOUNDS.map(([id, name]) => <Row key={id} label={name}><button onClick={() => void invoke('sound_play', { name: id })}>▶ Play</button></Row>)}
      <Row label=""><span className="hint">Sounds follow macOS’s “Play user interface sound effects”.</span></Row>
    </Pane>
  );
}

type Upd = { current: string; latest: string; newer: boolean; notes: string | null; can_install: boolean };

function Updates() {
  const [u, setU] = useState<Upd | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const check = () => { setMsg('Checking…'); void invoke<Upd>('update_check').then((x) => { setU(x); setMsg(x.newer ? '' : `DeskAuto ${x.current} is up to date.`); }).catch((e) => setMsg(String(e))); };
  useEffect(check, []);
  return (
    <Pane>
      <Row label="Updates">
        <span>DeskAuto {u?.current ?? ''}</span>
        <button onClick={check}>Check now</button>
        <span className="hint" role="status">{msg}</span>
      </Row>
      {u?.newer && (
        <>
          <Row label={`Version ${u.latest}`}>
            {u.can_install
              ? <button className="primary" disabled={busy} onClick={() => { setBusy(true); setMsg('Downloading and checking…'); void invoke('update_install').catch((e) => { setBusy(false); setMsg(String(e)); }); }}>{busy ? 'Updating…' : 'Update and relaunch'}</button>
              : <><button className="primary" onClick={() => void invoke('update_open_page')}>Download</button><span className="hint">This copy updates by download (it is not signed with DeskAuto’s certificate yet).</span></>}
          </Row>
          {u.notes && <Row label="What’s new"><span className="hint" style={{ whiteSpace: 'pre-wrap' }}>{u.notes.slice(0, 600)}</span></Row>}
        </>
      )}
    </Pane>
  );
}

function Diagnostics() {
  const [text, setText] = useState('');
  const copy = async () => {
    const r = await invoke<unknown>('diag_report').catch((e: unknown) => ({ error: String(e) }));
    const t = JSON.stringify(r, null, 2);
    setText(t);
    await navigator.clipboard.writeText(t).catch(() => undefined);
  };
  return (
    <>
      <button className="primary" onClick={() => void copy()}>Copy diagnostics</button>
      {text && <span className="hint">Copied. Paste it to whoever helps you (no keys are in it).</span>}
      {text && <textarea className="text" readOnly value={text} aria-label="Diagnostics" style={{ width: '100%', height: 160, fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 11 }} />}
    </>
  );
}

function Check() {
  const [items, setItems] = useState<{ id: string; label: string; ok: boolean; detail: string; fix: string | null }[]>([]);
  const load = () => void invoke<typeof items>('check_setup').then(setItems);
  useEffect(load, []);
  const fix = (f: string) => (f.startsWith('settings:') ? location.assign(`settings.html#${f.slice(9)}`) : void invoke('open_settings_pane', { pane: f }));
  return (
    <Pane>
      {items.map((i) => (
        <div key={i.id} className="row">
          <span style={{ color: i.ok ? '#34d399' : '#fbbf24', width: 16 }} aria-hidden="true">{i.ok ? '✓' : '!'}</span>
          <span style={{ flex: 1 }}>{i.label}</span><span className="hint">{i.detail}</span>
          {i.fix && <button onClick={() => fix(i.fix!)}>Fix for me</button>}
        </div>
      ))}
      <div className="row"><button onClick={load}>Check again</button><Diagnostics /></div>
    </Pane>
  );
}

function AIApps() {
  type St = { on: boolean; local: string; tunnel: string | null; clients: { name: string; created: number; last_used: number | null }[]; screenshot: boolean };
  const [st, setSt] = useState<St | null>(null);
  const [tunnel, setTunnel] = useSetting<'local' | 'cloudflare' | 'ngrok' | 'tailscale'>('mcp_tunnel', 'local');
  const [name, setName] = useState('Claude');
  const [token, setToken] = useState('');
  const [msg, setMsg] = useState('');
  const load = () => void invoke<St>('mcp_status').then(setSt);
  useEffect(() => { load(); const un = listen('tunnel', load); return () => { void un.then((f) => f()); }; }, []);
  const apply = (on: boolean, t = tunnel, screenshot?: boolean) => void invoke<St>('mcp_set', { on, tunnel: t, screenshot: screenshot ?? null }).then((x) => { setSt(x); setMsg(''); }).catch((e) => setMsg(String(e)));
  if (!st) return null;
  const address = st.tunnel ?? st.local;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <Pane>
        <Row label="Let AI apps use this Mac"><Toggle label="MCP on" on={st.on} onChange={(v) => apply(v)} /><span className="hint">Claude, ChatGPT and other MCP clients can start tasks here. Every task is in History; anything irreversible asks you.</span></Row>
        <Row label="Reach"><Seg label="Tunnel" value={tunnel} onChange={(t) => { setTunnel(t); if (st.on) apply(true, t); }} options={[['local', 'This Mac only'], ['cloudflare', 'Cloudflare'], ['ngrok', 'ngrok'], ['tailscale', 'Tailscale']]} /></Row>
        {st.on && <Row label="Address"><code style={{ fontSize: 12, background: 'rgba(255,255,255,.06)', borderRadius: 6, padding: '5px 9px' }}>{address}</code><button onClick={() => void navigator.clipboard.writeText(address)}>Copy</button></Row>}
        <Row label="Screenshots"><Toggle label="Let AI apps see the screen" on={st.screenshot} onChange={(v) => apply(st.on, tunnel, v)} /><span className="hint">off by default</span></Row>
        {msg && <Row label=""><span className="hint" role="alert" style={{ color: '#fca5a5' }}>{msg}</span></Row>}
      </Pane>
      <Pane>
        {st.clients.map((c) => <Row key={c.name} label={c.name}><span className="hint">{c.last_used ? `last used ${new Date(c.last_used).toLocaleString()}` : 'not used yet'}</span><button style={{ marginLeft: 'auto', color: '#fca5a5', background: 'transparent' }} onClick={() => void invoke('mcp_token_revoke', { name: c.name }).then(load)}>Revoke</button></Row>)}
        <Row label="New client"><input className="text" aria-label="Client name" value={name} onChange={(e) => setName(e.target.value)} /><button onClick={() => void invoke<string>('mcp_token_new', { name }).then((t) => { setToken(t); load(); })}>Make a token</button></Row>
        {token && (
          <Row label="Its token (shown once)">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
              <code style={{ fontSize: 12, wordBreak: 'break-all' }}>{token}</code>
              <span className="hint">{`Claude Code: claude mcp add --transport http deskauto ${address} --header "Authorization: Bearer ${token}"`}</span>
            </div>
          </Row>
        )}
      </Pane>
    </div>
  );
}

function Server() {
  const [st, setSt] = useState<{ linked: boolean; url: string | null; connected: boolean }>({ linked: false, url: null, connected: false });
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [msg, setMsg] = useState('');
  const load = () => void invoke<typeof st>('link_status').then(setSt);
  useEffect(() => { load(); const un = listen('link', load); return () => { void un.then((f) => f()); }; }, []);
  const act = (p: Promise<unknown>, ok: string) => p.then(() => { setMsg(ok); load(); }).catch((e) => setMsg(String(e)));
  if (!st.linked) {
    return (
      <Pane>
        <Row label="Your DeskAuto server"><input className="text" aria-label="Server address" placeholder="https://desk.example.com" value={url} onChange={(e) => setUrl(e.target.value)} style={{ flex: 1 }} /></Row>
        <Row label="Key"><input className="text" type="password" aria-label="Server key" placeholder="From Account › Mac app on your server" value={key} onChange={(e) => setKey(e.target.value)} style={{ flex: 1 }} /><button className="primary" disabled={!url || !key} onClick={() => act(invoke('link_connect', { url, key }), 'Linked.')}>Link</button></Row>
        <Row label=""><span className="hint" role="status">{msg || 'Optional. DeskAuto for Mac works fully without it.'}</span></Row>
      </Pane>
    );
  }
  return (
    <Pane>
      <Row label="Linked to"><i className="dot" style={{ background: st.connected ? '#34d399' : '#fbbf24' }} /><span>{st.url}</span><span className="hint">{st.connected ? 'online' : 'reconnecting…'}</span><button style={{ marginLeft: 'auto', color: '#fca5a5', background: 'transparent' }} onClick={() => act(invoke('link_unlink'), 'Unlinked.')}>Unlink</button></Row>
      <Row label="Import configuration"><span>Your server’s models, with keys for the ones marked “Allow on my Mac” on its Models page (owners and admins). Then choose one in Settings › AI.</span><button className="primary" onClick={() => act(invoke<{ models: number; keys: number }>('link_import').then((r) => setMsg(`Imported ${r.models} models and ${r.keys} keys.`)), msg)}>Import now</button></Row>
      <Row label="Tasks"><span className="hint">Every task is sent to the server for replay on the web; tasks from your phone run here, never while the Mac is locked.</span></Row>
      <Row label=""><span className="hint" role="status">{msg}</span></Row>
    </Pane>
  );
}


function Settings() {
  const [tab, setTab] = useState<Tab>((location.hash.slice(1) as Tab) || 'general');
  const [err, setErr] = useState('');
  useEffect(() => { const off = onReport(setErr); return () => { off(); }; }, []);
  useEffect(() => { const un = listen<Tab>('open-tab', (e) => setTab(e.payload)); return () => { void un.then((f) => f()); }; }, []);
  return (
    <div className="win dark">
      <div style={{ display: 'flex', justifyContent: 'center', gap: 2, padding: '30px 14px 8px', borderBottom: '.5px solid rgba(255,255,255,.08)', background: 'rgba(255,255,255,.025)' }} data-tauri-drag-region role="tablist">
        {SETTINGS_TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, minWidth: 70, padding: '6px 8px', background: tab === t.id ? 'rgba(255,255,255,.1)' : 'transparent' }}>
            <span style={{ width: 26, height: 26, borderRadius: 7, background: t.grad, display: 'grid', placeItems: 'center', fontWeight: 700 }}>{t.glyph}</span>
            <span style={{ fontSize: 11, color: tab === t.id ? '#fff' : 'rgba(255,255,255,.6)' }}>{t.name}</span>
          </button>
        ))}
      </div>
      {err && <div role="alert" style={{ margin: '10px 60px 0', padding: '8px 12px', borderRadius: 8, background: 'rgba(248,113,113,.15)', color: '#fecaca', fontSize: 12, display: 'flex', gap: 10 }}><span style={{ flex: 1 }}>{err}</span><button style={{ background: 'transparent', padding: 0 }} onClick={() => setErr('')}>✕</button></div>}
      <div style={{ flex: 1, overflow: 'auto', padding: '22px 60px' }} role="tabpanel">
        {tab === 'general' && <General />}
        {tab === 'ai' && <AI />}
        {tab === 'apps' && <AIApps />}
        {tab === 'approvals' && <Approvals />}
        {tab === 'voice' && <Voice />}
        {tab === 'shortcuts' && <Shortcuts />}
        {tab === 'sounds' && <Sounds />}
        {tab === 'server' && <Server />}
        {tab === 'check' && <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}><Updates /><Check /></div>}
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Settings />);
