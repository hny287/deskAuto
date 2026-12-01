import { requireUser, updateProfile } from '@/lib/auth';
import { route } from '@/lib/http';

export const runtime = 'nodejs';

export const GET = route(async () => Response.json(await requireUser()));

export const PATCH = route(async (req: Request) => {
  const body = (await req.json().catch(() => null)) as { name?: unknown; email?: unknown } | null;
  return Response.json(await updateProfile(await requireUser(), { name: body?.name, email: body?.email }));
});
