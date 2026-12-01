'use client';
import { useEffect, useState } from 'react';
import { renderTemplate, templateVars } from '@/lib/templates';
import type { Template } from '@/lib/types';

export function Composer({ sessionId, running, onError }: { sessionId: string; running: boolean; onError: (m: string) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [picked, setPicked] = useState<Template | null>(null);
  const [vars, setVars] = useState<Record<string, string>>({});

  useEffect(() => { fetch('/api/prompts').then((r) => r.json()).then((d) => setTemplates(d.templates ?? []), () => {}); }, []);

  async function send(task: string) {
    if (!task.trim()) return;
    setBusy(true);
    const res = await fetch(`/api/sessions/${sessionId}/messages`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: task }) });
    setBusy(false);
    if (res.ok) { setText(''); setPicked(null); setVars({}); }
    else onError((await res.json().catch(() => ({}))).error ?? 'Could not start the run.');
  }

  function useTemplate() {
    if (!picked) return;
    try { setText(renderTemplate(picked.body, vars)); setPicked(null); setVars({}); } catch (e) { onError((e as Error).message); }
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); send(text); }} className="grid gap-2 rounded-md border border-line bg-surface p-2">
      {picked && (
        <div className="grid gap-2 rounded border border-accent p-2 text-sm">
          <span className="font-mono text-xs text-muted">{picked.body}</span>
          {templateVars(picked.body).map((v) => (
            <label key={v} className="flex items-center gap-2"><span className="w-24 text-muted">{v}</span>
              <input id={`var-${v}`} value={vars[v] ?? ''} onChange={(e) => setVars((x) => ({ ...x, [v]: e.target.value }))} className="min-w-0 flex-1 rounded border border-line bg-bg px-2 py-1" /></label>
          ))}
          <div className="flex gap-2">
            <button type="button" onClick={useTemplate} className="rounded-md bg-accent px-3 py-1 text-bg">Fill in task</button>
            <button type="button" onClick={() => setPicked(null)} className="rounded-md border border-line px-3 py-1">Cancel</button>
          </div>
        </div>
      )}
      <label htmlFor="task" className="sr-only">Task for the agent</label>
      <textarea id="task" value={text} onChange={(e) => setText(e.target.value)} rows={2}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(text); } }}
        placeholder={running ? 'The agent is working. Stop it to send a new instruction.' : 'Tell the agent what to do on this desktop…'}
        className="resize-y rounded border border-line bg-bg px-3 py-2" />
      <div className="flex items-center gap-2">
        {templates.length > 0 && (
          <select aria-label="Use a template" value="" onChange={(e) => { const t = templates.find((x) => x.id === e.target.value); if (t) { setPicked(t); setVars({}); } }}
            className="rounded border border-line bg-bg px-2 py-1 text-sm">
            <option value="">Template…</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        )}
        <span className="text-xs text-muted">Ctrl+Enter to send</span>
        {running && <button type="button" onClick={() => fetch(`/api/sessions/${sessionId}/stop`, { method: 'POST' })} className="ml-auto rounded-md border border-danger px-3 py-1.5 text-sm text-danger">Stop</button>}
        <button type="submit" disabled={busy || running || !text.trim()} className={`${running ? '' : 'ml-auto '}rounded-md bg-ink px-3 py-1.5 text-sm text-bg disabled:opacity-40`}>
          {busy ? 'Starting…' : 'Send'}
        </button>
      </div>
    </form>
  );
}
