import { isAdmin, requireUser } from '@/lib/auth';
import { HttpError, route } from '@/lib/http';
import { sessionTrace } from '@/lib/observability';
import { loadRun } from '@/lib/persist';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

/** One session's trace and agent stats. Your own sessions; admins see anyone's. */
export const GET = route(async (_req: Request, { params }: Ctx) => {
  const me = await requireUser();
  const id = (await params).id;
  const r = await loadRun(id);
  if (!r || (r.userId !== me.id && !isAdmin(me))) throw new HttpError(404, 'No such session.');
  return Response.json({ sessionId: id, title: r.title, ...(await sessionTrace(id)) });
});
