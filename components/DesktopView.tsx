'use client';
import type { SessionRow } from './SessionSidebar';

const withControl = (url: string, takeOver: boolean) =>
  takeOver ? url.replace('&view_only=1', '') : url.includes('view_only=1') ? url : `${url}&view_only=1`;

/**
 * One noVNC iframe per session, all kept mounted so switching never reconnects.
 * Take over flips view_only; noVNC reads it at load, so that one iframe reloads.
 */
export function DesktopView({ sessions, selected, takeOver }: { sessions: SessionRow[]; selected: string | null; takeOver: Record<string, boolean> }) {
  return (
    <div className="relative min-h-0 overflow-hidden rounded-md border border-line bg-sunk" style={{ aspectRatio: '16 / 10' }}>
      {sessions.map((s) => (
        <iframe key={s.id} title={`Desktop: ${s.title}`} src={withControl(s.streamUrl, !!takeOver[s.id])}
          hidden={s.id !== selected} className="absolute inset-0 size-full border-0" />
      ))}
      {!selected && <div className="grid size-full place-items-center p-6 text-center text-muted">Pick a session or start a new one to see its desktop here.</div>}
      {selected && takeOver[selected] && (
        <span className="pointer-events-none absolute right-2 top-2 rounded bg-human px-2 py-1 font-mono text-[11px] text-bg">You have control</span>
      )}
    </div>
  );
}
