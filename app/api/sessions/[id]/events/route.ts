import { getSession } from '@/lib/sessions';
import { HttpError, route } from '@/lib/http';
import type { SessionEvent } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/** Server-sent events for one session. Reconnects resume after Last-Event-ID. */
export const GET = route(async (req: Request, { params }: Ctx) => {
  const s = getSession((await params).id);
  if (!s) throw new HttpError(404, 'No such session.');
  const after = Number(req.headers.get('last-event-id') ?? new URL(req.url).searchParams.get('after') ?? 0) || 0;
  const enc = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(c) {
      const send = (e: SessionEvent) => c.enqueue(enc.encode(`id: ${e.seq}\ndata: ${JSON.stringify(e)}\n\n`));
      for (const e of s.events.since(after)) send(e);
      const off = s.events.subscribe(send);
      const beat = setInterval(() => c.enqueue(enc.encode(': keep-alive\n\n')), 15_000);
      cleanup = () => { off(); clearInterval(beat); };
      req.signal.addEventListener('abort', () => { cleanup(); try { c.close(); } catch {} });
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, {
    headers: { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive' },
  });
});
