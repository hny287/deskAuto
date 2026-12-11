import { startRun } from '@/lib/runs';
import { HttpError, route } from '@/lib/http';
import { requireUser } from '@/lib/auth';
import { ownSession } from '@/lib/sessions';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (req: Request, { params }: Ctx) => {
  const body = (await req.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!text) throw new HttpError(400, 'Write a task for the agent.');
  await startRun(ownSession((await params).id, (await requireUser()).id).id, text);
  return Response.json({ ok: true }, { status: 202 });
});
