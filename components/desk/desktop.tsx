'use client';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

// Always say it explicitly: noVNC saves view_only in localStorage, so leaving it out keeps the last value.
const viewUrl = (url: string, control: boolean) => {
  const u = url.replace(/&view_only=[01]/g, '');
  return `${u}&view_only=${control ? 0 : 1}`;
};

/**
 * The live desktop (noVNC through the app's own port). View-only unless you take over;
 * noVNC reads that at load, so switching reloads the frame.
 */
/** noVNC's own side toolbar only adds clutter here; the frame is same-origin (proxied), so hide it. */
const hideToolbar = (e: React.SyntheticEvent<HTMLIFrameElement>) => {
  try {
    const d = e.currentTarget.contentDocument;
    if (d) d.head.appendChild(Object.assign(d.createElement('style'), { textContent: '#noVNC_control_bar_anchor{display:none!important}' }));
  } catch { /* not same-origin: leave it */ }
};

/** fit: as large as the window height allows, so controls around it stay on screen. */
export function Desktop({ url, title, control = false, interactive = true, fit = false, className, children }: {
  url: string; title: string; control?: boolean; interactive?: boolean; fit?: boolean; className?: string; children?: React.ReactNode;
}) {
  return (
    <div className={cn('relative overflow-hidden rounded-xl bg-muted', fit && 'mx-auto', className)}
      style={{ aspectRatio: '16 / 10', width: fit ? 'min(100%, calc((100vh - 290px) * 1.6))' : undefined }}>
      {url ? (
        <iframe key={String(control)} title={`Live desktop: ${title}`} src={viewUrl(url, control)} tabIndex={interactive ? 0 : -1} onLoad={hideToolbar}
          className={cn('absolute inset-0 size-full border-0', !interactive && 'pointer-events-none')} />
      ) : (
        <span className="absolute inset-0 grid place-items-center text-sm text-muted-foreground"><span className="flex items-center gap-2"><Spinner />Starting the desktop…</span></span>
      )}
      {control && <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-needs-you px-3 py-1 text-xs font-semibold text-background">You have control</span>}
      {children}
    </div>
  );
}
