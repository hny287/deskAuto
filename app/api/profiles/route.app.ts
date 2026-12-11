import { createProfile, listProfiles } from '@/lib/profiles';
import { HttpError, route } from '@/lib/http';
import { requireUser } from '@/lib/auth';

export const runtime = 'nodejs';

export const GET = route(async () => Response.json(await listProfiles((await requireUser()).id)));

export const POST = route(async (req: Request) => {
  const body = (await req.json().catch(() => null)) as { name?: unknown } | null;
  if (typeof body?.name !== 'string') throw new HttpError(400, 'Send { name }.');
  await createProfile((await requireUser()).id, body.name);
  return new Response(null, { status: 201 });
});
