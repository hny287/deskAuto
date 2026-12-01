'use client';
import { useState } from 'react';

export function Composer({ sessionId, running, onError }: { sessionId: string; running: boolean; onError: (m: string) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    const res = await fetch(`/api/sessions/${sessionId}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
    setBusy(false);
    if (res.ok) setText('');
    else onError((await res.json().catch(() => ({}))).error ?? 'Could not start the run.');
  }

  async function stop() {
    await fetch(`/api/sessions/${sessionId}/stop`, { method: 'POST' });
  }

  return (
    <form onSubmit={send} className="grid gap-2 rounded-md border border-line bg-surface p-2">
      <label htmlFor="task" className="sr-only">Task for the agent</label>
      <textarea id="task" value={text} onChange={(e) => setText(e.target.value)} rows={2}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(e); }}
        placeholder={running ? 'The agent is working. Stop it to send a new instruction.' : 'Tell the agent what to do on this desktop…'}
        className="resize-y rounded border border-line bg-bg px-3 py-2" />
      <div className="flex items-center gap-2">
        <span className="text-xs text-muted">Ctrl+Enter to send</span>
        {running && <button type="button" onClick={stop} className="ml-auto rounded-md border border-danger px-3 py-1.5 text-sm text-danger">Stop</button>}
        <button type="submit" disabled={busy || running || !text.trim()} className={`${running ? '' : 'ml-auto '}rounded-md bg-ink px-3 py-1.5 text-sm text-bg disabled:opacity-40`}>
          {busy ? 'Starting…' : 'Send'}
        </button>
      </div>
    </form>
  );
}
