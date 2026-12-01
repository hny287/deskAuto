import { listSecrets, putSecret } from '@/lib/secrets';
import { HttpError, route } from '@/lib/http';
import { requireUser } from '@/lib/auth';

export const runtime = 'nodejs';

/** Names, notes and dates; values never leave the server. */
export const GET = route(async () => Response.json(await listSecrets((await requireUser()).id)));

export const PUT = route(async (req: Request) => {
  const body = (await req.json().catch(() => null)) as { name?: unknown; value?: unknown; note?: unknown } | null;
  if (typeof body?.name !== 'string' || typeof body.value !== 'string') throw new HttpError(400, 'Send { name, value }.');
  if (body.note !== undefined && (typeof body.note !== 'string' || body.note.length > 500)) throw new HttpError(400, 'note must be text (up to 500 characters).');
  await putSecret((await requireUser()).id, body.name, body.value, body.note as string | undefined);
  return new Response(null, { status: 204 });
});
