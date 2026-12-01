'use client';
import { useState } from 'react';

async function send(callId: string, body: object) {
  const res = await fetch(`/api/approvals/${encodeURIComponent(callId)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Could not send the answer.');
}

export function AskCard({ callId, question, choices, done }: { callId: string; question: string; choices?: string[]; done: boolean }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const reply = (answer: string) => send(callId, { answer }).catch((e) => setError(e.message));
  return (
    <div className="grid gap-2 rounded-md border-2 border-human bg-human/10 p-2">
      <span className="text-xs font-semibold uppercase tracking-wide text-human">{done ? 'Answered' : 'The agent needs you'}</span>
      <p className="whitespace-pre-wrap">{question}</p>
      {!done && (choices?.length ? (
        <div className="flex flex-wrap gap-2">{choices.map((c) => <button key={c} type="button" onClick={() => reply(c)} className="rounded-md border border-human px-2 py-1 text-sm">{c}</button>)}</div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (value.trim()) reply(value.trim()); }} className="flex gap-2">
          <input id={`answer-${callId}`} value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" aria-label="Your answer"
            className="min-w-0 flex-1 rounded border border-line bg-bg px-2 py-1" />
          <button className="rounded-md bg-human px-3 py-1 text-sm text-bg">Answer</button>
        </form>
      ))}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}

export function ApprovalCard({ callId, name, args, done }: { callId: string; name: string; args: unknown; done: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const decide = (allow: boolean) => send(callId, { allow }).catch((e) => setError(e.message));
  return (
    <div className="grid gap-2 rounded-md border-2 border-human bg-human/10 p-2">
      <span className="text-xs font-semibold uppercase tracking-wide text-human">{done ? 'Decided' : 'Approve this action?'}</span>
      <span className="font-mono text-xs">{name}</span>
      <pre className="max-h-32 overflow-auto rounded bg-bg p-2 font-mono text-[11px]">{JSON.stringify(args, null, 2)}</pre>
      {!done && (
        <div className="flex gap-2">
          <button type="button" onClick={() => decide(true)} className="rounded-md bg-human px-3 py-1 text-sm text-bg">Allow</button>
          <button type="button" onClick={() => decide(false)} className="rounded-md border border-line px-3 py-1 text-sm">Deny</button>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </div>
  );
}
