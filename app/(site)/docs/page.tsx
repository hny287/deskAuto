import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { DOCS } from '@/components/site/docs-content';

export const metadata: Metadata = { title: 'Docs · Desk auto', description: 'How Desk auto works: install, configuration, desktops, browser runs, models, integrations, memory, observability and more.' };

export default function DocsIndex() {
  return (
    <>
      <p className="font-mono text-xs uppercase tracking-widest text-primary">Docs</p>
      <h1 className="mt-3 text-4xl font-bold">How Desk auto works</h1>
      <p className="mt-4 text-lg text-muted-foreground">Install it, configure it, and know what the agent can and cannot do.</p>
      <div className="mt-10 grid gap-3 sm:grid-cols-2">
        {DOCS.map((d) => (
          <Link key={d.slug} href={`/docs/${d.slug}`} className="group rounded-2xl border bg-card p-5 transition-colors hover:border-primary/50">
            <span className="flex items-center gap-2 font-display text-lg font-semibold">{d.title}<ArrowRight className="ml-auto size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" /></span>
            <span className="mt-1 block text-sm text-muted-foreground">{d.summary}</span>
          </Link>
        ))}
      </div>
    </>
  );
}
