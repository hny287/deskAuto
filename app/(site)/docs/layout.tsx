import { Menu } from 'lucide-react';
import { DocsNav } from '@/components/site/docs-nav';
import { DOCS } from '@/components/site/docs-content';

export default function DocsLayout({ children }: { children: React.ReactNode }) {
  const docs = DOCS.map(({ slug, title }) => ({ slug, title }));
  return (
    <div className="mx-auto grid max-w-7xl gap-8 px-6 py-12 lg:grid-cols-[220px_1fr]">
      <aside>
        <div className="sticky top-20 hidden lg:block"><DocsNav docs={docs} /></div>
        <details className="rounded-xl border bg-card lg:hidden">
          <summary className="flex cursor-pointer list-none items-center gap-2 p-3 text-sm font-semibold"><Menu className="size-4" />Docs menu</summary>
          <div className="border-t p-2"><DocsNav docs={docs} /></div>
        </details>
      </aside>
      <article className="min-w-0 max-w-3xl">{children}</article>
    </div>
  );
}
