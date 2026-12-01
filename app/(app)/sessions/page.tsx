'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { StatusBadge } from '@/components/desk/status';
import { PageHeader } from '@/components/desk/top-bar';
import { useSessions } from '@/components/desk/use-sessions';
import { api, type PastSession } from '@/lib/client';
import type { SessionStatus } from '@/lib/types';

type Row = { id: string; title: string; task: string; status: SessionStatus; steps: number; profile: string | null; started?: string; ended?: string | null; open: boolean };
const ANY = 'any';
const when = (t?: string | null) => (t ? new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

export default function SessionsPage() {
  const { sessions } = useSessions(5000);
  const [past, setPast] = useState<PastSession[] | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState(ANY);
  const [profile, setProfile] = useState(ANY);
  useEffect(() => { api<PastSession[]>('/api/sessions?closed=1').then(setPast, () => setPast([])); }, []);

  const rows: Row[] = useMemo(() => [
    ...(sessions ?? []).map((s) => ({ id: s.id, title: s.title, task: s.current ?? '', status: s.pending.length ? 'waiting_for_user' as const : s.status, steps: s.steps, profile: s.profile, started: s.runStartedAt ? new Date(s.runStartedAt).toISOString() : undefined, ended: null, open: true })),
    ...(past ?? []).map((r) => ({ id: r.sessionId, title: r.title, task: r.goal ?? '', status: r.status, steps: r.steps, profile: r.profile, started: r.createdAt, ended: r.closedAt, open: false })),
  ], [sessions, past]);
  const profiles = [...new Set(rows.map((r) => r.profile ?? 'throwaway'))].sort();
  const shown = rows.filter((r) =>
    (!q || `${r.title} ${r.task}`.toLowerCase().includes(q.toLowerCase()))
    && (status === ANY || (status === 'open' ? r.open : r.status === status))
    && (profile === ANY || (r.profile ?? 'throwaway') === profile));

  return (
    <main className="mx-auto flex max-w-[1320px] flex-col gap-4 px-4 py-6 md:px-7">
      <PageHeader title="Sessions" description="Every session, open or closed. Step logs, notebooks and memory are kept." />
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-72 flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search titles and tasks" aria-label="Search sessions" className="h-10 pl-9" />
        </div>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="h-10 w-44" aria-label="Status"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>Any status</SelectItem>
            <SelectItem value="open">Open now</SelectItem>
            <SelectItem value="idle">Finished</SelectItem>
            <SelectItem value="stopped">Stopped</SelectItem>
            <SelectItem value="error">Failed</SelectItem>
          </SelectContent>
        </Select>
        <Select value={profile} onValueChange={setProfile}>
          <SelectTrigger className="h-10 w-44" aria-label="Profile"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>Any profile</SelectItem>
            {profiles.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="overflow-hidden rounded-2xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="pl-4">Session</TableHead><TableHead>Status</TableHead><TableHead>Steps</TableHead>
              <TableHead>Profile</TableHead><TableHead>Started</TableHead><TableHead>Ended</TableHead><TableHead className="pr-4"><span className="sr-only">Open</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {!past || !sessions ? (
              [0, 1, 2].map((i) => <TableRow key={i}><TableCell colSpan={7}><Skeleton className="h-8" /></TableCell></TableRow>)
            ) : shown.length ? shown.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="max-w-[420px] pl-4">
                  <Link href={`/s/${r.id}`} className="font-semibold hover:underline">{r.title}</Link>
                  <span className="block truncate text-[13px] text-muted-foreground">{r.task}</span>
                </TableCell>
                <TableCell><StatusBadge status={r.status} closed={!r.open} /></TableCell>
                <TableCell className="font-mono">{r.steps}</TableCell>
                <TableCell className="font-mono text-muted-foreground">{r.profile ?? 'throwaway'}</TableCell>
                <TableCell className="text-[13px] text-muted-foreground">{when(r.started)}</TableCell>
                <TableCell className="text-[13px] text-muted-foreground">{r.open ? '—' : when(r.ended)}</TableCell>
                <TableCell className="pr-4 text-right"><Button size="sm" variant="outline" asChild><Link href={`/s/${r.id}`}>{r.open ? 'Watch' : 'Open'}</Link></Button></TableCell>
              </TableRow>
            )) : (
              <TableRow><TableCell colSpan={7} className="py-10 text-center text-muted-foreground">No sessions match.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </main>
  );
}
