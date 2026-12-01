import { answer } from '@/lib/approvals';
import { HttpError, route } from '@/lib/http';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

/** Answer an ask_user question ({ answer }) or a write-tool approval ({ allow }). */
export const POST = route(async (req: Request, { params }: Ctx) => {
  const body = (await req.json().catch(() => null)) as { allow?: unknown; answer?: unknown } | null;
  if (!body || (typeof body.allow !== 'boolean' && typeof body.answer !== 'string')) throw new HttpError(400, 'Send { answer } or { allow }.');
  if (!answer((await params).id, body)) throw new HttpError(404, 'Nothing is waiting for that answer anymore.');
  return new Response(null, { status: 204 });
});
