'use client';
/**
 * Session replay: a run's steps as a film of the tab, each picture with what the step did, what happened and where it
 * clicked (a ripple). The pictures are kept on the server for replay (lib/frames), so it works after the session ends.
 * Play/pause, 1×/2×/4×, step by step, a scrubber; keys: space, ←, →, Esc.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Clapperboard, Pause, Play, X } from 'lucide-react';
import type { SessionEvent } from '@/lib/types';
import { apiToken, apiUrl, authHeaders } from '@/lib/client';
import { cn } from '@/lib/utils';
import { did, feedRows, outcome, type Tool } from './steps';

export type ReplayFrame = { key: string; src: string; at: string; did: string; outcome?: { text: string; bad?: boolean } | null; pointer?: { x: number; y: number; vw: number; vh: number }; ask?: string };

/** The steps with pictures, as replay frames (ask: the person's request each step was working on). */
export function replayFrames(sessionId: string, steps: (Tool & { ask?: string })[]): ReplayFrame[] {
  return steps.filter((t) => t.result?.screenshotId).map((t) => ({
    key: t.key, src: apiUrl(`/api/sessions/${sessionId}/screenshots/${t.result!.screenshotId}`), at: t.result?.at ?? t.at,
    did: did(t), outcome: outcome(t), pointer: t.result?.pointer, ask: t.ask,
  }));
}

/** A picture fetched with the side panel's token when there is one (the dashboard uses its cookie). */
function useImage(src: string | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!src) return;
    if (!apiToken()) { setUrl(src); return; }
    let made: string | null = null, live = true;
    void fetch(src, { headers: authHeaders() }).then((r) => (r.ok ? r.blob() : null)).then((b) => { if (b && live) { made = URL.createObjectURL(b); setUrl(made); } }, () => {});
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [src]);
  return url;
}

const SPEEDS = [1, 2, 4];
export function Replay({ frames, onClose, title = 'Replay' }: { frames: ReplayFrame[]; onClose: () => void; title?: string }) {
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const f = frames[i];
  const url = useImage(f?.src);
  useImage(frames[i + 1]?.src); // the next picture, loading while this one shows
  const go = useCallback((n: number) => setI((cur) => Math.max(0, Math.min(frames.length - 1, cur + n))), [frames.length]);

  useEffect(() => {
    if (!playing) return;
    if (i >= frames.length - 1) { setPlaying(false); return; }
    const t = setTimeout(() => go(1), 1800 / speed);
    return () => clearTimeout(t);
  }, [playing, i, speed, frames.length, go]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') { setPlaying(false); go(1); }
      else if (e.key === 'ArrowLeft') { setPlaying(false); go(-1); }
      else if (e.key === ' ') { e.preventDefault(); setPlaying((p) => !p); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [go, onClose]);

  if (!f) return null;
  const at = new Date(f.at);
  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[60] flex flex-col bg-neutral-950 text-white">
      <div className="flex items-center gap-2 px-3 py-2 text-sm">
        <span className="font-medium">{title}</span>
        {f.ask && <span className="min-w-0 flex-1 truncate text-white/60">“{f.ask}”</span>}
        <button type="button" aria-label="Close the replay" onClick={onClose} className="ml-auto grid size-8 place-items-center rounded-lg hover:bg-white/10"><X className="size-4" /></button>
      </div>
      <div className="relative grid min-h-0 flex-1 place-items-center px-3">
        {url ? (
          <div className="relative max-h-full max-w-full">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={`The tab after: ${f.did}`} className="block max-h-[calc(100dvh-170px)] max-w-full rounded-md object-contain" />
            {f.pointer && (
              <span aria-hidden className="pointer-events-none absolute size-7 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary bg-primary/25 shadow-[0_0_0_6px_rgba(255,138,76,.18)]"
                style={{ left: `${(f.pointer.x / f.pointer.vw) * 100}%`, top: `${(f.pointer.y / f.pointer.vh) * 100}%` }} />
            )}
          </div>
        ) : <span className="text-sm text-white/60">Loading the picture…</span>}
      </div>
      <div className="grid gap-2 px-3 pt-2 pb-3">
        <div className="min-h-10 text-sm leading-5">
          <p className="font-medium">{f.did}</p>
          {f.outcome && <p className={cn('text-xs', f.outcome.bad ? 'text-red-300' : 'text-white/60')}>{f.outcome.text}</p>}
        </div>
        <input type="range" min={0} max={frames.length - 1} value={i} aria-label="Step" onChange={(e) => { setPlaying(false); setI(Number(e.target.value)); }} className="w-full accent-[var(--primary)]" />
        <div className="flex items-center gap-1 text-xs tabular-nums">
          <button type="button" aria-label="Previous step" onClick={() => { setPlaying(false); go(-1); }} className="grid size-8 place-items-center rounded-lg hover:bg-white/10"><ChevronLeft className="size-4" /></button>
          <button type="button" aria-label={playing ? 'Pause' : 'Play'} onClick={() => { if (i >= frames.length - 1) setI(0); setPlaying((p) => !p); }} className="grid size-9 place-items-center rounded-full bg-primary text-primary-foreground">{playing ? <Pause className="size-4" /> : <Play className="size-4" />}</button>
          <button type="button" aria-label="Next step" onClick={() => { setPlaying(false); go(1); }} className="grid size-8 place-items-center rounded-lg hover:bg-white/10"><ChevronRight className="size-4" /></button>
          <span className="ml-1 text-white/70">{i + 1} / {frames.length}</span>
          <span className="text-white/50">· {at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
          <button type="button" onClick={() => setSpeed((s) => SPEEDS[(SPEEDS.indexOf(s) + 1) % SPEEDS.length])} className="ml-auto rounded-md border border-white/20 px-2 py-1 hover:bg-white/10" aria-label="Speed">{speed}×</button>
        </div>
      </div>
    </div>
  );
}

/** The session's replay, from its step log: each step with a picture, with the request it was working on. */
export function ReplayButton({ sessionId, events, className }: { sessionId: string; events: SessionEvent[]; className?: string }) {
  const [open, setOpen] = useState(false);
  const frames = useMemo(() => {
    let ask: string | undefined;
    const steps: (Tool & { ask?: string })[] = [];
    for (const r of feedRows(events)) {
      if (r.kind === 'user') ask = r.text;
      if (r.kind === 'tool') steps.push({ ...r, ask });
    }
    return replayFrames(sessionId, steps);
  }, [sessionId, events]);
  if (frames.length < 2) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cn('inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm hover:bg-muted', className)}>
        <Clapperboard className="size-4" />Replay · {frames.length} steps
      </button>
      {open && <Replay frames={frames} onClose={() => setOpen(false)} />}
    </>
  );
}
