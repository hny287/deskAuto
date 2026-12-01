import { listSecretNames, putSecret } from '@/lib/secrets';
import { HttpError, route } from '@/lib/http';

export const runtime = 'nodejs';

/** Names only; values never leave the server. */
export const GET = route(async () => Response.json(await listSecretNames()));

export const PUT = route(async (req: Request) => {
  const body = (await req.json().catch(() => null)) as { name?: unknown; value?: unknown } | null;
  if (typeof body?.name !== 'string' || typeof body.value !== 'string') throw new HttpError(400, 'Send { name, value }.');
  await putSecret(body.name, body.value);
  return new Response(null, { status: 204 });
});
