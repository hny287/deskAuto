'use client';
import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" onClick={() => navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); })}
      className="absolute right-3 top-3 flex items-center gap-1.5 rounded-full border bg-card px-3 py-1 text-xs text-muted-foreground hover:text-foreground" aria-label="Copy">
      {done ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}{done ? 'Copied' : 'Copy'}
    </button>
  );
}
