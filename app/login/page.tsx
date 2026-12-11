'use client';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { AuthShell } from '@/components/desk/auth-shell';
import { api } from '@/lib/client';

function SignIn() {
  const router = useRouter();
  const next = useSearchParams()?.get('next');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<{ needed: boolean }>('/api/auth/setup').then((r) => r.needed && router.replace('/setup'), () => {}); }, [router]);
  return (
    <form className="grid w-full max-w-sm gap-4" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      setBusy(true); setError(null);
      try {
        await api('/api/auth/login', { method: 'POST', json: { email: f.get('email'), password: f.get('password') } });
        router.replace(next?.startsWith('/') && !next.startsWith('//') ? next : '/');
        router.refresh();
      } catch (err) { setError((err as Error).message); setBusy(false); }
    }}>
      <h1 className="text-[28px] font-bold">Sign in</h1>
      <Field><FieldLabel htmlFor="email">Email</FieldLabel><Input id="email" name="email" type="email" autoComplete="username" required autoFocus className="h-11" /></Field>
      <Field><FieldLabel htmlFor="password">Password</FieldLabel><Input id="password" name="password" type="password" autoComplete="current-password" required className="h-11" /></Field>
      <Button size="lg" disabled={busy} className="font-display font-bold">{busy && <Spinner />}Sign in</Button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <p className="text-sm text-muted-foreground">No account? Ask an admin on your team to add you.</p>
    </form>
  );
}

export default function LoginPage() {
  return <AuthShell><Suspense><SignIn /></Suspense></AuthShell>;
}
