/** View models shared by the windows (spec 4): pure, so the wording and the flows are tested without a screen. */

export function planLine(p: { title: string; steps: number; seconds: number; cached: number }): string {
  const parts = [p.title, 'plan', `${p.steps} step${p.steps === 1 ? '' : 's'}`, `about ${Math.max(1, Math.round(p.seconds))} s`];
  if (p.cached > 0) parts.push(`${p.cached} step${p.cached === 1 ? '' : 's'} from cache`);
  return parts.join(' · ');
}

export type Tone = 'violet' | 'green' | 'orange' | null;
export function stepTag(s: { summary: string; cached?: boolean; approved?: boolean }): { label: 'from cache' | 'verified' | 'approved' | null; tone: Tone } {
  if (s.approved) return { label: 'approved', tone: 'orange' };
  if (s.cached) return { label: 'from cache', tone: 'violet' };
  if (/\bverified\b/.test(s.summary)) return { label: 'verified', tone: 'green' };
  return { label: null, tone: null };
}

export type HistoryFilter = 'all' | 'done' | 'mcp' | 'guide' | 'stopped';
export function historyFilter<R extends { source: string; mode: string; outcome: string | null }>(rows: R[], f: HistoryFilter): R[] {
  return rows.filter((r) => f === 'all' || (f === 'done' && r.outcome === 'done') || (f === 'mcp' && r.source === 'mcp') || (f === 'guide' && r.mode === 'show') || (f === 'stopped' && r.outcome === 'stopped'));
}

export type MenuItem = { id: string; text: string; checked?: boolean; enabled?: boolean; accel?: string; separator?: boolean };
export function menuModel(s: {
  task: { title: string; step: number; of: number; seconds: number } | null;
  mode: 'do' | 'show' | 'confirm';
  tunnel: { on: boolean; clients: number; name: string } | null;
  server: { linked: boolean; url?: string };
  /** a newer release, when there is one */
  update?: string | null;
}): MenuItem[] {
  const out: MenuItem[] = [];
  if (s.task) {
    out.push({ id: 'task', text: `Working · step ${s.task.step} of ${s.task.of}`, enabled: false });
    out.push({ id: 'task_title', text: s.task.title, enabled: false });
    out.push({ id: 'pause', text: 'Pause' }, { id: 'stop', text: 'Stop' }, { id: 'sep0', text: '', separator: true });
  }
  out.push({ id: 'ask', text: 'Ask DeskAuto…', accel: 'Alt+Space' }, { id: 'chat', text: 'Open chat', accel: 'Alt+D' }, { id: 'history', text: 'History', accel: 'Shift+Cmd+H' });
  out.push({ id: 'sep1', text: '', separator: true });
  out.push({ id: 'mode_do', text: 'Do it', checked: s.mode === 'do' }, { id: 'mode_show', text: 'Show me', checked: s.mode === 'show' }, { id: 'mode_confirm', text: 'Ask before each step', checked: s.mode === 'confirm' });
  out.push({ id: 'sep2', text: '', separator: true });
  out.push({ id: 'apps', text: s.tunnel?.on ? `AI apps · ${s.tunnel.name} tunnel · ${s.tunnel.clients} connected` : 'AI apps · off', enabled: false });
  out.push({ id: 'server', text: s.server.linked ? 'DeskAuto server · linked' : 'DeskAuto server · not linked', enabled: false });
  out.push({ id: 'sep3', text: '', separator: true });
  if (s.update) out.push({ id: 'update', text: `Update to ${s.update}…` });
  out.push({ id: 'pause_hour', text: 'Pause DeskAuto for 1 hour' }, { id: 'settings', text: 'Settings…', accel: 'Cmd+,' }, { id: 'quit', text: 'Quit DeskAuto', accel: 'Cmd+Q' });
  return out;
}

export type WelcomeState = { step: 1 | 2 | 3 | 4; door: 'key' | 'local' | 'import'; modelOk: boolean; perms: { accessibility: boolean; screen: boolean }; canContinue: boolean };
export type WelcomeAction = { type: 'next' } | { type: 'back' } | { type: 'door'; door: WelcomeState['door'] } | { type: 'checked'; ok: boolean } | { type: 'later' } | { type: 'permission'; which: 'accessibility' | 'screen'; granted: boolean };

function can(s: Omit<WelcomeState, 'canContinue'>): boolean {
  if (s.step === 2) return s.modelOk;
  if (s.step === 3) return s.perms.accessibility && s.perms.screen;
  return true;
}
export const initialWelcome: WelcomeState = { step: 1, door: 'key', modelOk: false, perms: { accessibility: false, screen: false }, canContinue: true };
export function welcomeNext(s: WelcomeState, a: WelcomeAction): WelcomeState {
  let n: Omit<WelcomeState, 'canContinue'> = s;
  switch (a.type) {
    case 'next': if (s.canContinue && s.step < 4) n = { ...s, step: (s.step + 1) as WelcomeState['step'] }; break;
    case 'back': if (s.step > 1) n = { ...s, step: (s.step - 1) as WelcomeState['step'] }; break;
    case 'door': n = { ...s, door: a.door, modelOk: false }; break;
    case 'checked': n = { ...s, modelOk: a.ok }; break;
    case 'later': n = { ...s, modelOk: true }; break; // choose the AI later in Settings › AI
    case 'permission': n = { ...s, perms: { ...s.perms, [a.which]: a.granted } }; break;
  }
  return { ...n, canContinue: can(n) };
}

export const SETTINGS_TABS = [
  { id: 'general', name: 'General', glyph: '⚙', grad: 'linear-gradient(140deg,#9ca3af,#4b5563)' },
  { id: 'ai', name: 'AI', glyph: '✦', grad: 'linear-gradient(140deg,#ffa06a,#ff6a3d)' },
  { id: 'apps', name: 'AI apps', glyph: '⇄', grad: 'linear-gradient(140deg,#34d399,#059669)' },
  { id: 'approvals', name: 'Approvals', glyph: '✓', grad: 'linear-gradient(140deg,#fbbf24,#d97706)' },
  { id: 'voice', name: 'Voice', glyph: '◉', grad: 'linear-gradient(140deg,#f472b6,#db2777)' },
  { id: 'shortcuts', name: 'Shortcuts', glyph: '⌘', grad: 'linear-gradient(140deg,#60a5fa,#1d4ed8)' },
  { id: 'sounds', name: 'Sounds', glyph: '♪', grad: 'linear-gradient(140deg,#a78bfa,#6d28d9)' },
  { id: 'server', name: 'Server', glyph: '☁', grad: 'linear-gradient(140deg,#5eead4,#0ea5e9)' },
  { id: 'check', name: 'Check', glyph: '✚', grad: 'linear-gradient(140deg,#4ade80,#16a34a)' },
] as const;
