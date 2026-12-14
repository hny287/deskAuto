import { getSession, killSession, ownSession, sessionKindForSkills, view } from '@/lib/sessions';
import { checkSessionSkills } from '@/lib/skills';
import { loadRun, updateRun } from '@/lib/persist';
import { isAutonomy } from '@/lib/autonomy';
import { HttpError, route } from '@/lib/http';
import { requireUser } from '@/lib/auth';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

/** One session: { open } while its desktop runs, else { closed } from the database. */
export const GET = route(async (_req: Request, { params }: Ctx) => {
  const id = (await params).id;
  const me = await requireUser();
  const s = getSession(id);
  if (s && s.userId === me.id) return Response.json({ open: await view(s) });
  const r = await loadRun(id);
  if (!r || r.userId !== me.id || s) throw new HttpError(404, 'No such session.');
  return Response.json({ closed: r });
});

export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  const s = ownSession((await params).id, (await requireUser()).id);
  await killSession(s.id);
  return new Response(null, { status: 204 });
});

/** Edit a session: its extra instructions, autonomy and attached skills (used from the next run on). */
export const PATCH = route(async (req: Request, { params }: Ctx) => {
  const s = ownSession((await params).id, (await requireUser()).id);
  const body = (await req.json().catch(() => null)) as { instructions?: unknown; autonomy?: unknown; skills?: unknown } | null;
  if (body?.skills !== undefined) {
    s.skills = await checkSessionSkills(body.skills, sessionKindForSkills(s), { dropUnknown: true });
    await updateRun(s.id, { skills: s.skills });
  }
  if (body?.autonomy !== undefined) {
    if (!isAutonomy(body.autonomy)) throw new HttpError(400, 'autonomy must be blocked, irreversible or often.');
    s.autonomy = body.autonomy;
    await updateRun(s.id, { autonomy: body.autonomy });
  }
  if (body?.instructions !== undefined) {
    if (typeof body.instructions !== 'string' || body.instructions.length > 20_000) throw new HttpError(400, 'instructions must be text (up to 20,000 characters).');
    s.instructions = body.instructions;
    await updateRun(s.id, { instructions: body.instructions });
  }
  return Response.json(await view(s));
});
