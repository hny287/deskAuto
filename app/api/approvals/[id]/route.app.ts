import { answer } from '@/lib/approvals';
import { HttpError, route } from '@/lib/http';
import { requireUser } from '@/lib/auth';
import { listSessions } from '@/lib/sessions';
import { summarize } from '@/lib/steps';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

/** Answer an ask_user question ({ answer }) or a write-tool approval ({ allow }). */
export const POST = route(async (req: Request, { params }: Ctx) => {
  const body = (await req.json().catch(() => null)) as { allow?: unknown; answer?: unknown } | null;
  if (!body || (typeof body.allow !== 'boolean' && typeof body.answer !== 'string')) throw new HttpError(400, 'Send { answer } or { allow }.');
  const id = (await params).id;
  const me = await requireUser();
  // Only the person whose agent is asking may answer.
  if (!listSessions(me.id).some((s) => summarize(s.events.since(0)).pending.some((p) => p.callId === id))) throw new HttpError(404, 'Nothing is waiting for that answer anymore.');
  if (!answer(id, body)) throw new HttpError(404, 'Nothing is waiting for that answer anymore.');
  return new Response(null, { status: 204 });
});
