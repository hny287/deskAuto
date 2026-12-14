import { getSession } from '@/lib/sessions';
import { loadEvents, loadRun } from '@/lib/persist';
import { HttpError, route } from '@/lib/http';
import type { SessionEvent } from '@/lib/types';
import { requireUser } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/** Server-sent events for one session. Reconnects resume after Last-Event-ID. */
export const GET = route(async (req: Request, { params }: Ctx) => {
  const id = (await params).id;
  const me = await requireUser();
  const open = getSession(id);
  const s = open?.userId === me.id ? open : undefined;
  // A closed session: its stored step log, no live updates.
  const stored = s || open ? null : (await loadRun(id))?.userId === me.id ? await loadEvents(id) : null;
  if (!s && !stored) throw new HttpError(404, 'No such session.');
  const after = Number(req.headers.get('last-event-id') ?? new URL(req.url).searchParams.get('after') ?? 0) || 0;
  const enc = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(c) {
      const send = (e: SessionEvent) => c.enqueue(enc.encode(`id: ${e.seq}\ndata: ${JSON.stringify(e)}\n\n`));
      for (const e of s ? s.events.since(after) : stored!.filter((x) => x.seq > after)) send(e);
      const end = () => { cleanup(); try { c.close(); } catch { /* already closed */ } };
      if (!s) { // a closed session: its log so far, then end; the client reconnects (and gets it live if it was reopened)
        c.enqueue(enc.encode('retry: 5000\n\n'));
        cleanup = () => {};
        return end();
      }
      const off = s.events.subscribe(send);
      const beat = setInterval(() => c.enqueue(enc.encode(': keep-alive\n\n')), 15_000);
      // When this session closes (a browser task ends), end the stream: a reopened session is a new object with the
      // same id, and the client's reconnect (Last-Event-ID) picks it up live.
      const watch = setInterval(() => { if (getSession(id) !== s) end(); }, 1000);
      cleanup = () => { off(); clearInterval(beat); clearInterval(watch); };
      req.signal.addEventListener('abort', end);
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, {
    headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive' },
  });
});
