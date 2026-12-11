'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

/** The docs sidebar: sticky on wide screens; the layout wraps it in a <details> menu on small ones. */
export function DocsNav({ docs }: { docs: { slug: string; title: string }[] }) {
  const path = usePathname() ?? '';
  const items = [{ href: '/docs', title: 'Overview' }, ...docs.map((d) => ({ href: `/docs/${d.slug}`, title: d.title }))];
  return (
    <nav aria-label="Docs" className="grid gap-0.5">
      {items.map((i) => (
        <Link key={i.href} href={i.href} aria-current={path === i.href ? 'page' : undefined}
          className={cn('rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground', path === i.href && 'bg-muted font-semibold text-foreground')}>
          {i.title}
        </Link>
      ))}
    </nav>
  );
}
