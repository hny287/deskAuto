'use client';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { AuthShell } from '@/components/desk/auth-shell';
import { api } from '@/lib/client';
import { validExtLink } from '@/lib/ext-link';

/** The DeskAuto Chrome extension's sign-in (chrome.identity.launchWebAuthFlow lands here; middleware signs you in first). */
function Approve() {
  const q = useSearchParams();
  const redirect = q?.get('redirect');
  const state = q?.get('state');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(validExtLink(redirect, state) ? null : 'This sign-in link is not from the DeskAuto extension.');
  const ok = validExtLink(redirect, state);
  return (
    <div className="grid w-full max-w-sm gap-4">
      <h1 className="text-[28px] font-bold">Connect Chrome</h1>
      <p className="text-base">Allow the DeskAuto Chrome extension to control tabs you choose to share?</p>
      <ul className="grid list-disc gap-1 pl-5 text-sm text-muted-foreground">
        <li>It only reaches a tab after you click “Let DeskAuto use this tab” or allow a request.</li>
        <li>You can take the tab back at any time: Stop, the × on Chrome’s banner, or closing the tab.</li>
        <li>It gets an API key named “Chrome extension”; revoke it under Account to disconnect.</li>
      </ul>
      <div className="flex gap-2">
        <Button size="lg" disabled={!ok || busy} className="font-display font-bold" onClick={async () => {
          setBusy(true); setError(null);
          try {
            const { location } = await api<{ location: string }>('/api/ext/connect', { method: 'POST', json: { redirect, state } });
            window.location.href = location;
          } catch (e) { setError((e as Error).message); setBusy(false); }
        }}>{busy && <Spinner />}Approve</Button>
        <Button size="lg" variant="outline" disabled={!ok || busy} onClick={() => { window.location.href = `${redirect}#error=cancelled`; }}>Cancel</Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

export default function ExtensionConnectPage() {
  return <AuthShell><Suspense><Approve /></Suspense></AuthShell>;
}
