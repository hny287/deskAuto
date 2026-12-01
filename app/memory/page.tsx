'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

type MemoryView = { profile: string; workingMemory: string; sessions: { id: string; title?: string; updatedAt?: string }[]; matches: { threadId: string; text: string; at: string }[] };

export default function MemoryPage() {
  const [profile, setProfile] = useState('default');
  const [data, setData] = useState<MemoryView | null>(null);
  const [draft, setDraft] = useState('');
  const [q, setQ] = useState('');
  const [confirmForget, setConfirmForget] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async (p: string, query = '') => {
    const res = await fetch(`/api/memory/${encodeURIComponent(p)}${query ? `?q=${encodeURIComponent(query)}` : ''}`);
    const d = await res.json();
    if (!res.ok) return setNote(d.error ?? 'Could not load memory.');
    setData(d); setDraft(d.workingMemory); setNote(null);
  }, []);
  useEffect(() => { load('default'); }, [load]);

  async function save() {
    const res = await fetch(`/api/memory/${encodeURIComponent(profile)}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workingMemory: draft }) });
    setNote(res.ok ? 'Saved.' : 'Could not save.');
  }
  async function forget() {
    await fetch(`/api/memory/${encodeURIComponent(profile)}`, { method: 'DELETE' });
    setConfirmForget(false); setNote(`Forgot everything for ${profile}.`); await load(profile);
  }

  return (
    <div className="mx-auto grid max-w-4xl gap-6 px-4 py-8">
      <header className="flex flex-wrap items-baseline gap-4">
        <h1 className="font-display text-2xl font-semibold">Memory</h1>
        <Link href="/" className="ml-auto text-sm text-accent underline-offset-2 hover:underline">Back to desktops</Link>
        <p className="w-full max-w-2xl text-muted">The agent remembers per profile: long-term facts it keeps across sessions, and every past session on that profile.</p>
      </header>

      <form onSubmit={(e) => { e.preventDefault(); load(profile); }} className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm">
          <span className="text-muted">Profile</span>
          <input id="mem-profile" value={profile} onChange={(e) => setProfile(e.target.value)} pattern="[\w\-]{1,40}" className="rounded-md border border-line bg-bg px-3 py-2 font-mono" />
        </label>
        <button className="rounded-md border border-line px-3 py-2 text-sm">Open</button>
      </form>

      {note && <p role="status" className="text-sm text-muted">{note}</p>}

      {data && (
        <>
          <section className="grid gap-2">
            <h2 className="font-display text-base font-semibold">Long-term memory</h2>
            <textarea id="mem-working" value={draft} onChange={(e) => setDraft(e.target.value)} rows={10} className="rounded-md border border-line bg-surface p-3 font-mono text-sm" />
            <div><button type="button" onClick={save} className="rounded-md bg-ink px-3 py-1.5 text-sm text-bg">Save</button></div>
          </section>

          <section className="grid gap-2">
            <h2 className="font-display text-base font-semibold">Search past sessions</h2>
            <form onSubmit={(e) => { e.preventDefault(); load(data.profile, q); }} className="flex gap-2">
              <input id="mem-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="how did I export the CSV from that portal?" className="min-w-0 flex-1 rounded-md border border-line bg-bg px-3 py-2" />
              <button className="rounded-md border border-line px-3 py-2 text-sm">Search</button>
            </form>
            <ul className="grid gap-1 text-sm">
              {data.matches.map((m, i) => <li key={i} className="rounded border border-line p-2"><span className="font-mono text-xs text-muted">{new Date(m.at).toLocaleString()}</span><p className="line-clamp-3">{m.text}</p></li>)}
            </ul>
          </section>

          <section className="grid gap-2">
            <h2 className="font-display text-base font-semibold">Past sessions ({data.sessions.length})</h2>
            <ul className="grid gap-1 font-mono text-xs text-muted">
              {data.sessions.map((t) => <li key={t.id}>{t.title || t.id}{t.updatedAt ? ` · ${new Date(t.updatedAt).toLocaleString()}` : ''}</li>)}
              {!data.sessions.length && <li>No sessions on this profile yet.</li>}
            </ul>
          </section>

          <section className="grid gap-2 rounded-md border border-danger/40 p-3">
            <h2 className="font-display text-base font-semibold text-danger">Forget this profile</h2>
            <p className="text-sm text-muted">Deletes every past session and resets long-term memory for {data.profile}. Logins and files on the desktop volume stay.</p>
            {confirmForget ? (
              <div className="flex gap-2">
                <button type="button" onClick={forget} className="rounded-md bg-danger px-3 py-1.5 text-sm text-bg">Yes, forget {data.profile}</button>
                <button type="button" onClick={() => setConfirmForget(false)} className="rounded-md border border-line px-3 py-1.5 text-sm">Cancel</button>
              </div>
            ) : (
              <div><button type="button" onClick={() => setConfirmForget(true)} className="rounded-md border border-danger px-3 py-1.5 text-sm text-danger">Forget…</button></div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
