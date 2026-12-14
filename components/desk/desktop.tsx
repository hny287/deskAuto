'use client';
import { useEffect, useState } from 'react';
import { Globe } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

// Always say it explicitly: noVNC saves view_only in localStorage, so leaving it out keeps the last value.
// Set (not appended): an E2B stream URL may already carry its own view_only.
const viewUrl = (url: string, control: boolean) => {
  const u = new URL(url, 'http://same-site.invalid');
  u.searchParams.set('view_only', control ? '0' : '1');
  return url.startsWith('/') ? `${u.pathname}${u.search}` : u.toString(); // same as the server renders it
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

/** fill: as large as its container allows at 16:9 (the container sets container-type: size). */
export function Desktop({ url, title, control = false, interactive = true, fill = false, className, children }: {
  url: string; title: string; control?: boolean; interactive?: boolean; fill?: boolean; className?: string; children?: React.ReactNode;
}) {
  return (
    <div className={cn('relative overflow-hidden rounded-xl bg-muted', className)}
      style={{ aspectRatio: '16 / 9', width: fill ? 'min(100cqw, calc(100cqh * 16 / 9))' : undefined }}>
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

/**
 * The live view of a browser-only session: the page the agent is on, refreshed every 2 s (the previous frame
 * stays until the next one has loaded, so it never flickers), with the page's address above it.
 */
export function PageView({ sessionId, title, fill = false, viewport, liveUrl, control = false, className, children }: {
  sessionId: string; title: string; fill?: boolean; viewport?: { width: number; height: number } | null;
  /** the provider's own live view (Browserbase, Browser Use): embedded instead of the refreshed page image */
  liveUrl?: string | null; control?: boolean; className?: string; children?: React.ReactNode;
}) {
  const ratio = viewport ? viewport.width / viewport.height : 16 / 9;
  const [frame, setFrame] = useState<{ src: string; url: string } | null>(null);
  const [inChrome, setInChrome] = useState(false); // a Your Chrome session: no live view, the work is in the person's tab
  useEffect(() => {
    if (liveUrl) return; // the provider streams it
    let alive = true, timer = 0;
    let last = '';
    const tick = async () => {
      try {
        const r = await fetch(`/api/sessions/${sessionId}/page`, { cache: 'no-store' });
        if (r.headers.get('x-your-chrome')) { setInChrome(true); alive = false; return; } // stop polling
        if (r.ok && alive) {
          const src = URL.createObjectURL(await r.blob());
          setFrame({ src, url: decodeURI(r.headers.get('x-page-url') ?? '') });
          if (last) URL.revokeObjectURL(last);
          last = src;
        }
      } catch { /* the browser is starting or closing: keep the last frame */ }
      if (alive) timer = window.setTimeout(tick, 2000);
    };
    void tick();
    return () => { alive = false; clearTimeout(timer); if (last) URL.revokeObjectURL(last); };
  }, [sessionId, liveUrl]);
  return (
    <div className={cn('relative flex flex-col overflow-hidden rounded-xl border bg-card', className)}
      style={{ aspectRatio: `${ratio}`, width: fill ? `min(100cqw, calc((100cqh - 2rem) * ${ratio}))` : undefined }}>
      <div className="flex items-center gap-2 border-b bg-muted px-3 py-1.5 text-xs text-muted-foreground">
        <Globe className="size-3.5 shrink-0" /><span className="truncate font-mono">{liveUrl ? 'Live view' : inChrome ? 'Your Chrome' : frame?.url || 'Cloud browser'}</span>{control && <span className="ml-auto rounded-full bg-needs-you px-2 py-0.5 text-[11px] font-semibold text-background">You have control</span>}
      </div>
      <div className="relative min-h-0 flex-1 bg-background">
        {liveUrl ? (
          <iframe src={liveUrl} title={`Live browser: ${title}`} sandbox="allow-same-origin allow-scripts" allow="clipboard-read; clipboard-write"
            className={cn('absolute inset-0 size-full border-0', !control && 'pointer-events-none')} />
        ) : inChrome ? (
          <span className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-muted-foreground">Working in your own Chrome tab. Switch to that tab to watch it, or follow the steps here.</span>
        ) : frame ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img src={frame.src} alt={`The page the agent is on: ${title}`} className="absolute inset-0 size-full object-contain object-top" />
        ) : (
          <span className="absolute inset-0 grid place-items-center text-sm text-muted-foreground"><span className="flex items-center gap-2"><Spinner />Starting the cloud browser…</span></span>
        )}
      </div>
      {children}
    </div>
  );
}
