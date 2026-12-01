'use client';
import { useRef, useState } from 'react';

type Option = { id: string; name: string; enabled: boolean };

export type NewSessionInput = { title: string; profile?: string; integrationIds?: string[]; presetId?: string; modelConfigId?: string };

/** Native <dialog>. Preset and model pickers join in the providers and prompts tasks. */
export function NewSessionDialog({ onCreate, disabled }: { onCreate: (i: NewSessionInput) => Promise<void>; disabled: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [integrations, setIntegrations] = useState<Option[]>([]);
  const [profiles, setProfiles] = useState<string[]>([]);
  const [presets, setPresets] = useState<{ id: string; name: string; isDefault?: boolean }[]>([]);
  const [models, setModels] = useState<{ id: string; name: string; vision: boolean; enabled: boolean }[]>([]);

  async function open() {
    ref.current?.showModal();
    const [i, p, pr, m] = await Promise.all([
      fetch('/api/integrations').then((r) => r.json()).catch(() => []),
      fetch('/api/profiles').then((r) => r.json()).catch(() => []),
      fetch('/api/prompts').then((r) => r.json()).catch(() => ({ presets: [] })),
      fetch('/api/configs').then((r) => r.json()).catch(() => []),
    ]);
    setIntegrations(i); setProfiles(Array.isArray(p) ? p.map((x: { name: string }) => x.name) : []); setPresets(pr.presets ?? []); setModels(Array.isArray(m) ? m : []);
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError(null);
    try {
      await onCreate({
        title: String(f.get('title') ?? ''), profile: String(f.get('profile') ?? '').trim() || undefined,
        integrationIds: integrations.length ? f.getAll('integrations').map(String) : undefined,
        presetId: String(f.get('preset') ?? '') || undefined,
        modelConfigId: String(f.get('model') ?? '') || undefined,
      });
      ref.current?.close();
      e.currentTarget?.reset();
    } catch (err) {
      setError((err as Error).message);
    } finally { setBusy(false); }
  }

  return (
    <>
      <button type="button" disabled={disabled} onClick={open}
        className="w-full rounded-md bg-ink px-3 py-2 text-sm font-medium text-bg disabled:opacity-40">
        New session
      </button>
      <dialog ref={ref} className="m-auto w-[min(92vw,420px)] rounded-lg border border-line bg-surface p-0 text-ink">
        <form onSubmit={submit} className="grid gap-4 p-5">
          <h2 className="font-display text-lg font-semibold">New session</h2>
          <label className="grid gap-1 text-sm">
            <span className="text-muted">Title</span>
            <input id="new-title" name="title" placeholder="Lead research" className="rounded-md border border-line bg-bg px-3 py-2" />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="text-muted">Profile</span>
            <input id="new-profile" name="profile" list="profile-list" pattern="[\w\-]{1,40}" placeholder="sales (leave empty for a throwaway desktop)"
              className="rounded-md border border-line bg-bg px-3 py-2 font-mono" />
            <datalist id="profile-list">{profiles.map((p) => <option key={p} value={p} />)}</datalist>
            <span className="text-xs text-muted">Logins, files and memory stay with the profile across sessions.</span>
          </label>
          {presets.length > 0 && (
            <label className="grid gap-1 text-sm"><span className="text-muted">Preset</span>
              <select id="new-preset" name="preset" defaultValue={presets.find((x) => x.isDefault)?.id ?? ''} className="rounded-md border border-line bg-bg px-3 py-2">
                <option value="">None</option>{presets.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select></label>
          )}
          {models.length > 0 && (
            <label className="grid gap-1 text-sm"><span className="text-muted">Model</span>
              <select id="new-model" name="model" className="rounded-md border border-line bg-bg px-3 py-2">
                <option value="">Automatic (preset, then highest priority)</option>
                {models.filter((x) => x.vision && x.enabled).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select></label>
          )}
          {integrations.length > 0 && (
            <fieldset className="grid gap-1 text-sm">
              <legend className="text-muted">Integrations this session may use</legend>
              {integrations.filter((i) => i.enabled).map((i) => (
                <label key={i.id} className="flex items-center gap-2"><input type="checkbox" name="integrations" value={i.id} defaultChecked /> {i.name}</label>
              ))}
            </fieldset>
          )}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => ref.current?.close()} className="rounded-md border border-line px-3 py-2 text-sm">Cancel</button>
            <button type="submit" disabled={busy} className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-bg disabled:opacity-50">
              {busy ? 'Starting desktop…' : 'Start desktop'}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
