'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { PageHeader, useMe } from '@/components/desk/top-bar';
import { api } from '@/lib/client';
import { McpKeys } from '@/components/desk/mcp-keys';
import { MacApp } from '@/components/desk/mac-app';

export default function AccountPage() {
  const me = useMe();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [notify, setNotify] = useState(false);
  useEffect(() => { setNotify(typeof Notification !== 'undefined' && Notification.permission === 'granted'); }, []);
  if (!me) return null;

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6 md:px-7">
      <PageHeader title="Your account" description={<span className="capitalize">{me.role}</span>} />
      <form className="grid gap-4 rounded-2xl border bg-card p-5 sm:grid-cols-2" onSubmit={async (e) => {
        e.preventDefault(); const f = new FormData(e.currentTarget);
        try { await api('/api/auth/me', { method: 'PATCH', json: { name: f.get('name'), email: f.get('email') } }); toast.success('Saved'); router.refresh(); }
        catch (err) { toast.error((err as Error).message); }
      }}>
        <Field><FieldLabel htmlFor="name">Name</FieldLabel><Input id="name" name="name" defaultValue={me.name} required /></Field>
        <Field><FieldLabel htmlFor="email">Email</FieldLabel><Input id="email" name="email" type="email" defaultValue={me.email} required /></Field>
        <Button className="justify-self-start">Save</Button>
      </form>
      <form className="grid gap-4 rounded-2xl border bg-card p-5" onSubmit={async (e) => {
        e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
        try { await api('/api/auth/password', { method: 'POST', json: { current: f.get('current'), next: f.get('next') } }); form.reset(); toast.success('Password changed. Other devices are signed out.'); }
        catch (err) { toast.error((err as Error).message); }
      }}>
        <h2 className="text-lg font-bold">Change password</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field><FieldLabel htmlFor="current">Current password</FieldLabel><Input id="current" name="current" type="password" autoComplete="current-password" required /></Field>
          <Field><FieldLabel htmlFor="next">New password</FieldLabel><Input id="next" name="next" type="password" autoComplete="new-password" minLength={12} required /><FieldDescription>At least 12 characters.</FieldDescription></Field>
        </div>
        <Button variant="outline" className="justify-self-start">Change password</Button>
      </form>
      <section className="grid gap-4 rounded-2xl border bg-card p-5">
        <h2 className="text-lg font-bold">Appearance and notifications</h2>
        <div className="flex flex-wrap items-center gap-3 text-sm">Theme
          <ToggleGroup type="single" variant="outline" size="sm" value={theme === 'light' ? 'light' : 'dark'} onValueChange={(v) => v && setTheme(v)}>
            <ToggleGroupItem value="dark">Dark</ToggleGroupItem><ToggleGroupItem value="light">Light</ToggleGroupItem>
          </ToggleGroup>
        </div>
        <label className="flex items-center gap-3 text-sm">
          <Switch checked={notify} onCheckedChange={async (on) => {
            if (!on || typeof Notification === 'undefined') return setNotify(false);
            setNotify((await Notification.requestPermission()) === 'granted');
          }} />
          Browser notification when an agent needs me (while this tab is in the background)
        </label>
      </section>
      <MacApp />
      <McpKeys />
      <section id="chrome-extension" className="grid scroll-mt-20 gap-3 rounded-2xl border bg-card p-5">
        <h2 className="text-lg font-bold">Chrome extension</h2>
        <p className="text-sm text-muted-foreground">Let tasks work in a tab you share from your own Chrome, with your logins. Start, follow and answer them from Chrome&rsquo;s side panel or here, and take the tab back at any time.</p>
        <ol className="grid list-decimal gap-1 pl-5 text-sm">
          <li>Download and unzip it.</li>
          <li>In Chrome, open <code className="font-mono">chrome://extensions</code>, turn on <b>Developer mode</b>, click <b>Load unpacked</b> and choose the <code className="font-mono">deskauto</code> folder.</li>
          <li>Click the DeskAuto icon, enter <code className="font-mono">{typeof window === 'undefined' ? 'this address' : window.location.origin}</code> and Connect.</li>
        </ol>
        <Button asChild className="justify-self-start"><a href="/api/ext/download" download>Download the extension (.zip)</a></Button>
      </section>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={async () => { await api('/api/auth/logout', { method: 'POST' }); router.replace('/login'); }}>Sign out</Button>
        <Button variant="outline" onClick={async () => { await api('/api/auth/signout-all', { method: 'POST' }); router.replace('/login'); }}>Sign out everywhere</Button>
      </div>
    </main>
  );
}
