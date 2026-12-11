'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { PageHeader } from '@/components/desk/top-bar';
import { api } from '@/lib/client';

type MemoryView = { profile: string; workingMemory: string; sessions: { id: string; title?: string; updatedAt?: string }[]; matches: { threadId: string; text: string; at: string }[] };

export default function MemoryPage() {
  const [profiles, setProfiles] = useState<string[]>([]);
  const [profile, setProfile] = useState('default');
  const [data, setData] = useState<MemoryView | null>(null);
  const [draft, setDraft] = useState('');
  const [q, setQ] = useState('');
  const [forgetting, setForgetting] = useState(false);

  const load = useCallback(async (p: string, query = '') => {
    try {
      const d = await api<MemoryView>(`/api/memory/${encodeURIComponent(p)}${query ? `?q=${encodeURIComponent(query)}` : ''}`);
      setData(d); if (!query) setDraft(d.workingMemory);
    } catch (e) { toast.error((e as Error).message); }
  }, []);
  useEffect(() => {
    api<{ name: string }[]>('/api/profiles').then((ps) => {
      const names = ps.map((p) => p.name);
      setProfiles(['default', ...names]);
      setProfile(names[0] ?? 'default');
    }, () => setProfiles(['default']));
  }, []);
  useEffect(() => { setData(null); setQ(''); void load(profile); }, [profile, load]);

  return (
    <main className="flex flex-col gap-5 px-4 py-6 md:px-7">
      <PageHeader title="Memory" description="Per profile: what the agent knows long term, and everything it did before.">
        <form className="relative w-80" onSubmit={(e) => { e.preventDefault(); void load(profile, q); }}>
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search past sessions" aria-label="Search memory" className="h-10 pl-9" />
        </form>
      </PageHeader>
      <ToggleGroup type="single" variant="outline" size="sm" value={profile} onValueChange={(v) => v && setProfile(v)} className="flex-wrap justify-start" aria-label="Profile">
        {profiles.map((p) => <ToggleGroupItem key={p} value={p} className="font-mono">{p === 'default' ? 'no profile' : p}</ToggleGroupItem>)}
      </ToggleGroup>
      {!data ? <Skeleton className="h-96 rounded-2xl" /> : (
        <div className="flex flex-wrap gap-6">
          <section aria-label="Long-term memory" className="flex min-w-0 flex-[1_1_440px] flex-col gap-3 rounded-2xl border bg-card p-5">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-lg font-bold">Long-term memory</h2>
              <span className="text-xs text-muted-foreground">Every session on this profile starts with it.</span>
              <Button size="sm" className="ml-auto" disabled={draft === data.workingMemory} onClick={async () => {
                try { await api(`/api/memory/${encodeURIComponent(profile)}`, { method: 'PUT', json: { workingMemory: draft } }); toast.success('Memory saved'); await load(profile); }
                catch (e) { toast.error((e as Error).message); }
              }}>Save</Button>
            </div>
            <Textarea rows={16} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Long-term memory" className="font-mono text-[13px] leading-relaxed"
              placeholder="# About this work&#10;- …&#10;# Learned&#10;- …" />
            <Button variant="destructive" className="w-fit" onClick={() => setForgetting(true)}>Forget everything on this profile…</Button>
          </section>
          <section aria-label="Past sessions" className="flex min-w-0 flex-[1_1_460px] flex-col gap-3 self-start rounded-2xl border bg-card p-5">
            {data.matches.length > 0 && (<>
              <h2 className="text-lg font-bold">Matches</h2>
              {data.matches.map((m, i) => (
                <article key={i} className="grid gap-1 rounded-xl border bg-muted p-3">
                  <span className="text-xs text-muted-foreground"><Link href={`/s/${m.threadId}`} className="text-primary hover:underline">{data.sessions.find((s) => s.id === m.threadId)?.title ?? 'A past session'}</Link> · {new Date(m.at).toLocaleString()}</span>
                  <p className="line-clamp-3 text-sm leading-relaxed">{m.text}</p>
                </article>
              ))}
            </>)}
            <h2 className="text-lg font-bold">Sessions on this profile <span className="text-muted-foreground">{data.sessions.length}</span></h2>
            <ul className="grid gap-1.5">
              {data.sessions.map((t) => (
                <li key={t.id}><Link href={`/s/${t.id}`} className="flex items-baseline gap-3 rounded-xl px-3 py-2 hover:bg-muted">
                  <span className="min-w-0 flex-1 truncate font-medium">{t.title || 'Untitled session'}</span>
                  {t.updatedAt && <span className="font-mono text-xs text-muted-foreground">{new Date(t.updatedAt).toLocaleDateString()}</span>}
                </Link></li>
              ))}
              {!data.sessions.length && <li className="text-sm text-muted-foreground">No sessions on this profile yet.</li>}
            </ul>
          </section>
        </div>
      )}
      <Dialog open={forgetting} onOpenChange={setForgetting}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Forget everything on {profile === 'default' ? 'sessions without a profile' : profile}?</DialogTitle>
            <DialogDescription>Deletes every past session&apos;s memory and resets long-term memory. Logins and files on the desktop stay.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setForgetting(false)}>Cancel</Button>
            <Button variant="destructive" onClick={async () => {
              await api(`/api/memory/${encodeURIComponent(profile)}`, { method: 'DELETE' }).catch((e) => toast.error(e.message));
              setForgetting(false); toast(`Forgot everything on ${profile}`); await load(profile);
            }}>Forget</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
