'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { SkillPicker, SlashSuggest, useSkillList } from '@/components/desk/skill-picker';
import { parseAttached } from '@/lib/skills/rules';
import { api, type SessionView } from '@/lib/client';
import { AUTONOMY, type Autonomy } from '@/lib/autonomy';
import { cn } from '@/lib/utils';

const HERE = 'here';
const PROVIDER_LABEL: Record<string, string> = { cloudflare: 'Cloudflare', browserbase: 'Browserbase', browseruse: 'Browser Use (cloud)', cloudbrowser: 'Cloudbrowser', playwright: 'Playwright (local)', 'browseruse-local': 'Browser Use (local)' };
import { renderTemplate, templateVars } from '@/lib/templates';

export { AUTONOMY, type Autonomy } from '@/lib/autonomy';

type Option = { id: string; name: string };
type Lists = { profiles: { name: string; notes: string }[]; presets: (Option & { isDefault?: boolean })[]; models: (Option & { vision: boolean; enabled: boolean })[]; integrations: (Option & { enabled: boolean; kind: string; config?: { provider?: string } })[]; templates: (Option & { body: string })[] };
const AUTO = '__auto';

/** Start a task: a fresh desktop with the chosen profile, preset and model, then the task itself. */
export function NewTaskDialog({ open, onOpenChange, defaults }: { open: boolean; onOpenChange: (o: boolean) => void; defaults?: { task?: string; profile?: string } }) {
  const router = useRouter();
  const [lists, setLists] = useState<Lists | null>(null);
  const [busy, setBusy] = useState(false);
  const [task, setTask] = useState('');
  const [profile, setProfile] = useState('');
  const [preset, setPreset] = useState(AUTO);
  const [model, setModel] = useState(AUTO);
  const [integrations, setIntegrations] = useState<string[] | null>(null);
  const [autonomy, setAutonomy] = useState<Autonomy>('blocked');
  // Where it runs: a full desktop, or only a Cloudflare headless browser (when CF_* is set up on the server).
  const [kind, setKind] = useState<'desktop' | 'browser'>('desktop');
  const [skills, setSkills] = useState<string[]>([]);
  const allSkills = useSkillList();
  const [browserId, setBrowserId] = useState('');
  // Tabs shared from your own Chrome (the DeskAuto extension): browserId ext:<shareId>.
  const [tabs, setTabs] = useState<{ id: string; title: string; url: string }[]>([]);
  const [asking, setAsking] = useState(false);
  const [desktopId, setDesktopId] = useState(HERE); // this server's Docker, or an E2B desktop integration
  // A template's {{blanks}}: one field each; the task is only sent once all are filled in.
  const [vars, setVars] = useState<Record<string, string>>({});
  const blanks = templateVars(task);
  const missing = blanks.filter((v) => !vars[v]?.trim());
  const finalTask = () => (blanks.length ? renderTemplate(task, vars) : task).trim();

  useEffect(() => {
    if (!open) return;
    setTask(defaults?.task ?? ''); setProfile(defaults?.profile ?? ''); setVars({}); setKind('desktop'); setSkills([]);
    void Promise.all([
      api<Lists['profiles']>('/api/profiles').catch(() => []),
      api<{ presets: Lists['presets']; templates: Lists['templates'] }>('/api/prompts').catch(() => ({ presets: [], templates: [] })),
      api<Lists['models']>('/api/configs').catch(() => []),
      api<Lists['integrations']>('/api/integrations').catch(() => []),
      api<typeof tabs>('/api/ext/tabs').catch(() => []),
    ]).then(([profiles, prompts, models, ints, shared]) => {
      setTabs(shared);
      setLists({ profiles, presets: prompts.presets, templates: prompts.templates, models, integrations: ints });
      setPreset(prompts.presets.find((p) => p.isDefault)?.id ?? AUTO);
      setIntegrations(ints.filter((i) => i.enabled && i.kind !== 'browser').map((i) => i.id));
      setBrowserId(ints.find((i) => i.enabled && i.kind === 'browser')?.id ?? shared[0]?.id ?? '');
      setDesktopId(HERE);
    });
  }, [open, defaults?.task, defaults?.profile]);

  /** "Use my Chrome": your browser asks you to allow its current tab (up to 60 s); then it is picked here. */
  async function askChrome() {
    setAsking(true);
    try {
      const { id } = await api<{ id: string }>('/api/ext/request-share', { method: 'POST' });
      setTabs(await api<typeof tabs>('/api/ext/tabs').catch(() => []));
      setBrowserId(id);
    } catch (e) {
      toast.error((e as Error).message);
    } finally { setAsking(false); }
  }

  async function start() {
    if (!task.trim() || missing.length) return;
    // Leading /names attach skills: sent with the new session, so they are checked before it starts.
    const parsed = parseAttached(finalTask(), (n) => allSkills.some((x) => x.name === n));
    const text = parsed.text || 'Continue with the attached skills.';
    setBusy(true);
    try {
      const s = await api<SessionView>('/api/sessions', { method: 'POST', json: {
        title: (lists?.templates.find((t) => t.body === task)?.name ?? text.split(/\s+/).slice(0, 7).join(' ')).replace(/^#+\s*/, ''),
        profile: kind === 'desktop' && !onE2B ? profile.trim() || undefined : undefined,
        kind,
        browserId: kind === 'browser' ? browserId || undefined : undefined,
        desktopId: kind === 'desktop' && desktopId !== HERE ? desktopId : undefined,
        presetId: preset === AUTO ? undefined : preset,
        modelConfigId: model === AUTO ? undefined : model,
        integrationIds: integrations ?? undefined,
        autonomy,
        skills: [...new Set([...skills, ...parsed.names])],
      } });
      await api(`/api/sessions/${s.id}/messages`, { method: 'POST', json: { text } });
      onOpenChange(false);
      router.push(`/s/${s.id}`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally { setBusy(false); }
  }

  // Cloudflare browsers are integrations too; they are where a browser-only task runs, not tools to pick below.
  const browsers = (lists?.integrations ?? []).filter((i) => i.enabled && i.kind === 'browser');
  const browserReady = browsers.length > 0 || tabs.length > 0;
  const inChrome = browserId.startsWith('ext:');
  const desktops = (lists?.integrations ?? []).filter((i) => i.enabled && i.kind === 'desktop');
  const onE2B = kind === 'desktop' && desktopId !== HERE;
  const skillKind = kind === 'browser' ? (browserId.startsWith('ext:') ? 'chrome' : 'browser') : onE2B ? 'e2b' : 'desktop';
  const tools = (lists?.integrations ?? []).filter((i) => i.enabled && i.kind !== 'browser' && i.kind !== 'desktop');
  const visionModels = (lists?.models ?? []).filter((m) => m.vision && m.enabled);
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">New task</DialogTitle>
          <DialogDescription>{kind === 'browser' ? 'The agent works in the browser you select.' : 'The agent gets its own desktop and works until the task is done.'}</DialogDescription>
        </DialogHeader>
        <form id="new-task" className="grid gap-5" onSubmit={(e) => { e.preventDefault(); void start(); }}>
          <Field>
            <FieldLabel htmlFor="task">What should the agent do?</FieldLabel>
            <Textarea id="task" rows={5} value={task} onChange={(e) => setTask(e.target.value)} autoFocus
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void start(); } }}
              placeholder="Find 50 CFOs at Series B fintechs in Europe and add them to ~/leads.csv. Keep going until there are 50. (/ for skills)" className="text-[15px]" />
            <SlashSuggest text={task} onPick={setTask} kind={skillKind} />
            {!!lists?.templates.length && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                Templates:
                {lists.templates.map((t) => (
                  <Button key={t.id} type="button" size="xs" variant="secondary" onClick={() => { setTask(t.body); setVars({}); }}>{t.name}</Button>
                ))}
              </div>
            )}
          </Field>
          {blanks.length > 0 && (
            <FieldSet className="rounded-xl border bg-muted/40 p-4">
              <FieldLegend variant="label">Fill in the template</FieldLegend>
              <div className="grid gap-3 sm:grid-cols-2">
                {blanks.map((v) => (
                  <Field key={v}>
                    <FieldLabel htmlFor={`var-${v}`} className="font-mono text-xs">{v.replace(/_/g, ' ')}</FieldLabel>
                    <Input id={`var-${v}`} value={vars[v] ?? ''} onChange={(e) => setVars((x) => ({ ...x, [v]: e.target.value }))} aria-invalid={!vars[v]?.trim() || undefined} />
                  </Field>
                ))}
              </div>
              {missing.length > 0 && <FieldDescription>Fill in {missing.length === 1 ? 'the last blank' : `${missing.length} blanks`} to start.</FieldDescription>}
            </FieldSet>
          )}
          <Field>
            <FieldLabel>Skills</FieldLabel>
            <SkillPicker value={skills} onChange={setSkills} kind={skillKind} />
            <FieldDescription>Know-how the agent follows from the first step, for the whole session. It also finds fitting skills on its own.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel>Runs on</FieldLabel>
            <RadioGroup value={kind} onValueChange={(v) => setKind(v as 'desktop' | 'browser')} className="grid gap-2 sm:grid-cols-2">
              <FieldLabel htmlFor="kind-desktop" className="rounded-xl border bg-card p-3">
                <RadioGroupItem id="kind-desktop" value="desktop" />
                <span className="grid gap-0.5"><span className="font-semibold">Desktop</span><span className="text-xs font-normal text-muted-foreground">Full Ubuntu desktop: apps, files, shell and Chrome. Stays open for follow-ups.</span></span>
              </FieldLabel>
              <FieldLabel htmlFor="kind-browser" className={cn('rounded-xl border bg-card p-3', !browserReady && 'opacity-60')}>
                <RadioGroupItem id="kind-browser" value="browser" />
                <span className="grid gap-0.5"><span className="font-semibold">Browser only</span><span className="text-xs font-normal text-muted-foreground">{browserReady ? 'Use a shared tab in your own Chrome, or a browser from Cloudflare, Browserbase, Browser Use, Cloudbrowser, or self-hosted Playwright. A provider browser closes when the task is done.' : 'Your own Chrome with the DeskAuto extension, or add a browser on the Integrations page.'}</span></span>
              </FieldLabel>
            </RadioGroup>
          </Field>
          {kind === 'desktop' && desktops.length > 0 && (
            <Field>
              <FieldLabel>Desktop</FieldLabel>
              <Select value={desktopId} onValueChange={setDesktopId}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={HERE}>This server (Docker · Ubuntu GNOME)</SelectItem>
                  {desktops.map((d) => <SelectItem key={d.id} value={d.id}>{d.name} (E2B · Ubuntu XFCE)</SelectItem>)}
                </SelectContent>
              </Select>
              <FieldDescription>{onE2B ? 'Runs on E2B: screen and shell, no browser tools and no profiles.' : 'A full desktop container on this server.'}</FieldDescription>
            </Field>
          )}
          {kind === 'browser' && (
            <Field>
              <FieldLabel>Browser</FieldLabel>
              <div className="flex gap-2">
                <Select value={browserId} onValueChange={setBrowserId}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="Pick a browser" /></SelectTrigger>
                  <SelectContent>
                    {browsers.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}{b.config?.provider ? ` · ${PROVIDER_LABEL[b.config.provider] ?? b.config.provider}` : ''}</SelectItem>)}
                    {tabs.map((t) => <SelectItem key={t.id} value={t.id}>Your Chrome: {t.title || t.url}</SelectItem>)}
                    {!tabs.length && <SelectItem value="ext:none" disabled>Your Chrome</SelectItem>}
                  </SelectContent>
                </Select>
                <Button type="button" variant="outline" onClick={askChrome} disabled={asking}>{asking && <Spinner />}{asking ? 'Waiting for Chrome…' : 'Use my Chrome'}</Button>
              </div>
              <FieldDescription>{inChrome ? 'Runs in your own Chrome tab, with your logins. You can stop it from the extension at any time.'
                : !tabs.length ? 'Click the DeskAuto extension icon on a tab to share it' : 'Which provider and account this task runs on.'}</FieldDescription>
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {kind === 'desktop' && !onE2B && <Field>
              <FieldLabel htmlFor="profile">Profile</FieldLabel>
              <Input id="profile" list="profile-names" value={profile} onChange={(e) => setProfile(e.target.value)} placeholder="Throwaway desktop" className="font-mono" pattern="[\w\-]{1,40}" />
              <datalist id="profile-names">{lists?.profiles.map((p) => <option key={p.name} value={p.name}>{p.notes}</option>)}</datalist>
              <FieldDescription>Keeps logins, files and long-term memory. A new name creates one.</FieldDescription>
            </Field>}
            <Field>
              <FieldLabel>Preset</FieldLabel>
              <Select value={preset} onValueChange={setPreset}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={AUTO}>None</SelectItem>
                  {lists?.presets.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <FieldDescription>Instructions, tools and models together.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel>Model</FieldLabel>
              <Select value={model} onValueChange={setModel}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={AUTO}>From the preset, else the best available</SelectItem>
                  {visionModels.map((m) => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <FieldDescription>Only models that can see the screen.</FieldDescription>
            </Field>
            {!!tools.length && (
              <FieldSet>
                <FieldLegend variant="label">Integrations</FieldLegend>
                {tools.map((i) => (
                  <label key={i.id} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={integrations?.includes(i.id)} onCheckedChange={(c) => setIntegrations((x) => (c ? [...(x ?? []), i.id] : (x ?? []).filter((y) => y !== i.id)))} />
                    {i.name}
                  </label>
                ))}
              </FieldSet>
            )}
          </div>
          <FieldSet>
            <FieldLegend variant="label">When should it involve you?</FieldLegend>
            <RadioGroup value={autonomy} onValueChange={(v) => setAutonomy(v as Autonomy)} className="gap-2">
              {AUTONOMY.map((a) => (
                <label key={a.value} className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 has-data-[state=checked]:border-primary/50 has-data-[state=checked]:bg-primary/10">
                  <RadioGroupItem value={a.value} className="mt-0.5" />
                  <span className="grid gap-0.5"><span className="font-medium">{a.label}</span><span className="text-xs text-muted-foreground">{a.hint}</span></span>
                </label>
              ))}
            </RadioGroup>
          </FieldSet>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
          <Button type="submit" form="new-task" size="lg" disabled={busy || !task.trim() || missing.length > 0 || (kind === 'browser' && !browserId)}>
            {busy && <Spinner />}{busy ? 'Starting the desktop…' : 'Start on a new desktop'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
