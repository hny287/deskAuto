'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { AuthShell } from '@/components/desk/auth-shell';
import { api } from '@/lib/client';

export default function SetupPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ needed: boolean }>('/api/auth/setup').then((r) => !r.needed && router.replace('/login'), () => {}); }, [router]);
  return (
    <AuthShell>
      <form className="grid w-full max-w-md gap-4" onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setBusy(true); setError(null);
        try {
          await api('/api/auth/setup', { method: 'POST', json: Object.fromEntries(['code', 'name', 'email', 'password'].map((k) => [k, f.get(k)])) });
          router.replace('/'); router.refresh();
        } catch (err) { setError((err as Error).message); setBusy(false); }
      }}>
        <h1 className="text-[28px] font-bold">Create the owner account</h1>
        <p className="leading-relaxed text-muted-foreground">This shows once, on a fresh install. The setup code is the <span className="font-mono text-foreground">APP_PASSWORD</span> in the server&apos;s .env file, so only someone with access to the server can claim it.</p>
        <Field><FieldLabel htmlFor="code">Setup code</FieldLabel><Input id="code" name="code" type="password" required autoFocus autoComplete="off" className="h-11" /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field><FieldLabel htmlFor="name">Your name</FieldLabel><Input id="name" name="name" required autoComplete="name" className="h-11" /></Field>
          <Field><FieldLabel htmlFor="email">Email</FieldLabel><Input id="email" name="email" type="email" required autoComplete="username" className="h-11" /></Field>
        </div>
        <Field><FieldLabel htmlFor="password">Password</FieldLabel><Input id="password" name="password" type="password" required minLength={12} autoComplete="new-password" className="h-11" /><FieldDescription>At least 12 characters.</FieldDescription></Field>
        <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">Existing sessions, profiles, memory and secrets on this server become yours.</p>
        <Button size="lg" disabled={busy} className="font-display font-bold">{busy && <Spinner />}Create owner and sign in</Button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </form>
    </AuthShell>
  );
}
