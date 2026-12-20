/**
 * First run (spec 4.8): what it does and what stays private; which AI (a key, a model on this Mac, or import from a
 * DeskAuto server); two permissions, ticking themselves; then try it.
 */
import { onReport, report } from '../ui/errors';
import { useEffect, useReducer, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { initialWelcome, welcomeNext } from '../ui/model';
import { checkModel, type ModelChoice } from '../agent/providers';
import { tauriIo } from '../agent/io';
import { setSetting } from '../ui/kit';
import '../ui/theme.css';

const DEFAULTS: Record<string, string> = { anthropic: 'claude-sonnet-5-5', openai: 'gpt-5.5', google: 'gemini-3-pro' };
const STEP_TITLE = ['Hold ⌥Space and say what you need.', 'Which AI should DeskAuto use?', 'Two switches, so it can see and click.', 'Try it now.'];
const NEXT = ['Get started', 'Continue', 'Continue', 'Start using DeskAuto'];

function Welcome() {
  const [s, dispatch] = useReducer(welcomeNext, initialWelcome);
  const [provider, setProvider] = useState<'anthropic' | 'openai' | 'google'>('anthropic');
  const [key, setKey] = useState('');
  const [model, setModel] = useState(DEFAULTS.anthropic);
  const [checking, setChecking] = useState('');
  const [local, setLocal] = useState<string[]>([]);
  useEffect(() => { const off = onReport((m) => setChecking(m)); return () => { off(); }; }, []);
  const [server, setServer] = useState('https://');
  const [link, setLink] = useState('');

  useEffect(() => {
    if (s.step !== 3) return;
    const tick = () => void invoke<{ id: string; ok: boolean }[]>('check_setup').then((items) => {
      for (const it of items) if (it.id === 'accessibility' || it.id === 'screen') dispatch({ type: 'permission', which: it.id, granted: it.ok });
    });
    tick();
    const t = setInterval(tick, 1000); // the screen ticks when you grant it (display only)
    return () => clearInterval(t);
  }, [s.step]);

  async function importFromServer() {
    try {
      setChecking('Linking…');
      await invoke('link_connect', { url: server.trim().replace(/\/$/, ''), key: link.trim() });
      setChecking('Importing…');
      const r = await invoke<{ models: number; keys: number; ai_set: boolean }>('link_import');
      setChecking(`Imported ${r.models} models${r.keys ? ` and ${r.keys} keys` : ''}.${r.ai_set ? '' : ' No key came with them: add one in Settings › AI, or set up later.'}`);
      dispatch({ type: 'checked', ok: r.ai_set });
    } catch (e) {
      setChecking(String(e));
    }
  }

  async function check(choice: ModelChoice) {
    setChecking('Checking…');
    const io = await tauriIo({ confirm: async () => false, tell: async () => {} });
    const r = await checkModel(choice, io).catch((e: unknown) => ({ tools: false, images: false, ms: 0, warning: String(e) }));
    setChecking(r.tools ? `✓ Works · tools${r.images ? ' and images' : ''} OK` : `It did not work: ${r.warning ?? 'the model did not use a tool'}`);
    if (!r.tools) report(r.warning ?? 'model check failed', 'model check');
    if (r.tools) await setSetting('setup', { kind: 'one', model: choice });
    dispatch({ type: 'checked', ok: r.tools });
  }
  async function saveKey() {
    if (!key.trim()) return;
    try {
      await invoke('key_set', { provider, key });
    } catch (e) {
      setChecking(`Could not save the key in your Keychain: ${String(e)}`);
      report(e, 'key_set');
      return;
    }
    await check({ provider, model });
  }
  async function findLocal() {
    await setSetting('provider_bases', { 'compatible:ollama': 'http://localhost:11434/v1' });
    const io = await tauriIo({ confirm: async () => false, tell: async () => {} });
    const r = await io.fetch('compatible:ollama')('http://localhost:11434/v1/models', { method: 'GET' }).then((x) => x.json() as Promise<{ data?: { id: string }[] }>).catch(() => null);
    setLocal(r?.data?.map((m) => m.id) ?? []);
    if (!r) setChecking('Ollama is not running on this Mac. Install it from ollama.com, then try again.');
  }

  return (
    <div className="win dark" style={{ flexDirection: 'row' }}>
      <div style={{ width: 380, position: 'relative', overflow: 'hidden', background: 'radial-gradient(380px 380px at 20% 10%,#7b5cf0,transparent 70%),radial-gradient(420px 420px at 100% 100%,#ff8a4c,transparent 70%),#1b1530' }} data-tauri-drag-region>
        <div style={{ position: 'absolute', left: 32, bottom: 30 }}><b style={{ fontSize: 22 }}>Desk<span style={{ color: '#ffb489' }}>Auto</span> for Mac</b><div className="hint">Talk to your Mac. It does the clicking.</div></div>
      </div>
      <div style={{ flex: 1, padding: '34px 40px 28px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {[1, 2, 3, 4].map((n) => <i key={n} style={{ height: 6, borderRadius: 3, width: n === s.step ? 26 : 6, background: n === s.step ? '#ff8a4c' : 'rgba(255,255,255,.18)', transition: 'all .3s' }} />)}
          {s.step > 1 && <button style={{ marginLeft: 'auto', background: 'transparent' }} onClick={() => dispatch({ type: 'back' })}>Back</button>}
        </div>
        <h1 className="up m" key={s.step} style={{ margin: 0, fontSize: 30, letterSpacing: '-.02em' }}>{STEP_TITLE[s.step - 1]}</h1>
        {s.step === 1 && (
          <div className="cardbox" style={{ padding: 6 }}>
            {[['Stays on this Mac', 'Your screen, history and keys. Your voice too, by default.'], ['Goes only to the AI you pick', 'Just what a task needs. Or keep it all local with Ollama.'], ['Your DeskAuto server is optional', 'Link it later for replay on the web and tasks from your phone.']].map(([a, b]) => (
              <div key={a} style={{ padding: 10 }}><b>{a}</b><div className="hint">{b}</div></div>
            ))}
          </div>
        )}
        {s.step === 2 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="cardbox" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8, boxShadow: s.door === 'key' ? '0 0 0 2px #ff8a4c' : undefined }} onClick={() => dispatch({ type: 'door', door: 'key' })}>
              <b>Use my API key</b>
              <div style={{ display: 'flex', gap: 8 }}>
                <select className="text" aria-label="Provider" value={provider} onChange={(e) => { const p = e.target.value as typeof provider; setProvider(p); setModel(DEFAULTS[p]); }}><option value="anthropic">Anthropic</option><option value="openai">OpenAI</option><option value="google">Google</option></select>
                <input className="text" aria-label="API key" type="password" placeholder="Paste your key" value={key} onChange={(e) => setKey(e.target.value)} style={{ flex: 1 }} />
                <input className="text" aria-label="Model" value={model} onChange={(e) => setModel(e.target.value)} style={{ width: 150 }} />
                <button onClick={() => void saveKey()}>Test</button>
              </div>
            </div>
            <div className="cardbox" style={{ padding: 14, boxShadow: s.door === 'local' ? '0 0 0 2px #ff8a4c' : undefined }} onClick={() => { dispatch({ type: 'door', door: 'local' }); void findLocal(); }}>
              <b>Use a model on this Mac</b><div className="hint">{local.length ? `Found: ${local.join(', ')}. Nothing leaves your Mac.` : 'Ollama or LM Studio. Nothing leaves your Mac.'}</div>
              {local.map((m) => <button key={m} style={{ marginTop: 6, marginRight: 6 }} onClick={() => void check({ provider: 'compatible', name: 'ollama', model: m, baseUrl: 'http://localhost:11434/v1' })}>{m}</button>)}
            </div>
            <div className="cardbox" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8, boxShadow: s.door === 'import' ? '0 0 0 2px #ff8a4c' : undefined }} onClick={() => dispatch({ type: 'door', door: 'import' })}>
              <b>Import from DeskAuto</b><div className="hint">Your server’s models (and the keys an admin allowed on Macs). Make the key in Account › Mac app.</div>
              {s.door === 'import' && (
                <div style={{ display: 'flex', gap: 8 }}>
                  <input className="text" aria-label="Server address" value={server} onChange={(e) => setServer(e.target.value)} style={{ flex: 1 }} />
                  <input className="text" aria-label="Server key" type="password" placeholder="dka_…" value={link} onChange={(e) => setLink(e.target.value)} style={{ width: 170 }} />
                  <button onClick={() => void importFromServer()} disabled={!link.trim()}>Import</button>
                </div>
              )}
            </div>
            {checking && <span className="hint" role="status" style={{ color: /error|not|refused|fail|did not|invalid|no key/i.test(checking) ? '#fca5a5' : undefined }}>{checking}</span>}
            <button style={{ alignSelf: 'flex-start', background: 'transparent', color: 'rgba(255,255,255,.6)' }} onClick={() => { dispatch({ type: 'later' }); dispatch({ type: 'next' }); }}>Set up later (Settings › AI)</button>
          </div>
        )}
        {s.step === 3 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {([['accessibility', 'Accessibility', 'Read buttons and fields; click and type.'], ['screen', 'Screen Recording', 'A picture when an app has no buttons to read.']] as const).map(([id, name, why]) => (
              <div key={id} className="cardbox" style={{ padding: 14, display: 'flex', alignItems: 'center', gap: 14 }}>
                <span aria-hidden="true" style={{ width: 28, height: 28, borderRadius: '50%', display: 'grid', placeItems: 'center', background: s.perms[id] ? '#123b2b' : 'transparent', boxShadow: s.perms[id] ? undefined : 'inset 0 0 0 2px rgba(255,255,255,.25)', color: '#34d399' }}>{s.perms[id] ? '✓' : ''}</span>
                <div style={{ flex: 1 }}><b>{name}</b><div className="hint">{why}</div></div>
                {s.perms[id] ? <span style={{ color: '#6ee7b7' }}>On</span> : <button className="primary" onClick={() => void invoke('open_settings_pane', { pane: id })}>Open Settings</button>}
              </div>
            ))}
            <span className="hint">Asked later, only when needed: Microphone and Speech at your first ⌥Space; Notifications for tasks from your phone or Claude.</span>
          </div>
        )}
        {s.step === 4 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><kbd style={{ fontSize: 18, padding: '10px 16px' }}>⌥</kbd><kbd style={{ fontSize: 18, padding: '10px 40px' }}>Space</kbd><span className="hint">Hold, say “open Calculator”, release.</span></div>
            <div className="cardbox" style={{ padding: 14 }}><b>Stop any time</b><div className="hint">Esc twice, or touch the mouse to pause. Sending or deleting always counts down first.</div></div>
          </div>
        )}
        <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'center', gap: 12 }}>
          <button className="primary" disabled={!s.canContinue} style={{ fontSize: 15, padding: '11px 20px', opacity: s.canContinue ? 1 : 0.5 }} onClick={() => { if (s.step === 4) void setSetting('welcomed', true).then(() => getCurrentWindow().close()); else dispatch({ type: 'next' }); }}>{NEXT[s.step - 1]}</button>
          <span className="hint">Step {s.step} of 4</span>
        </div>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Welcome />);
