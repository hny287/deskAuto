import { createSession, getSession, view } from '@/lib/sessions';
import { loadEvents, loadRun } from '@/lib/persist';
import { HttpError, route } from '@/lib/http';
import { requireUser } from '@/lib/auth';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

/** Reopen a closed session: a fresh desktop on the same profile, same memory thread, notebook and step log. */
export const POST = route(async (_req: Request, { params }: Ctx) => {
  const id = (await params).id;
  if (getSession(id)) throw new HttpError(409, 'This session is already open.');
  const me = await requireUser();
  const r = await loadRun(id);
  if (!r || r.userId !== me.id) throw new HttpError(404, 'No such session.');
  const s = await createSession(
    { userId: me.id, title: r.title, profile: r.profile ?? undefined, presetId: r.presetId ?? undefined, modelConfigId: r.modelConfigId ?? undefined,
      integrationIds: r.integrationIds ?? undefined, autonomy: r.autonomy ?? undefined, kind: r.kind, browserId: r.browserId ?? undefined, desktopId: r.desktopId ?? undefined, skills: r.skills ?? undefined },
    { id, history: await loadEvents(id), reason: 'reopened' },
  );
  return Response.json(await view(s), { status: 201 });
});
