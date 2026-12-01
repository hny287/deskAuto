'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { PageHeader, useNewTask } from '@/components/desk/top-bar';
import { useSessions } from '@/components/desk/use-sessions';
import { ago, api } from '@/lib/client';

type Profile = { name: string; notes: string; createdAt: string; lastUsedAt: string | null };

export default function ProfilesPage() {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [deleting, setDeleting] = useState<string | null>(null);
  const { sessions } = useSessions(5000);
  const newTask = useNewTask();
  const load = useCallback(async () => setProfiles(await api<Profile[]>('/api/profiles')), []);
  useEffect(() => { load().catch((e) => toast.error(e.message)); }, [load]);
  const inUse = (name: string) => (sessions ?? []).some((s) => s.profile === name);

  return (
    <main className="flex flex-col gap-5 px-4 py-6 md:px-7">
      <PageHeader title="Profiles" description="A desktop's home folder that lasts: logins, cookies, files, and its own long-term memory.">
        <form className="flex gap-2" onSubmit={async (e) => {
          e.preventDefault(); const form = e.currentTarget; const name = String(new FormData(form).get('name')).trim();
          try { await api('/api/profiles', { method: 'POST', json: { name } }); form.reset(); toast.success(`Created ${name}`); await load(); }
          catch (err) { toast.error((err as Error).message); }
        }}>
          <Input name="name" required pattern="[\w\-]{1,40}" placeholder="new-profile" aria-label="New profile name" className="h-9 w-48 font-mono" />
          <Button>Create</Button>
        </form>
      </PageHeader>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-3">
        {profiles.map((p) => (
          <article key={p.name} className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
            <div className="flex items-center gap-2">
              <h2 className="font-mono text-[17px] font-semibold">{p.name}</h2>
              <span className={inUse(p.name) ? 'ml-auto rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-semibold text-primary' : 'ml-auto rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground'}>
                {inUse(p.name) ? 'In use' : 'Free'}
              </span>
            </div>
            <label className="grid gap-1 text-xs text-muted-foreground">Notes
              <Input defaultValue={p.notes} placeholder="What it is for, which accounts are logged in"
                onBlur={(e) => { if (e.target.value !== p.notes) api(`/api/profiles/${encodeURIComponent(p.name)}`, { method: 'PATCH', json: { notes: e.target.value } }).then(load, (err) => toast.error(err.message)); }} />
            </label>
            <dl className="grid grid-cols-2 gap-2 text-xs">
              <div><dt className="text-muted-foreground">Last used</dt><dd>{p.lastUsedAt ? `${ago(p.lastUsedAt)} ago` : 'never'}</dd></div>
              <div><dt className="text-muted-foreground">Created</dt><dd>{new Date(p.createdAt).toLocaleDateString()}</dd></div>
            </dl>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={inUse(p.name)} onClick={() => newTask({ profile: p.name })}>Start a task</Button>
              <Button size="sm" variant="outline" asChild><Link href="/memory">Memory</Link></Button>
              <Button size="sm" variant="ghost" className="ml-auto text-destructive" disabled={inUse(p.name)} onClick={() => setDeleting(p.name)}>Delete</Button>
            </div>
          </article>
        ))}
        {!profiles.length && <p className="rounded-2xl border bg-card p-6 text-muted-foreground">No profiles yet. Create one here, or name one when you start a task.</p>}
      </div>
      <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Delete <span className="font-mono">{deleting}</span>?</DialogTitle>
            <DialogDescription>Its logins, cookies and files are deleted. Its long-term memory stays until you forget it on the Memory page.</DialogDescription></DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="destructive" onClick={async () => { await api(`/api/profiles/${encodeURIComponent(deleting!)}`, { method: 'DELETE' }).catch((e) => toast.error(e.message)); setDeleting(null); await load(); }}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
