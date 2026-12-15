'use client';
import { createContext, useContext, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { Bell, LogOut, Moon, Plus, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { api } from '@/lib/client';
import { PendingCard } from './ask';
import { NewTaskDialog } from './new-task';
import { pendingCount, useSessions } from './use-sessions';

const NAV = [
  ['Mission', '/'], ['Sessions', '/sessions'], ['Prompts', '/prompts'], ['Skills', '/skills'], ['Models', '/models'], ['Integrations', '/integrations'],
  ['Memory', '/memory'], ['Vault', '/vault'], ['Profiles', '/profiles'], ['Observability', '/observability'], ['Team', '/team'], ['Docs', '/docs'],
] as const;

export type Me = { id: string; name: string; email: string; role: 'owner' | 'admin' | 'member' };
const MeContext = createContext<Me | null>(null);
/** The person signed in (null while loading). */
export const useMe = () => useContext(MeContext);
export const isAdmin = (me: Me | null) => me?.role === 'owner' || me?.role === 'admin';
const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

type NewTask = (defaults?: { task?: string; profile?: string }) => void;
const NewTaskContext = createContext<NewTask>(() => {});
/** Open the New task dialog from anywhere in the app. */
export const useNewTask = () => useContext(NewTaskContext);

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname() ?? '';
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => { api<Me>('/api/auth/me').then(setMe, () => router.replace('/login')); }, [router]);
  const { sessions, refresh } = useSessions();
  const { theme, setTheme } = useTheme();
  const [newTask, setNewTask] = useState<{ open: boolean; defaults?: { task?: string; profile?: string } }>({ open: false });
  const waiting = (sessions ?? []).flatMap((s) => s.pending.map((p) => ({ s, p })));
  const active = (href: string) => (href === '/' ? path === '/' || path.startsWith('/s/') : path.startsWith(href));

  return (
    <MeContext.Provider value={me}>
    <NewTaskContext.Provider value={(defaults) => setNewTask({ open: true, defaults })}>
      <div className="flex min-h-full flex-col">
        <header className="sticky top-0 z-40 border-b bg-background">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 md:px-7">
            <Link href="/" className="font-display text-[22px] font-extrabold tracking-tight">Desk<span className="text-primary">Auto</span></Link>
            <nav aria-label="Main" className="flex flex-wrap gap-0.5">
              {NAV.map(([label, href]) => (
                <Link key={href} href={href} aria-current={active(href) ? 'page' : undefined}
                  className={cn('rounded-full px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground', active(href) && 'bg-foreground text-background hover:text-background')}>
                  {label}
                </Link>
              ))}
            </nav>
            <div className="ml-auto flex items-center gap-2">
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" className={cn(waiting.length && 'border-needs-you/50 bg-needs-you/10 text-foreground hover:bg-needs-you/20')}>
                    <Bell className={cn(waiting.length && 'text-needs-you')} />Inbox
                    {waiting.length > 0 && <span className="font-bold text-needs-you">{pendingCount(sessions)}</span>}
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="grid max-h-[70vh] w-[420px] gap-3 overflow-y-auto">
                  <p className="font-display text-base font-semibold">Inbox</p>
                  {waiting.length ? waiting.map(({ s, p }) => (
                    <PendingCard key={p.callId} item={p} compact title={s.title} onDone={refresh} />
                  )) : <p className="text-sm text-muted-foreground">Nothing needs you. Agents land here only when they are truly blocked.</p>}
                </PopoverContent>
              </Popover>
              <Button onClick={() => setNewTask({ open: true })} className="font-display font-bold"><Plus />New task</Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" aria-label="Your account" className="font-semibold">{me ? initials(me.name) : ''}</Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuLabel className="grid"><span>{me?.name}</span><span className="text-xs font-normal text-muted-foreground">{me?.email}</span></DropdownMenuLabel>
                  <DropdownMenuItem asChild><Link href="/account">Your account</Link></DropdownMenuItem>
                  <DropdownMenuItem asChild><Link href="/team">Team</Link></DropdownMenuItem>
                  <DropdownMenuItem asChild><Link href="/account#chrome-extension">Chrome extension</Link></DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setTheme(theme === 'light' ? 'dark' : 'light')}>
                    {theme === 'light' ? <Moon /> : <Sun />}{theme === 'light' ? 'Dark theme' : 'Light theme'}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={async () => { await api('/api/auth/logout', { method: 'POST' }).catch(() => {}); router.replace('/login'); router.refresh(); }}>
                    <LogOut />Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>
        <div className="flex-1">{children}</div>
      </div>
      <NewTaskDialog open={newTask.open} defaults={newTask.defaults} onOpenChange={(open) => setNewTask((x) => ({ ...x, open }))} />
    </NewTaskContext.Provider>
    </MeContext.Provider>
  );
}

/** A page's title row: heading, a one-line explanation, and actions on the right. */
export function PageHeader({ title, description, children }: { title: React.ReactNode; description?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <h1 className="text-[26px] font-bold">{title}</h1>
      {description && <p className="text-muted-foreground">{description}</p>}
      {children && <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}
