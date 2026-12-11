import { AuroraBand } from '@/components/site/bits';
/** The split screen for signing in, setup and invites: Desk auto on the left, the form on the right. */
export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-full lg:grid-cols-2">
      <section className="relative isolate hidden flex-col justify-between overflow-hidden border-r bg-card p-14 lg:flex">
        <AuroraBand className="opacity-70" />
        <span className="font-display text-[28px] font-extrabold tracking-tight">desk auto<span className="text-primary">.</span></span>
        <div aria-hidden className="grid grid-cols-3 gap-2.5">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span key={i} className={`aspect-[16/10] rounded-xl border-2 bg-muted ${i === 0 ? 'border-primary' : i === 4 ? 'border-needs-you' : 'border-transparent'}`} />
          ))}
        </div>
        <p className="max-w-lg font-display text-[34px] font-bold leading-tight tracking-tight">Agents with their own computers. Working while you do something else.</p>
      </section>
      <section className="grid place-items-center p-6">{children}</section>
    </div>
  );
}
