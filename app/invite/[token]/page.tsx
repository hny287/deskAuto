'use client';
import { use, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { AuthShell } from '@/components/desk/auth-shell';
import { api } from '@/lib/client';

export default function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();
  const [who, setWho] = useState<{ name: string; email: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ name: string; email: string }>(`/api/auth/invite/${encodeURIComponent(token)}`).then(setWho, (e) => setError(e.message)); }, [token]);
  return (
    <AuthShell>
      <form className="grid w-full max-w-sm gap-4" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true); setError(null);
        try {
          await api(`/api/auth/invite/${encodeURIComponent(token)}`, { method: 'POST', json: { password: new FormData(e.currentTarget).get('password') } });
          router.replace('/'); router.refresh();
        } catch (err) { setError((err as Error).message); setBusy(false); }
      }}>
        <h1 className="text-[28px] font-bold">{who ? `Welcome, ${who.name}` : 'Join your team'}</h1>
        {who && <p className="text-muted-foreground">Choose a password for <span className="text-foreground">{who.email}</span>.</p>}
        {who && (<>
          <Field><FieldLabel htmlFor="password">Password</FieldLabel><Input id="password" name="password" type="password" required minLength={12} autoFocus autoComplete="new-password" className="h-11" /><FieldDescription>At least 12 characters.</FieldDescription></Field>
          <Button size="lg" disabled={busy} className="font-display font-bold">{busy && <Spinner />}Set password and sign in</Button>
        </>)}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </form>
    </AuthShell>
  );
}
