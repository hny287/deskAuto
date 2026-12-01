import { createProfile, listProfiles } from '@/lib/profiles';
import { HttpError, route } from '@/lib/http';

export const runtime = 'nodejs';

export const GET = route(async () => Response.json(await listProfiles()));

export const POST = route(async (req: Request) => {
  const body = (await req.json().catch(() => null)) as { name?: unknown } | null;
  if (typeof body?.name !== 'string') throw new HttpError(400, 'Send { name }.');
  await createProfile(body.name);
  return new Response(null, { status: 201 });
});
