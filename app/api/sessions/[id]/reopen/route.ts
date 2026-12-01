import { createSession, getSession, view } from '@/lib/sessions';
import { loadEvents, loadRun } from '@/lib/persist';
import { HttpError, route } from '@/lib/http';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

/** Reopen a closed session: a fresh desktop on the same profile, same memory thread, notebook and step log. */
export const POST = route(async (_req: Request, { params }: Ctx) => {
  const id = (await params).id;
  if (getSession(id)) throw new HttpError(409, 'This session is already open.');
  const r = await loadRun(id);
  if (!r) throw new HttpError(404, 'No such session.');
  const s = await createSession(
    { title: r.title, profile: r.profile ?? undefined, presetId: r.presetId ?? undefined, modelConfigId: r.modelConfigId ?? undefined,
      integrationIds: r.integrationIds ?? undefined, autonomy: r.autonomy ?? undefined },
    { id, history: await loadEvents(id) },
  );
  return Response.json(await view(s), { status: 201 });
});
