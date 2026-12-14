import { deleteSkill, saveSkill } from '@/lib/skills';
import { route } from '@/lib/http';
import { requireUser } from '@/lib/auth';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

/** Edit a team skill: its author or an admin. */
export const PATCH = route(async (req: Request, { params }: Ctx) => {
  const me = await requireUser();
  return Response.json(await saveSkill(me, await req.json().catch(() => ({})), (await params).id));
});

export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  await deleteSkill(await requireUser(), (await params).id);
  return new Response(null, { status: 204 });
});
