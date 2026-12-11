'use client';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Copy } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { PageHeader, isAdmin, useMe } from '@/components/desk/top-bar';
import { ago, api } from '@/lib/client';

type Person = { id: string; email: string; name: string; role: 'owner' | 'admin' | 'member'; disabled: boolean; invited: boolean; lastSeenAt: string | null };
const ROLES = [
  { name: 'Owner', can: 'Everything, including managing admins. One per install.' },
  { name: 'Admin', can: 'Adds people and manages the shared models, integrations and presets.' },
  { name: 'Member', can: 'Runs their own sessions with the shared models, integrations and presets.' },
];
const initials = (n: string) => n.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

export default function TeamPage() {
  const me = useMe();
  const admin = isAdmin(me);
  const [people, setPeople] = useState<Person[]>([]);
  const [role, setRole] = useState<'member' | 'admin'>('member');
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);
  const load = useCallback(async () => setPeople(await api<Person[]>('/api/users')), []);
  useEffect(() => { load().catch((e) => toast.error(e.message)); }, [load]);

  const canManage = (p: Person) => admin && p.role !== 'owner' && p.id !== me?.id && (p.role !== 'admin' || me?.role === 'owner');
  const patch = async (p: Person, body: object) => { await api(`/api/users/${p.id}`, { method: 'PATCH', json: body }).catch((e) => toast.error(e.message)); await load(); };

  return (
    <div className="flex flex-wrap gap-6 px-4 py-6 md:px-7">
      <main className="flex min-w-0 flex-[999_1_640px] flex-col gap-4">
        <PageHeader title="Team" description="Everyone has their own sessions, profiles, memory and vault. Models, integrations and presets are shared." />
        <div className="overflow-hidden rounded-2xl border bg-card">
          <Table>
            <TableHeader><TableRow className="hover:bg-transparent">
              <TableHead className="pl-4">Person</TableHead><TableHead>Role</TableHead><TableHead>Last active</TableHead><TableHead className="pr-4"><span className="sr-only">Actions</span></TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {people.map((p) => (
                <TableRow key={p.id} className={p.disabled ? 'opacity-60' : undefined}>
                  <TableCell className="pl-4">
                    <span className="flex items-center gap-3">
                      <span aria-hidden className="grid size-9 place-items-center rounded-full bg-muted text-xs font-semibold">{initials(p.name)}</span>
                      <span className="grid"><span className="font-semibold">{p.name}{p.id === me?.id && <span className="font-normal text-muted-foreground"> (you)</span>}</span><span className="text-xs text-muted-foreground">{p.email}</span></span>
                      {p.invited && <Badge variant="secondary">Invited</Badge>}
                      {p.disabled && <Badge variant="destructive">No access</Badge>}
                    </span>
                  </TableCell>
                  <TableCell>
                    {canManage(p) ? (
                      <Select value={p.role} onValueChange={(v) => patch(p, { role: v })}>
                        <SelectTrigger className="w-32" aria-label={`Role of ${p.name}`}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="member">Member</SelectItem>
                          {me?.role === 'owner' && <SelectItem value="admin">Admin</SelectItem>}
                        </SelectContent>
                      </Select>
                    ) : <span className="capitalize">{p.role}</span>}
                  </TableCell>
                  <TableCell className="text-[13px] text-muted-foreground">{p.invited ? 'has not signed in' : p.lastSeenAt ? `${ago(p.lastSeenAt)} ago` : '—'}</TableCell>
                  <TableCell className="pr-4 text-right">
                    {canManage(p) && (
                      <span className="flex justify-end gap-1">
                        {p.invited && <Button size="sm" variant="outline" onClick={async () => {
                          const r = await api<{ link: string }>(`/api/users/${p.id}/invite`, { method: 'POST' }).catch((e) => { toast.error(e.message); return null; });
                          if (r) setLink({ name: p.name, url: r.link });
                        }}>New link</Button>}
                        <Button size="sm" variant="ghost" onClick={() => patch(p, { disabled: !p.disabled })}>{p.disabled ? 'Give access' : 'Remove access'}</Button>
                        <Button size="sm" variant="ghost" className="text-destructive" onClick={async () => { await api(`/api/users/${p.id}`, { method: 'DELETE' }).catch((e) => toast.error(e.message)); await load(); }}>Delete</Button>
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <section className="grid gap-3 sm:grid-cols-3">
          {ROLES.map((r) => <div key={r.name} className="grid gap-1 rounded-2xl border bg-card p-4"><span className="font-bold">{r.name}</span><span className="text-[13px] leading-relaxed text-muted-foreground">{r.can}</span></div>)}
        </section>
      </main>
      {admin && (
        <aside className="flex min-w-0 flex-[1_1_320px] flex-col lg:max-w-[400px]">
          <form className="grid gap-4 rounded-2xl border bg-card p-5" onSubmit={async (e) => {
            e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
            try {
              const r = await api<{ user: Person; link: string }>('/api/users', { method: 'POST', json: { name: f.get('name'), email: f.get('email'), role } });
              form.reset(); setLink({ name: r.user.name, url: r.link }); await load();
            } catch (err) { toast.error((err as Error).message); }
          }}>
            <h2 className="text-lg font-bold">Add a person</h2>
            <Field><FieldLabel htmlFor="name">Name</FieldLabel><Input id="name" name="name" required /></Field>
            <Field><FieldLabel htmlFor="email">Email</FieldLabel><Input id="email" name="email" type="email" required /></Field>
            <Field><FieldLabel>Role</FieldLabel>
              <Select value={role} onValueChange={(v) => setRole(v as 'member' | 'admin')}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="member">Member</SelectItem>{me?.role === 'owner' && <SelectItem value="admin">Admin</SelectItem>}</SelectContent>
              </Select></Field>
            <Button>Create account</Button>
            <p className="text-xs leading-relaxed text-muted-foreground">You get a one-time link to send them. They choose their own password; the link works for 7 days.</p>
          </form>
        </aside>
      )}
      <Dialog open={!!link} onOpenChange={(o) => !o && setLink(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Send this link to {link?.name}</DialogTitle><DialogDescription>It works once, for 7 days. Anyone with it can set the password, so send it privately.</DialogDescription></DialogHeader>
          <div className="flex gap-2">
            <Input readOnly value={link?.url ?? ''} className="font-mono text-xs" onFocus={(e) => e.target.select()} aria-label="Sign-in link" />
            <Button variant="outline" onClick={() => { void navigator.clipboard?.writeText(link?.url ?? ''); toast.success('Link copied'); }}><Copy />Copy</Button>
          </div>
          <DialogFooter><Button onClick={() => setLink(null)}>Done</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
