'use client';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Copy, KeyRound, Plug, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/client';

type Key = { id: string; name: string; prefix: string; createdAt: string; lastUsedAt: string | null };
const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast.success('Copied'));

/** Account → Connect over MCP: API keys for other platforms, and how to plug them in. */
export function McpKeys() {
  const [keys, setKeys] = useState<Key[] | null>(null);
  const [name, setName] = useState('');
  const [fresh, setFresh] = useState<string | null>(null);
  const load = () => api<Key[]>('/api/keys').then(setKeys, (e) => toast.error(e.message));
  useEffect(() => { void load(); }, []);
  const url = typeof window === 'undefined' ? '/api/mcp' : `${window.location.origin}/api/mcp`;
  const config = JSON.stringify({ mcpServers: { deskauto: { type: 'http', url, headers: { Authorization: `Bearer ${fresh ?? '<your key>'}` } } } }, null, 2);
  return (
    <section className="grid gap-4 rounded-2xl border bg-card p-5">
      <div className="flex items-center gap-2"><Plug className="size-5 text-primary" /><h2 className="text-lg font-bold">Connect over MCP</h2></div>
      <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
        Let another platform (Claude, Cursor, your own agent) use DeskAuto: start tasks on desktops or browsers, follow them, answer their questions, stop and close them.
        It connects to <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">{url}</code> with an API key, and acts as you.
      </p>
      <form className="flex flex-wrap gap-2" onSubmit={async (e) => {
        e.preventDefault();
        try { const r = await api<{ key: string }>('/api/keys', { method: 'POST', json: { name } }); setFresh(r.key); setName(''); await load(); }
        catch (err) { toast.error((err as Error).message); }
      }}>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name it after the platform, e.g. Claude Desktop" className="max-w-sm" maxLength={60} />
        <Button type="submit" disabled={!name.trim()}><KeyRound />Create key</Button>
      </form>
      {fresh && (
        <div className="grid gap-2 rounded-xl border border-primary/40 bg-background p-4">
          <p className="text-sm font-semibold">Your new key. Copy it now: it is not shown again.</p>
          <div className="flex items-center gap-2"><code className="min-w-0 flex-1 truncate rounded-lg bg-muted px-3 py-2 font-mono text-xs">{fresh}</code><Button size="sm" variant="outline" onClick={() => copy(fresh)}><Copy />Copy</Button></div>
        </div>
      )}
      <div className="grid gap-2">
        <div className="flex items-center justify-between"><span className="text-sm font-semibold">Client configuration</span><Button size="xs" variant="ghost" onClick={() => copy(config)}><Copy />Copy</Button></div>
        <pre className="overflow-x-auto rounded-xl border bg-background p-3 font-mono text-xs leading-relaxed">{config}</pre>
        <p className="text-xs text-muted-foreground">Works with clients that speak MCP over Streamable HTTP. Tools: list_options, start_task, list_sessions, get_session, get_steps, send_message, answer, stop_session, close_session, reopen_session.</p>
      </div>
      <ul className="grid gap-1.5">
        {keys?.map((k) => (
          <li key={k.id} className="flex flex-wrap items-center gap-3 rounded-xl border bg-background px-3 py-2 text-sm">
            <KeyRound className="size-4 text-muted-foreground" /><span className="font-semibold">{k.name}</span><code className="font-mono text-xs text-muted-foreground">{k.prefix}</code>
            <span className="ml-auto text-xs text-muted-foreground">{k.lastUsedAt ? `used ${new Date(k.lastUsedAt).toLocaleString()}` : 'never used'}</span>
            <Button size="xs" variant="ghost" className="text-destructive" onClick={async () => { await api(`/api/keys/${k.id}`, { method: 'DELETE' }).catch((e) => toast.error(e.message)); await load(); }}><Trash2 />Revoke</Button>
          </li>
        ))}
        {keys && !keys.length && <li className="text-sm text-muted-foreground">No keys yet.</li>}
      </ul>
    </section>
  );
}
