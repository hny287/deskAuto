// The extension's side panel, native: built into the extension from the dashboard's own components (pnpm build →
// extension/panel/). It talks to the person's DeskAuto with a scoped 12-hour panel token minted from the extension's key.
import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Toaster, toast } from 'sonner';
import { ArrowUp, Circle, ClipboardList, ExternalLink, FileText, Paperclip, X, Globe, Hand, LogOut, Minus, MoreHorizontal, Plus, SlidersHorizontal, Square, Unplug } from 'lucide-react';
import { Settings, SettingsSummary, sessionFields, useSettings } from './settings';
import { DraftView, RecordingView, useRecipeRecorder, type Recording } from './recipe';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { PendingCard } from '@/components/desk/ask';
import { usePanelChat } from '@/components/desk/panel-chat';
import { SkillChips, SlashSuggest } from '@/components/desk/skill-picker';
import { StepFeed } from '@/components/desk/steps';
import { apiUrl, setApiBase, setApiToken } from '@/lib/client';
import { cn } from '@/lib/utils';
import { shareable } from '../tabs.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
declare const chrome: any;
type State = { address: string; status: 'signed-out' | 'connecting' | 'connected' | 'reconnecting'; error: string;
  share: { tabId: number; title: string; url: string; shareId?: string } | null; working: boolean; request: { requestId: string; title: string } | null; recording: Recording | null; files?: { name: string; size: number }[] };
type Tab = { id: number; url?: string; title?: string; favIconUrl?: string };

const bg = async (m: object) => {
  const r = await chrome.runtime.sendMessage(m);
  if (!r?.ok) throw new Error(r?.error ?? 'The extension did not answer.');
  return r;
};
const activeTab = async (): Promise<Tab | undefined> => (await chrome.tabs.query({ active: true, currentWindow: true }))[0];

/** The extension's state from its background worker, and the tab you are looking at. */
function useExtension() {
  const [state, setState] = useState<State | null>(null);
  const [tab, setTab] = useState<Tab | undefined>();
  const refreshTab = useCallback(() => { void activeTab().then(setTab); }, []);
  useEffect(() => {
    void bg({ type: 'state' }).then((s) => setState(s as State), () => {});
    const onMsg = (m: { type: string; state: State }) => { if (m.type === 'state') setState(m.state); };
    chrome.runtime.onMessage.addListener(onMsg);
    chrome.tabs.onActivated.addListener(refreshTab);
    chrome.tabs.onUpdated.addListener(refreshTab);
    refreshTab();
    return () => { chrome.runtime.onMessage.removeListener(onMsg); chrome.tabs.onActivated.removeListener(refreshTab); chrome.tabs.onUpdated.removeListener(refreshTab); };
  }, [refreshTab]);
  return { state, tab };
}

/** Sign the app's requests in with a panel token for the connected DeskAuto; renewed before it expires or on a 401. */
function usePanelAuth(state: State | null) {
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState('');
  const connected = state?.status === 'connected' || state?.status === 'reconnecting';
  const address = connected ? state!.address : '';
  useEffect(() => {
    if (!address) { setName(null); setApiToken(null); return; }
    setApiBase(address);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let alive = true;
    const mint = async () => {
      try {
        const { key } = await chrome.storage.local.get('key');
        const r = await fetch(`${address}/api/ext/panel-token`, { method: 'POST', headers: { Authorization: `Bearer ${key}` } });
        if (!r.ok) throw new Error(r.status === 401 ? 'DeskAuto no longer knows this extension: connect again.' : `DeskAuto answered ${r.status}.`);
        const t = await r.json() as { token: string; expiresAt: string; user: { name: string } };
        if (!alive) return;
        setApiToken(t.token, () => void mint());
        setName(t.user?.name ?? '');
        setError('');
        timer = setTimeout(mint, Math.max(Date.parse(t.expiresAt) - Date.now() - 10 * 60_000, 30_000));
      } catch (e) { if (alive) setError((e as Error).message); }
    };
    void mint();
    return () => { alive = false; clearTimeout(timer); };
  }, [address]);
  return { name, error };
}

/** The panel's zoom: Ctrl/⌘ + and − (0 resets), or the menu. Remembered in this browser. */
const ZOOMS = [0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6];
function useZoom(): [number, (step: -1 | 0 | 1) => void] {
  const [z, setZ] = useState(1);
  useEffect(() => { void chrome.storage.local.get('zoom').then((r: { zoom?: number }) => setZ(r.zoom ?? 1)); }, []);
  useEffect(() => {
    const st = document.documentElement.style as unknown as { zoom: string; setProperty: (k: string, v: string) => void };
    st.zoom = String(z);
    st.setProperty('--zoom', String(z)); // the panel's height divides by it, so a zoomed panel still fits the window
  }, [z]);
  const step = useCallback((d: -1 | 0 | 1) => setZ((cur) => {
    const i = ZOOMS.indexOf(cur);
    const next = d === 0 ? 1 : ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, (i < 0 ? 2 : i) + d))];
    void chrome.storage.local.set({ zoom: next });
    return next;
  }), []);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const d = e.key === '=' || e.key === '+' ? 1 : e.key === '-' ? -1 : e.key === '0' ? 0 : null;
      if (d === null) return;
      e.preventDefault();
      step(d as -1 | 0 | 1);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [step]);
  return [z, step];
}

function Mark({ className }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- an extension page, not Next.js
  return <img src="icon.png" alt="" className={cn('size-6 rounded-md', className)} />;
}

function Header({ state, onNewChat, sessionId, onSettings }: { state: State | null; onNewChat?: () => void; sessionId?: string | null; onSettings?: () => void }) {
  const [menu, setMenu] = useState(false);
  const [zoom, setZoom] = useZoom();
  const signedIn = state && state.status !== 'signed-out';
  return (
    <header className="relative flex h-12 shrink-0 items-center gap-2 border-b px-3">
      <Mark />
      <span className="font-display text-[15px] font-bold">Desk<span className="text-primary">Auto</span></span>
      {signedIn && <span className="truncate text-xs text-muted-foreground">{new URL(state!.address).host}</span>}
      <span className="ml-auto flex items-center gap-0.5">
        {onNewChat && <Button size="icon-sm" variant="ghost" aria-label="New chat" title="New chat" onClick={onNewChat}><Plus /></Button>}
        {signedIn && <Button size="icon-sm" variant="ghost" aria-label="Open DeskAuto" title="Open in DeskAuto" asChild>
          <a href={sessionId ? apiUrl(`/s/${sessionId}`) : state!.address} target="_blank" rel="noreferrer"><ExternalLink /></a>
        </Button>}
        {signedIn && <Button size="icon-sm" variant="ghost" aria-label="More" onClick={() => setMenu((m) => !m)}><MoreHorizontal /></Button>}
      </span>
      {menu && (
        <div className="absolute top-11 right-2 z-20 grid w-56 gap-0.5 rounded-xl border bg-popover p-1 shadow-xl" onMouseLeave={() => setMenu(false)}>
          {state?.share && <button type="button" className="flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => { setMenu(false); void bg({ type: 'stop' }); }}><Unplug className="size-4" />Stop sharing this tab</button>}
          {onSettings && <button type="button" className="flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => { setMenu(false); onSettings(); }}><SlidersHorizontal className="size-4" />Settings</button>}
          <button type="button" className="flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => { setMenu(false); void bg({ type: 'disconnect' }); }}><LogOut className="size-4" />Disconnect</button>
          <div className="flex items-center gap-1 px-3 py-1 text-sm">
            <span className="flex-1">Zoom</span>
            <Button size="icon-xs" variant="outline" aria-label="Zoom out" onClick={() => setZoom(-1)}><Minus /></Button>
            <button type="button" className="w-11 text-center text-xs tabular-nums text-muted-foreground hover:text-foreground" title="Reset (Ctrl/⌘ 0)" onClick={() => setZoom(0)}>{Math.round(zoom * 100)}%</button>
            <Button size="icon-xs" variant="outline" aria-label="Zoom in" onClick={() => setZoom(1)}><Plus /></Button>
          </div>
          <p className="px-3 py-1.5 text-[11px] text-muted-foreground">DeskAuto for Chrome {chrome.runtime.getManifest().version}</p>
        </div>
      )}
    </header>
  );
}

function Connect({ state }: { state: State | null }) {
  const [address, setAddress] = useState(state?.address ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(state?.error ?? '');
  async function go() {
    setError('');
    let origin: string;
    try {
      const u = new URL(address.trim());
      if (!/^https?:$/.test(u.protocol)) throw new Error();
      origin = u.origin;
    } catch { return setError('Enter the address you open DeskAuto at, e.g. https://desk.example.com'); }
    // asked in the click itself (Chrome needs the gesture): lets the panel reach your DeskAuto, and nothing else
    if (!(await chrome.permissions.request({ origins: [`${origin}/*`] }))) return setError('Chrome needs permission to reach your DeskAuto.');
    setBusy(true);
    try { await bg({ type: 'connect', address: origin }); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="grid flex-1 place-items-center p-6">
      <form className="grid w-full max-w-sm gap-4" onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <Mark className="size-12 rounded-xl" />
        <div className="grid gap-1">
          <h1 className="text-2xl font-bold">Connect your DeskAuto</h1>
          <p className="text-sm text-muted-foreground">Let your agent work in a tab you share, with your logins, while you watch.</p>
        </div>
        <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="https://desk.example.com" aria-label="Your DeskAuto address" type="url" autoFocus
          className="h-11 rounded-xl border bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50" />
        <Button size="lg" disabled={busy || !address.trim()} className="font-display font-bold">{busy && <Spinner />}Connect</Button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <p className="text-xs text-muted-foreground">Your DeskAuto must be reachable from this browser. You sign in there and approve the extension.</p>
      </form>
    </div>
  );
}

function Request({ state }: { state: State }) {
  if (!state.request) return null;
  return (
    <div className="m-3 grid gap-3 rounded-2xl border border-primary/40 bg-primary/10 p-4">
      <p className="flex items-start gap-2 text-sm"><Hand className="mt-0.5 size-4 shrink-0 text-primary" />DeskAuto wants to use this tab: <b className="font-semibold">{state.request.title}</b></p>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => void bg({ type: 'answer-request', allow: true })}>Allow</Button>
        <Button size="sm" variant="outline" onClick={() => void bg({ type: 'answer-request', allow: false })}>Deny</Button>
      </div>
    </div>
  );
}

function ShareThisTab({ state, tab }: { state: State; tab?: Tab }) {
  const [error, setError] = useState('');
  const can = !!tab && shareable(tab.url, state.address);
  const other = state.share && state.share.tabId !== tab?.id;
  return (
    <div className="grid flex-1 content-center gap-4 p-6 text-center">
      <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-primary/15 text-primary"><Globe className="size-6" /></div>
      <div className="grid gap-1">
        <h2 className="text-lg font-bold">{other ? 'DeskAuto is using another tab' : 'Work in this tab'}</h2>
        <p className="text-sm text-muted-foreground">{other ? `Sharing “${state.share!.title || state.share!.url}”.` : 'DeskAuto starts from the page you are on, signed in as you. It reaches nothing else.'}</p>
      </div>
      <Button className="mx-auto" disabled={!can || state.status !== 'connected'} onClick={() => tab && bg({ type: 'share', tabId: tab.id }).catch((e) => setError(e.message))}>
        {other ? 'Use this tab instead' : 'Let DeskAuto use this tab'}
      </Button>
      {!can && <p className="text-xs text-muted-foreground">This tab cannot be shared: a Chrome page, or DeskAuto itself.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

const SUGGESTIONS = ['Summarize this page', 'What can I do here?', 'Find the most relevant results on this site'];

function Chat({ state, share, onNewChat, onSettings }: { state: State; share: string; onNewChat: (fn: () => void) => void; onSettings: () => void }) {
  const [settings] = useSettings();
  const latest = useRef(settings);
  latest.current = settings;
  const c = usePanelChat(share, () => sessionFields(latest.current));
  const rec = useRecipeRecorder(bg);
  // the agent's clipboard: its latest state in this chat's events
  const clip = (() => { const e = [...c.events].reverse().find((x) => x.type === 'clipboard'); return e?.type === 'clipboard' && (e.rows.length || e.text) ? e : null; })();
  const picker = useRef<HTMLInputElement>(null);
  /** Files for the agent to upload into a site (browser_upload): read here, kept by the extension in this browser. */
  async function attach(list: FileList | null) {
    if (!list?.length) return;
    const read = (f: File) => new Promise<{ name: string; type: string; data: string }>((ok, no) => {
      const r = new FileReader();
      r.onload = () => ok({ name: f.name, type: f.type, data: String(r.result).split(',')[1] ?? '' });
      r.onerror = () => no(r.error);
      r.readAsDataURL(f);
    });
    try { await bg({ type: 'attach-files', files: await Promise.all([...list].map(read)) }); } catch (e) { toast.error((e as Error).message); }
    if (picker.current) picker.current.value = '';
  }
  useEffect(() => { onNewChat(() => void c.newChat()); }, [c, onNewChat]);
  const box = useRef<HTMLTextAreaElement>(null);
  const shared = state.share!;
  return (
    <>
      <div className="flex items-center gap-2 border-b px-3 py-2 text-xs">
        <span className={cn('size-2 shrink-0 rounded-full', c.running ? 'animate-pulse bg-primary' : 'bg-emerald-500')} />
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{c.running ? 'Working in ' : 'Sharing '}<span className="text-foreground">{shared.title || shared.url}</span></span>
        {c.running && <Button size="xs" variant="outline" onClick={() => void c.stop()}><Square className="size-3" />Stop</Button>}
        {!c.running && !state.recording && !rec.recorded && <Button size="xs" variant="outline" title="Do a task yourself while DeskAuto watches; it becomes a recipe for this site" onClick={() => void rec.start()}><Circle className="size-2.5 fill-destructive text-destructive" />Record</Button>}
      </div>
      {state.recording ? <RecordingView recording={state.recording} notes={rec.notes} onNotes={rec.setNotes} onStop={() => void rec.stop()} />
        : rec.recorded ? <DraftView recorded={rec.recorded} notes={rec.notes} modelConfigId={settings.modelConfigId} onDone={rec.done} />
        : <>
      {!c.sessionId && <SettingsSummary settings={settings} onOpen={onSettings} />}
      {c.sessionId ? (
        <StepFeed sessionId={c.sessionId} events={c.events} running={c.live === 'running'} pendingBelow compact className="min-h-0 flex-1 px-3 pt-3" />
      ) : (
        <div className="grid flex-1 content-center gap-3 p-6">
          <p className="text-center text-sm text-muted-foreground">Ask DeskAuto to do something in this tab.</p>
          <div className="grid gap-2">
            {SUGGESTIONS.map((t) => <button key={t} type="button" onClick={() => { c.setText(t); box.current?.focus(); }}
              className="rounded-xl border px-3 py-2 text-left text-sm hover:bg-muted">{t}</button>)}
          </div>
        </div>
      )}
      <div className="relative grid gap-2 p-3 pt-2">
        {c.waiting && <PendingCard item={c.waiting} title="Needs you" compact />}
        {clip && <ClipboardChip clip={clip} />}
        {!!state.files?.length && (
          <div className="flex flex-wrap gap-1.5">
            {state.files.map((f) => (
              <span key={f.name} className="flex max-w-full items-center gap-1 rounded-full border bg-card px-2 py-0.5 text-xs" title="DeskAuto can upload this into a site for you">
                <FileText className="size-3 shrink-0" /><span className="truncate">{f.name}</span><span className="text-muted-foreground">{Math.max(1, Math.round(f.size / 1024))} KB</span>
                <button type="button" aria-label={`Remove ${f.name}`} className="text-muted-foreground hover:text-foreground" onClick={() => void bg({ type: 'remove-file', name: f.name })}><X className="size-3" /></button>
              </span>
            ))}
          </div>
        )}
        {!c.answering && <SlashSuggest text={c.text} onPick={c.setText} kind="chrome" className="absolute inset-x-3 bottom-full mb-1" />}
        <form className="grid gap-1 rounded-2xl border bg-card p-2 shadow-sm focus-within:ring-3 focus-within:ring-ring/40" onSubmit={(e) => { e.preventDefault(); void c.send(); }}>
          <Textarea ref={box} rows={2} value={c.text} onChange={(e) => c.setText(e.target.value)} disabled={c.running && !c.answering}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void c.send(); } }}
            placeholder={c.answering ? 'Type your answer…' : c.running ? 'DeskAuto is working…' : 'Reply to DeskAuto… (/ for skills)'}
            className="min-h-0 resize-none border-0 bg-transparent px-1.5 shadow-none focus-visible:ring-0 dark:bg-transparent" />
          <div className="flex items-center gap-2">
            <input ref={picker} type="file" multiple hidden onChange={(e) => void attach(e.target.files)} />
            <Button type="button" size="icon-sm" variant="ghost" aria-label="Attach a file" title="Attach a file DeskAuto can upload for you (your CV, a photo). It stays in this browser." onClick={() => picker.current?.click()}><Paperclip /></Button>
            {c.session && <SkillChips sessionId={c.session.id} skills={c.session.skills.filter((n) => n !== c.session!.defaultSkill)} onChange={(skills) => c.setSession({ ...c.session!, skills })} />}
            {c.running && !c.answering
              ? <Button type="button" size="icon-sm" className="ml-auto rounded-full" aria-label="Stop" onClick={() => void c.stop()}><Square className="size-3.5" /></Button>
              : <Button type="submit" size="icon-sm" className="ml-auto rounded-full" aria-label="Send" disabled={c.busy || !c.text.trim()}>{c.busy ? <Spinner /> : <ArrowUp />}</Button>}
          </div>
        </form>
      </div>
      </>}
    </>
  );
}

/** The agent's clipboard in this chat: what it collected, to look at or copy yourself. */
function ClipboardChip({ clip }: { clip: { columns: string[]; rows: string[][]; text: string } }) {
  const [open, setOpen] = useState(false);
  const tsv = clip.rows.length || clip.columns.length
    ? [clip.columns, ...clip.rows].filter((r) => r.length).map((r) => r.map((v) => (/[\t\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join('\t')).join('\n')
    : clip.text;
  const label = clip.rows.length ? `${clip.rows.length} ${clip.rows.length === 1 ? 'row' : 'rows'}` : `${clip.text.length} characters`;
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center gap-2 text-xs">
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 hover:bg-muted">
          <ClipboardList className="size-3.5 text-primary" />Clipboard · {label}
        </button>
        {open && <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => void navigator.clipboard.writeText(tsv).then(() => toast.success('Copied: paste it into a sheet or a message.'), () => toast.error('Chrome did not allow copying.'))}>Copy</button>}
      </div>
      {open && (
        <div className="max-h-48 overflow-auto rounded-lg border text-xs">
          {clip.rows.length || clip.columns.length ? (
            <table className="w-full border-collapse">
              {!!clip.columns.length && <thead className="sticky top-0 bg-card"><tr>{clip.columns.map((h, i) => <th key={i} className="border-b px-2 py-1 text-left font-medium whitespace-nowrap">{h}</th>)}</tr></thead>}
              <tbody>{clip.rows.map((r, i) => <tr key={i} className="odd:bg-muted/40">{r.map((v, j) => <td key={j} className="max-w-48 truncate px-2 py-1" title={v}>{v}</td>)}</tr>)}</tbody>
            </table>
          ) : <p className="p-2 whitespace-pre-wrap">{clip.text}</p>}
        </div>
      )}
    </div>
  );
}

function App() {
  const { state, tab } = useExtension();
  const { name, error } = usePanelAuth(state);
  const newChatRef = useRef<(() => void) | null>(null);
  const registerNewChat = useCallback((fn: () => void) => { newChatRef.current = fn; }, []);
  const signedIn = state && state.status !== 'signed-out';
  const share = state?.share?.shareId;
  const newChat = share ? () => newChatRef.current?.() : undefined;
  const [view, setView] = useState<'chat' | 'settings'>('chat');
  return (
    <div className="flex h-[calc(100dvh/var(--zoom,1))] flex-col bg-background">
      <Header state={state} onNewChat={newChat} sessionId={share ? sessionStorage.getItem(`deskauto-panel-${share}`) : null} onSettings={signedIn ? () => setView('settings') : undefined} />
      {!state ? <div className="grid flex-1 place-items-center"><Spinner /></div>
        : !signedIn ? <Connect state={state} />
        : (
          <>
            {state.status === 'reconnecting' && <p className="border-b bg-muted px-3 py-1.5 text-xs text-muted-foreground">Reconnecting to {new URL(state.address).host}…</p>}
            {(error || state.error) && <p role="alert" className="border-b px-3 py-1.5 text-xs text-destructive">{error || state.error}</p>}
            <Request state={state} />
            {view === 'settings' && name !== null ? <Settings onClose={() => setView('chat')} />
              : share && name !== null ? <Chat key={share} state={state} share={share} onNewChat={registerNewChat} onSettings={() => setView('settings')} />
              : share ? <div className="grid flex-1 place-items-center"><Spinner /></div>
              : <ShareThisTab state={state} tab={tab} />}
            {name && <p className="border-t px-3 py-1.5 text-[11px] text-muted-foreground">Signed in as {name}</p>}
          </>
        )}
      <Toaster position="top-center" />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
