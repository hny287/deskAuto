'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

type Profile = { name: string; notes: string; createdAt: string; lastUsedAt: string | null };
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : 'never');

export default function SettingsPage() {
  const [secrets, setSecrets] = useState<string[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [s, p] = await Promise.all([fetch('/api/secrets').then((r) => r.json()), fetch('/api/profiles').then((r) => r.json())]);
    setSecrets(s); setProfiles(Array.isArray(p) ? p : []);
  }, []);
  useEffect(() => { load().catch((e) => setNote(e.message)); }, [load]);

  async function send(url: string, method: string, body?: unknown) {
    const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    if (!res.ok) setNote((await res.json().catch(() => ({}))).error ?? 'Request failed.');
    else setNote(null);
    await load();
    return res.ok;
  }

  return (
    <div className="mx-auto grid max-w-3xl gap-8 px-4 py-8">
      <header className="flex flex-wrap items-baseline gap-4">
        <h1 className="font-display text-2xl font-semibold">Settings</h1>
        <Link href="/" className="ml-auto text-sm text-accent underline-offset-2 hover:underline">Back to desktops</Link>
      </header>
      {note && <p role="alert" className="text-sm text-danger">{note}</p>}

      <section className="grid gap-3">
        <h2 className="font-display text-base font-semibold">Secrets</h2>
        <p className="text-sm text-muted">Passwords and tokens the agent can type with type_secret. It only ever sees the name; values are stored encrypted and never shown again. Tell the agent the name to use, for example &quot;log in with linkedin_pw&quot;.</p>
        <ul className="grid gap-1">
          {secrets.map((n) => (
            <li key={n} className="flex items-center gap-2 rounded-md border border-line bg-surface px-3 py-2">
              <span className="font-mono text-sm">{n}</span>
              <span className="text-xs text-muted">stored</span>
              <button type="button" onClick={() => send(`/api/secrets/${encodeURIComponent(n)}`, 'DELETE')} className="ml-auto text-sm text-danger">Delete</button>
            </li>
          ))}
          {!secrets.length && <li className="text-sm text-muted">No secrets yet.</li>}
        </ul>
        <form className="flex flex-wrap gap-2" onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget); const form = e.currentTarget;
          if (await send('/api/secrets', 'PUT', { name: String(f.get('secret-name')), value: String(f.get('secret-value')) })) form.reset();
        }}>
          <input id="secret-name" name="secret-name" required placeholder="linkedin_pw" aria-label="Secret name" className="rounded-md border border-line bg-bg px-3 py-2 font-mono" />
          <input id="secret-value" name="secret-value" required type="password" autoComplete="new-password" placeholder="value" aria-label="Secret value" className="min-w-0 flex-1 rounded-md border border-line bg-bg px-3 py-2" />
          <button className="rounded-md bg-ink px-3 py-2 text-sm text-bg">Save secret</button>
        </form>
      </section>

      <section className="grid gap-3">
        <h2 className="font-display text-base font-semibold">Profiles</h2>
        <p className="text-sm text-muted">A profile keeps a desktop&apos;s home folder between sessions: logins, cookies, downloads and files, plus the agent&apos;s long-term memory. Log in to a site once (take over the desktop), and every later session on that profile starts logged in.</p>
        <ul className="grid gap-1">
          {profiles.map((p) => (
            <li key={p.name} className="grid gap-1 rounded-md border border-line bg-surface px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm">{p.name}</span>
                <span className="text-xs text-muted">last used {when(p.lastUsedAt)}</span>
                <Link href="/memory" className="text-xs text-accent">memory</Link>
                <button type="button" onClick={() => send(`/api/profiles/${encodeURIComponent(p.name)}`, 'DELETE')} className="ml-auto text-sm text-danger">Delete</button>
              </div>
              <input defaultValue={p.notes} placeholder="Notes (what this profile is for, which accounts are logged in)" aria-label={`Notes for ${p.name}`}
                onBlur={(e) => { if (e.target.value !== p.notes) void send(`/api/profiles/${encodeURIComponent(p.name)}`, 'PATCH', { notes: e.target.value }); }}
                className="rounded-md border border-line bg-bg px-2 py-1 text-sm" />
            </li>
          ))}
          {!profiles.length && <li className="text-sm text-muted">No profiles yet. Create one here, or name one when you start a session.</li>}
        </ul>
        <form className="flex gap-2" onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget); const form = e.currentTarget;
          if (await send('/api/profiles', 'POST', { name: String(f.get('profile-name')) })) form.reset();
        }}>
          <input id="profile-name" name="profile-name" required pattern="[\w\-]{1,40}" placeholder="sales" aria-label="Profile name" className="rounded-md border border-line bg-bg px-3 py-2 font-mono" />
          <button className="rounded-md bg-ink px-3 py-2 text-sm text-bg">Create profile</button>
        </form>
      </section>
    </div>
  );
}
