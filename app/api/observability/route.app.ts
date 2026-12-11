import { isAdmin, requireUser } from '@/lib/auth';
import { HttpError, route } from '@/lib/http';
import { observability } from '@/lib/observability';

export const runtime = 'nodejs';

/** ?days=30 (1-365); &team=1 for everyone's sessions (admins only). */
export const GET = route(async (req: Request) => {
  const me = await requireUser();
  const url = new URL(req.url);
  const days = Math.min(365, Math.max(1, Number(url.searchParams.get('days')) || 30));
  const team = url.searchParams.get('team') === '1';
  if (team && !isAdmin(me)) throw new HttpError(403, 'Only admins can see the whole team.');
  return Response.json(await observability(me, { days, team }));
});
