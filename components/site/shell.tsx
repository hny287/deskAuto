import Link from 'next/link';
import { ArrowRight, Menu } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NavLinks, ThemeToggle } from './nav';
import { CopyButton } from './copy-button';
import { AuroraBand, ShardsBackground, Spot } from './bits';

/** The public site: what DeskAuto is, how it works, how to run it. Signed-out visitors see it at "/". */
/** The static copy on GitHub Pages has no app behind it: no Sign in there. */
const HAS_APP = !process.env.NEXT_PUBLIC_SITE_STATIC;

export const NAV: [string, string][] = [
  ['/product', 'Product'], ['/#tour', 'Tour'], ['/use-cases', 'Use cases'], ['/works-with', 'Integrations'],
  ['/chrome-extension', 'Chrome extension'], ['/docs', 'Docs'], ['/benchmarks', 'Benchmarks'], ['/security', 'Security'], ['/faq', 'FAQ'],
];

export const Wordmark = ({ className = '' }: { className?: string }) => (
  <span className={`font-display text-[22px] font-extrabold tracking-tight ${className}`}>Desk<span className="text-primary">Auto</span></span>
);

export function SiteShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative isolate min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground">Skip to content</a>
      <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-8 px-6">
          <Link href="/" aria-label="DeskAuto home"><Wordmark /></Link>
          <NavLinks links={NAV} className="hidden h-full flex-1 gap-6 text-sm lg:flex"
            item="flex items-center border-b-2 border-transparent text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-foreground" />
          <div className="ml-auto flex items-center gap-1 lg:ml-0">
            <ThemeToggle />
            {HAS_APP ? <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex"><Link href="/login">Sign in</Link></Button>
              : <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex"><a href="https://github.com/hny287/deskAuto" target="_blank" rel="noopener noreferrer">GitHub</a></Button>}
            <Button asChild size="sm"><Link href="/get-started">Get started <ArrowRight /></Link></Button>
          </div>
          {/* ponytail: native <details> menu on small screens, no JS */}
          <details className="relative lg:hidden">
            <summary className="grid size-10 cursor-pointer list-none place-items-center" aria-label="Menu"><Menu className="size-5" /></summary>
            <nav aria-label="Mobile" className="absolute right-0 top-11 grid w-52 overflow-hidden rounded-xl border bg-card shadow-lg">
              {NAV.map(([href, label]) => <Link key={href} href={href} className="px-4 py-3 text-sm hover:bg-muted">{label}</Link>)}
              {HAS_APP ? <Link href="/login" className="border-t px-4 py-3 text-sm hover:bg-muted">Sign in</Link>
                : <a href="https://github.com/hny287/deskAuto" className="border-t px-4 py-3 text-sm hover:bg-muted">GitHub</a>}
              <Link href="/get-started" className="px-4 py-3 text-sm font-semibold text-primary hover:bg-muted">Get started</Link>
            </nav>
          </details>
        </div>
      </header>

      <main id="main">{children}</main>

      <footer className="relative isolate overflow-hidden border-t bg-card">
        <AuroraBand className="opacity-90 [mask-image:linear-gradient(to_bottom,black_35%,transparent)]" />
        <div className="mx-auto max-w-7xl px-6 py-14">
          <div className="flex flex-wrap items-center justify-between gap-6">
            <p className="font-display text-3xl font-bold tracking-tight">Give the agent a computer.</p>
            <Button asChild size="lg"><Link href="/get-started">Get started <ArrowRight /></Link></Button>
          </div>
          <div className="mt-12 flex flex-wrap justify-between gap-4 border-t pt-6 text-sm text-muted-foreground">
            <span className="flex flex-wrap items-center gap-3"><Wordmark className="text-base text-foreground" /> Agents with their own computers · open source (GPL-3.0) · self-hosted</span>
            <nav aria-label="Footer" className="flex flex-wrap gap-6">
              {NAV.map(([href, label]) => <Link key={href} href={href} className="hover:text-foreground">{label}</Link>)}
              <a href="https://github.com/hny287/deskAuto" target="_blank" rel="noopener noreferrer" className="hover:text-foreground">GitHub</a>
              {HAS_APP && <Link href="/login" className="hover:text-foreground">Sign in</Link>}
            </nav>
          </div>
        </div>
      </footer>
    </div>
  );
}

/** A page's opening band. */
export function PageHead({ eyebrow, title, children }: { eyebrow: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="relative isolate overflow-hidden border-b">
      <ShardsBackground />
      <section className="mx-auto max-w-7xl px-6 pb-16 pt-20">
        <p className="font-mono text-xs uppercase tracking-widest text-primary">{eyebrow}</p>
        <h1 className="mt-4 max-w-4xl text-5xl font-bold leading-[1.05] md:text-6xl">{title}</h1>
        {children && <div className="mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground">{children}</div>}
      </section>
    </div>
  );
}

export function Section({ id, eyebrow, title, intro, children }: { id?: string; eyebrow?: string; title: string; intro?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-16 border-t">
      <div className="mx-auto max-w-7xl px-6 py-20">
        {eyebrow && <p className="font-mono text-xs uppercase tracking-widest text-primary">{eyebrow}</p>}
        <h2 className="mt-3 max-w-3xl text-4xl font-bold leading-tight">{title}</h2>
        {intro && <div className="mt-4 max-w-2xl text-lg leading-relaxed text-muted-foreground">{intro}</div>}
        <div className="mt-10">{children}</div>
      </div>
    </section>
  );
}

/** A grid of solid cards: [title, body], optionally with an icon. */
export function Tiles({ items, cols = 'sm:grid-cols-2 lg:grid-cols-3' }: { items: [string, React.ReactNode, React.ReactNode?][]; cols?: string }) {
  return (
    <div className={`grid gap-3 ${cols}`}>
      {items.map(([t, d, icon]) => (
        <Spot key={t}>
          {icon && <div className="mb-4 grid size-10 place-items-center rounded-xl bg-primary/12 text-primary [&_svg]:size-5">{icon}</div>}
          <h3 className="font-display text-xl font-semibold">{t}</h3>
          <div className="mt-2 text-sm leading-relaxed text-muted-foreground">{d}</div>
        </Spot>
      ))}
    </div>
  );
}

export function Code({ children }: { children: string }) {
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-xl border bg-background p-5 pr-24 font-mono text-sm leading-relaxed whitespace-pre-wrap break-words"><code>{children}</code></pre>
      <CopyButton text={children} />
    </div>
  );
}
