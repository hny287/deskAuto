/**
 * The side panel's settings: what a new chat in this browser starts with. Model, preset, autonomy, connections and
 * skills are the session's own fields (POST /api/sessions); turned-off browser tools are left out by the agent here
 * (src/agent.ts). Saved in this browser (chrome.storage.local "settings"); the lists come from the person's DeskAuto.
 */
import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useSkillList } from '@/components/desk/skill-picker';
import { api } from '@/lib/client';
import { AUTONOMY, type Autonomy } from '@/lib/autonomy';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the extension APIs (no @types/chrome here, as in panel.tsx)
declare const chrome: any;
type Change = { newValue?: unknown };

export type PanelSettings = {
  modelConfigId?: string; presetId?: string; autonomy?: Autonomy;
  /** null or missing: every enabled connection, as on the dashboard */
  integrationIds?: string[] | null;
  skills?: string[];
  browserToolsOff?: string[];
  /** Move the mouse along a hand-like path and type key by key (missing: on). */
  human?: boolean;
};
type Config = { id: string; name: string; provider: string; model: string };
type Preset = { id: string; name?: string; isDefault?: boolean };
type Integration = { id: string; kind: string; name: string; enabled: boolean };

/** Skills every Chrome chat has anyway (lib/skills: the session type's own). */
const ALWAYS = ['chrome-use', 'browser-use'];
/** Browser tools that can be turned off (reading, clicking, typing and scrolling always stay). */
const OPTIONAL_TOOLS: [name: string, label: string][] = [['browser_screenshot', 'Screenshots'], ['browser_open', 'Open other pages']];
const CONNECTION_KINDS = ['mcp', 'search', 'http'];

export function useSettings(): [PanelSettings, (s: PanelSettings) => void] {
  const [s, setS] = useState<PanelSettings>({});
  useEffect(() => {
    void chrome.storage.local.get('settings').then((r: { settings?: PanelSettings }) => setS(r.settings ?? {}));
    const on = (c: Record<string, Change>, area: string) => { if (area === 'local' && c.settings) setS((c.settings.newValue as PanelSettings) ?? {}); };
    chrome.storage.onChanged.addListener(on);
    return () => chrome.storage.onChanged.removeListener(on);
  }, []);
  return [s, (next) => { setS(next); void chrome.storage.local.set({ settings: next }); }];
}

/** The fields a new chat's session starts with. */
export function sessionFields(s: PanelSettings): Record<string, unknown> {
  return {
    ...(s.modelConfigId ? { modelConfigId: s.modelConfigId } : {}),
    ...(s.presetId ? { presetId: s.presetId } : {}),
    ...(s.autonomy ? { autonomy: s.autonomy } : {}),
    ...(Array.isArray(s.integrationIds) ? { integrationIds: s.integrationIds } : {}),
    skills: s.skills ?? [],
  };
}

function useLists() {
  const [lists, setLists] = useState<{ configs: Config[]; presets: Preset[]; connections: Integration[] } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    Promise.all([
      api<Config[]>('/api/configs'),
      api<{ presets: Preset[] }>('/api/prompts').then((r) => r.presets),
      api<Integration[]>('/api/integrations').then((all) => all.filter((i) => i.enabled && CONNECTION_KINDS.includes(i.kind))),
    ]).then(([configs, presets, connections]) => setLists({ configs, presets, connections }), (e) => setError((e as Error).message));
  }, []);
  return { lists, error };
}

/** One line under the header: what new chats start with. */
export function SettingsSummary({ settings, onOpen }: { settings: PanelSettings; onOpen: () => void }) {
  const { lists } = useLists();
  const model = lists?.configs.find((c) => c.id === settings.modelConfigId)?.name ?? 'Default model';
  const n = Array.isArray(settings.integrationIds) ? settings.integrationIds.length : lists?.connections.length ?? 0;
  const k = settings.skills?.length ?? 0;
  return (
    <button type="button" onClick={onOpen} className="w-full truncate border-b px-3 py-1.5 text-left text-[11px] text-muted-foreground hover:bg-muted">
      {model} · {n} connection{n === 1 ? '' : 's'} · {k ? `${k} skill${k === 1 ? '' : 's'}` : 'no extra skills'}
    </button>
  );
}

const field = 'w-full min-w-0 truncate rounded-lg border bg-card px-2.5 py-1.5 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/40';
const Section = ({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) => (
  <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
    <div><h2 className="text-sm font-semibold">{title}</h2>{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
    {children}
  </section>
);
const Check = ({ checked, onChange, label, note, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; note?: string; disabled?: boolean }) => (
  <label className="flex min-w-0 items-start gap-2 text-sm">
    <input type="checkbox" className="mt-0.5 accent-[var(--primary)]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    <span className="min-w-0 flex-1"><span className={disabled ? 'text-muted-foreground' : ''}>{label}</span>{note && <span className="block truncate text-xs text-muted-foreground">{note}</span>}</span>
  </label>
);

export function Settings({ onClose }: { onClose: () => void }) {
  const [s, save] = useSettings();
  const { lists, error } = useLists();
  const skills = useSkillList().filter((x) => !ALWAYS.includes(x.name) && (!x.builtin || x.kinds?.includes('chrome')));
  const set = (p: Partial<PanelSettings>) => save({ ...s, ...p });
  const connections = lists?.connections ?? [];
  const on = (id: string) => (Array.isArray(s.integrationIds) ? s.integrationIds.includes(id) : true);
  const toggleConnection = (id: string, v: boolean) => {
    const now = connections.filter((c) => (c.id === id ? v : on(c.id))).map((c) => c.id);
    set({ integrationIds: now.length === connections.length ? null : now }); // all of them: follow new ones too
  };
  const skillOn = (n: string) => (s.skills ?? []).includes(n);
  const off = new Set(s.browserToolsOff ?? []);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b px-2 py-1.5">
        <Button size="icon-sm" variant="ghost" aria-label="Back" onClick={onClose}><ArrowLeft /></Button>
        <h1 className="text-sm font-semibold">Settings</h1>
        <span className="ml-auto pr-1 text-[11px] text-muted-foreground">For new chats in this browser</span>
      </div>
      {error ? <p role="alert" className="p-4 text-sm text-destructive">{error}</p>
        : !lists ? <div className="grid flex-1 place-items-center"><Spinner /></div>
        : (
          <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-5 overflow-x-hidden overflow-y-auto p-4">
            <Section title="Model" hint="From your Models page. The model runs on your DeskAuto, never in the browser.">
              <select className={field} value={s.modelConfigId ?? ''} onChange={(e) => set({ modelConfigId: e.target.value || undefined })}>
                <option value="">Default model</option>
                {lists.configs.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.provider}: {c.model})</option>)}
              </select>
            </Section>
            <Section title="Preset" hint="Extra instructions, budgets and tool rules from your Prompting space.">
              <select className={field} value={s.presetId ?? ''} onChange={(e) => set({ presetId: e.target.value || undefined })}>
                <option value="">{lists.presets.some((p) => p.isDefault) ? 'The default preset' : 'None'}</option>
                {lists.presets.map((p) => <option key={p.id} value={p.id}>{p.name || 'Untitled preset'}</option>)}
              </select>
            </Section>
            <Section title="Ask first" hint="When DeskAuto stops to ask you before acting.">
              <select className={field} value={s.autonomy ?? ''} onChange={(e) => set({ autonomy: (e.target.value || undefined) as Autonomy | undefined })}>
                <option value="">As the preset says</option>
                {AUTONOMY.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
              </select>
            </Section>
            <Section title="Connections" hint="From your Integrations page. They run on your DeskAuto; actions that change something ask you first.">
              {connections.length ? connections.map((c) => <Check key={c.id} checked={on(c.id)} onChange={(v) => toggleConnection(c.id, v)} label={c.name} note={c.kind === 'mcp' ? 'MCP server' : c.kind === 'search' ? 'Web search' : 'HTTP API'} />)
                : <p className="text-xs text-muted-foreground">None yet: add MCP servers, web search or APIs on the Integrations page.</p>}
            </Section>
            <Section title="Skills, always on" hint="Every chat has chrome-use and browser-use. Add more here, or with /name in a message.">
              {skills.length ? skills.map((x) => <Check key={x.name} checked={skillOn(x.name)} label={x.name} note={x.description}
                onChange={(v) => set({ skills: v ? [...(s.skills ?? []), x.name] : (s.skills ?? []).filter((n) => n !== x.name) })} />)
                : <p className="text-xs text-muted-foreground">No other skills yet.</p>}
            </Section>
            <Section title="How it acts" hint="Like a person is calmer to watch and looks less like a bot to sites; off is fastest.">
              <Check checked={s.human !== false} label="Move and type like a person" note="A hand-like mouse path, key-by-key typing" onChange={(v) => set({ human: v })} />
            </Section>
            <Section title="Browser tools" hint="Reading, clicking, typing and scrolling are always on.">
              {OPTIONAL_TOOLS.map(([name, label]) => <Check key={name} checked={!off.has(name)} label={label}
                onChange={(v) => set({ browserToolsOff: v ? [...off].filter((n) => n !== name) : [...off, name] })} />)}
            </Section>
          </div>
        )}
    </div>
  );
}
