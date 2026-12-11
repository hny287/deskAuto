'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTheme } from 'next-themes';
import { Moon, Sun } from 'lucide-react';

/** Nav links with the current page marked (aria-current + underline). */
export function NavLinks({ links, className, item }: { links: [string, string][]; className?: string; item: string }) {
  const path = usePathname() ?? '';
  return (
    <nav aria-label="Main" className={className}>
      {links.map(([href, label]) => (
        <Link key={href} href={href} aria-current={path === href || path.startsWith(`${href}/`) ? 'page' : undefined} className={item}>{label}</Link>
      ))}
    </nav>
  );
}

/** Dark (8b, the default) / light (4) switch. The icon follows the html class, so nothing flashes before hydration. */
export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <button type="button" onClick={() => setTheme(resolvedTheme === 'light' ? 'dark' : 'light')} aria-label="Switch between light and dark theme"
      className="grid size-10 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground">
      <Sun className="size-[18px] [.light_&]:hidden" aria-hidden />
      <Moon className="hidden size-[18px] [.light_&]:block" aria-hidden />
    </button>
  );
}
