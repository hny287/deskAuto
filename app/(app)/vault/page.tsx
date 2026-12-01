'use client';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/desk/top-bar';
import { ago, api } from '@/lib/client';

type Secret = { name: string; note: string; updatedAt: string; lastUsedAt: string | null };

export default function VaultPage() {
  const [secrets, setSecrets] = useState<Secret[]>([]);
  const [replacing, setReplacing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [revealing, setRevealing] = useState<string | null>(null);
  const [shown, setShown] = useState<{ name: string; value: string } | null>(null);
  useEffect(() => { if (!shown) return; const t = setTimeout(() => setShown(null), 30_000); return () => clearTimeout(t); }, [shown]);
  const load = useCallback(async () => setSecrets(await api<Secret[]>('/api/secrets')), []);
  useEffect(() => { load().catch((e) => toast.error(e.message)); }, [load]);

  async function put(body: { name: string; value: string; note?: string }) {
    await api('/api/secrets', { method: 'PUT', json: body });
    toast.success(`Saved ${body.name}`);
    await load();
  }

  return (
    <div className="flex flex-wrap gap-6 px-4 py-6 md:px-7">
      <main className="flex min-w-0 flex-[999_1_640px] flex-col gap-4">
        <PageHeader title="Vault" description="Passwords and tokens. The agent types them without ever reading them." />
        <div className="overflow-hidden rounded-2xl border bg-card">
          {secrets.map((s) => (
            <div key={s.name} className="flex flex-wrap items-center gap-4 border-b px-4 py-3 last:border-0">
              <span aria-hidden className="grid size-9 place-items-center rounded-lg bg-muted"><KeyRound className="size-4" /></span>
              <span className="grid min-w-52 flex-1 gap-0.5">
                <span className="font-mono text-[15px]">{s.name}</span>
                <input defaultValue={s.note} placeholder="Add a note for the agent (what this is for)" aria-label={`Note for ${s.name}`}
                  onBlur={(e) => { if (e.target.value !== s.note) api(`/api/secrets/${encodeURIComponent(s.name)}`, { method: 'PATCH', json: { note: e.target.value } }).then(load, (err) => toast.error(err.message)); }}
                  className="bg-transparent text-xs text-muted-foreground outline-none placeholder:text-muted-foreground/60 focus:text-foreground" />
              </span>
              {shown?.name === s.name
                ? <button type="button" onClick={() => { void navigator.clipboard?.writeText(shown.value); toast.success('Copied'); }} className="max-w-56 truncate rounded-md bg-muted px-2 py-1 font-mono text-sm" title="Click to copy">{shown.value}</button>
                : <span className="font-mono tracking-[0.2em] text-muted-foreground">••••••••</span>}
              <span className="w-40 text-xs text-muted-foreground">{s.lastUsedAt ? `used ${ago(s.lastUsedAt)} ago` : 'never used'} · changed {ago(s.updatedAt)}</span>
              <span className="flex gap-1">
                <Button size="sm" variant="outline" onClick={() => (shown?.name === s.name ? setShown(null) : setRevealing(s.name))}>{shown?.name === s.name ? 'Hide' : 'Reveal'}</Button>
                <Button size="sm" variant="outline" onClick={() => setReplacing(s.name)}>Replace</Button>
                <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setDeleting(s.name)}>Delete</Button>
              </span>
            </div>
          ))}
          {!secrets.length && <p className="px-4 py-10 text-center text-muted-foreground">No secrets yet. Add one on the right, then tell the agent its name.</p>}
        </div>
      </main>
      <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-4 lg:max-w-[400px]">
        <form className="grid gap-4 rounded-2xl border bg-card p-5" onSubmit={async (e) => {
          e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
          try { await put({ name: String(f.get('name')).trim(), value: String(f.get('value')), note: String(f.get('note') ?? '') }); form.reset(); }
          catch (err) { toast.error((err as Error).message); }
        }}>
          <h2 className="text-lg font-bold">Add a secret</h2>
          <Field><FieldLabel htmlFor="name">Name</FieldLabel><Input id="name" name="name" required pattern="[A-Za-z][\w.\-]{0,63}" placeholder="gmail_app_password" className="font-mono" /></Field>
          <Field><FieldLabel htmlFor="value">Value</FieldLabel><Input id="value" name="value" type="password" required autoComplete="new-password" /></Field>
          <Field><FieldLabel htmlFor="note">Note for the agent</FieldLabel><Input id="note" name="note" placeholder="Gmail login for the outreach profile" /><FieldDescription>The agent sees names and notes, never values.</FieldDescription></Field>
          <Button>Save to vault</Button>
        </form>
        <section className="grid gap-2 rounded-2xl border bg-card p-5 text-[13px] leading-relaxed text-muted-foreground">
          <h2 className="text-base font-bold text-foreground">How it is kept</h2>
          <p>Encrypted with AES-256-GCM in the database. The key is derived from the server secret with scrypt, so the database alone is useless.</p>
          <p>The agent types a value straight into the desktop with <span className="font-mono">type_secret</span>. The screenshot right after is withheld, and the value is blanked from every log.</p>
        </section>
      </aside>
      <Dialog open={!!replacing} onOpenChange={(o) => !o && setReplacing(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Replace <span className="font-mono">{replacing}</span></DialogTitle><DialogDescription>The old value is overwritten.</DialogDescription></DialogHeader>
          <form id="replace" onSubmit={async (e) => {
            e.preventDefault(); const v = String(new FormData(e.currentTarget).get('value'));
            try { await put({ name: replacing!, value: v }); setReplacing(null); } catch (err) { toast.error((err as Error).message); }
          }}><Input name="value" type="password" required autoFocus autoComplete="new-password" aria-label="New value" /></form>
          <DialogFooter><Button variant="outline" onClick={() => setReplacing(null)}>Cancel</Button><Button type="submit" form="replace">Replace</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!revealing} onOpenChange={(o) => !o && setRevealing(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Reveal <span className="font-mono">{revealing}</span></DialogTitle><DialogDescription>Confirm it is you. The value shows for 30 seconds.</DialogDescription></DialogHeader>
          <form id="reveal" onSubmit={async (e) => {
            e.preventDefault(); const password = String(new FormData(e.currentTarget).get('password'));
            try { const r = await api<{ value: string }>(`/api/secrets/${encodeURIComponent(revealing!)}/reveal`, { method: 'POST', json: { password } }); setShown({ name: revealing!, value: r.value }); setRevealing(null); }
            catch (err) { toast.error((err as Error).message); }
          }}><Input name="password" type="password" required autoFocus autoComplete="current-password" aria-label="Your password" placeholder="Your password" /></form>
          <DialogFooter><Button variant="outline" onClick={() => setRevealing(null)}>Cancel</Button><Button type="submit" form="reveal">Reveal</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Delete <span className="font-mono">{deleting}</span>?</DialogTitle><DialogDescription>Tasks that use it will ask you for it again.</DialogDescription></DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="destructive" onClick={async () => { await api(`/api/secrets/${encodeURIComponent(deleting!)}`, { method: 'DELETE' }).catch((e) => toast.error(e.message)); setDeleting(null); await load(); }}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
