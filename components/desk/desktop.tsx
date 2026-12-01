'use client';
import { cn } from '@/lib/utils';

const viewUrl = (url: string, control: boolean) =>
  control ? url.replace('&view_only=1', '') : url.includes('view_only=1') ? url : `${url}&view_only=1`;

/**
 * The live desktop (noVNC through the app's own port). View-only unless you take over;
 * noVNC reads that at load, so switching reloads the frame.
 */
export function Desktop({ url, title, control = false, interactive = true, className, children }: {
  url: string; title: string; control?: boolean; interactive?: boolean; className?: string; children?: React.ReactNode;
}) {
  return (
    <div className={cn('relative overflow-hidden rounded-xl bg-muted', className)} style={{ aspectRatio: '16 / 10' }}>
      <iframe key={String(control)} title={`Live desktop: ${title}`} src={viewUrl(url, control)} tabIndex={interactive ? 0 : -1}
        className={cn('absolute inset-0 size-full border-0', !interactive && 'pointer-events-none')} />
      {control && <span className="pointer-events-none absolute right-3 top-3 rounded-full bg-needs-you px-3 py-1 text-xs font-semibold text-background">You have control</span>}
      {children}
    </div>
  );
}
