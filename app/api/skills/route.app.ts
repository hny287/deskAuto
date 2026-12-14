import { listSkills, saveSkill } from '@/lib/skills';
import { route } from '@/lib/http';
import { requireUser } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Every skill: built-ins first, then the team's. */
export const GET = route(async () => { await requireUser(); return Response.json(await listSkills()); });

/** A new team skill; anyone signed in may add one. */
export const POST = route(async (req: Request) => {
  const me = await requireUser();
  return Response.json(await saveSkill(me, await req.json().catch(() => ({}))), { status: 201 });
});
