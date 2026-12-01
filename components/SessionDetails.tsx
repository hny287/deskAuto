'use client';
import { useEffect, useState } from 'react';

/** Session instructions (used from the agent's next step) and a preview of exactly what the agent gets. */
export function SessionDetails({ sessionId, instructions }: { sessionId: string; instructions: string }) {
  const [draft, setDraft] = useState(instructions);
  const [saved, setSaved] = useState(false);
  const [preview, setPreview] = useState<{ system: string; tools: string[]; preset: string | null; note?: string } | null>(null);
  useEffect(() => { setDraft(instructions); setPreview(null); }, [sessionId, instructions]);

  async function save() {
    const res = await fetch(`/api/sessions/${sessionId}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ instructions: draft }) });
    setSaved(res.ok);
  }

  return (
    <details className="rounded-md border border-line bg-surface p-2 text-sm">
      <summary className="cursor-pointer text-muted">Session instructions and prompt preview</summary>
      <div className="mt-2 grid gap-2">
        <textarea id="session-instructions" value={draft} onChange={(e) => { setDraft(e.target.value); setSaved(false); }} rows={3}
          placeholder="Extra instructions for this session only, e.g. 'Work through accounts A to M.'" className="rounded border border-line bg-bg px-2 py-1" />
        <div className="flex gap-2">
          <button type="button" onClick={save} className="rounded-md bg-ink px-3 py-1 text-bg">Save instructions</button>
          {saved && <span className="self-center text-xs text-muted">Saved. The agent uses them from its next step.</span>}
          <button type="button" onClick={async () => setPreview(await fetch(`/api/sessions/${sessionId}/prompt`).then((r) => r.json()))} className="ml-auto rounded-md border border-line px-3 py-1">Show what the agent gets</button>
        </div>
        {preview && (
          <div className="grid gap-2">
            <span className="text-xs text-muted">Preset: {preview.preset ?? 'none'} · {preview.tools.length} tools</span>
            {preview.note && <span className="text-xs text-human">{preview.note}</span>}
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded bg-bg p-2 font-mono text-[11px]">{preview.system}</pre>
            {preview.tools.length > 0 && <p className="font-mono text-[11px] text-muted">{preview.tools.join(' · ')}</p>}
          </div>
        )}
      </div>
    </details>
  );
}
