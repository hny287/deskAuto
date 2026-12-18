'use client';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Copy, Laptop, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/client';

type Key = { id: string; name: string; prefix: string; createdAt: string; lastUsedAt: string | null };
type Device = { device: string; version: string; state: { locked: boolean } | null; seen: number };
const MAC = 'Mac app: ';
const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast.success('Copied'));

/** Account → Mac app: link DeskAuto for Mac to this server (a key made for it), see your Macs online, unlink one. */
export function MacApp() {
  const [keys, setKeys] = useState<Key[] | null>(null);
  const [devices, setDevices] = useState<Device[]>([]);
  const [name, setName] = useState('');
  const [fresh, setFresh] = useState<string | null>(null);
  const load = () => {
    api<Key[]>('/api/keys').then((k) => setKeys(k.filter((x) => x.name.startsWith(MAC))), (e) => toast.error(e.message));
    api<Device[]>('/api/mac/devices').then(setDevices, () => setDevices([]));
  };
  useEffect(() => { load(); const t = setInterval(load, 15_000); return () => clearInterval(t); }, []);
  const server = typeof window === 'undefined' ? '' : window.location.origin;
  return (
    <section className="grid gap-4 rounded-2xl border bg-card p-5">
      <div className="flex items-center gap-2"><Laptop className="size-5 text-primary" /><h2 className="text-lg font-bold">Mac app</h2></div>
      <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
        Link DeskAuto for Mac to this server: your Mac’s tasks show here, and you can import your models. The Mac app works without it.
        Make a key, then in the Mac app open Settings › Server, enter <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">{server}</code> and paste the key.
      </p>
      <form className="flex flex-wrap gap-2" onSubmit={async (e) => {
        e.preventDefault();
        try { const r = await api<{ key: string }>('/api/keys', { method: 'POST', json: { name: `${MAC}${name.trim()}` } }); setFresh(r.key); setName(''); load(); }
        catch (err) { toast.error((err as Error).message); }
      }}>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name your Mac, e.g. MacBook Pro" className="max-w-sm" maxLength={50} aria-label="Mac name" />
        <Button type="submit" disabled={!name.trim()}><Laptop />Make a key for this Mac</Button>
      </form>
      {fresh && (
        <div className="grid gap-2 rounded-xl border border-primary/40 bg-background p-4">
          <p className="text-sm font-semibold">Paste this in the Mac app (Settings › Server). Copy it now: it is not shown again.</p>
          <div className="flex items-center gap-2"><code className="min-w-0 flex-1 truncate rounded-lg bg-muted px-3 py-2 font-mono text-xs">{fresh}</code><Button size="sm" variant="outline" onClick={() => copy(fresh)}><Copy />Copy</Button></div>
        </div>
      )}
      <ul className="grid gap-1.5">
        {devices.map((d) => (
          <li key={d.device} className="flex items-center gap-3 rounded-xl border bg-background px-3 py-2 text-sm">
            <span className={`size-2 rounded-full ${d.state?.locked ? 'bg-amber-400' : 'bg-emerald-400'}`} aria-hidden="true" />
            <span className="font-semibold">{d.device}</span><span className="text-xs text-muted-foreground">online{d.state?.locked ? ' · locked' : ''} · DeskAuto {d.version}</span>
          </li>
        ))}
        {keys?.map((k) => (
          <li key={k.id} className="flex flex-wrap items-center gap-3 rounded-xl border bg-background px-3 py-2 text-sm">
            <Laptop className="size-4 text-muted-foreground" /><span className="font-semibold">{k.name.slice(MAC.length)}</span><code className="font-mono text-xs text-muted-foreground">{k.prefix}</code>
            <span className="ml-auto text-xs text-muted-foreground">{k.lastUsedAt ? `last seen ${new Date(k.lastUsedAt).toLocaleString()}` : 'not linked yet'}</span>
            <Button size="xs" variant="ghost" className="text-destructive" onClick={async () => { await api(`/api/keys/${k.id}`, { method: 'DELETE' }).catch((e) => toast.error(e.message)); load(); }}><Trash2 />Unlink</Button>
          </li>
        ))}
        {keys && !keys.length && <li className="text-sm text-muted-foreground">No Mac linked yet.</li>}
      </ul>
    </section>
  );
}
