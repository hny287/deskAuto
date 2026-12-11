import { createKey, listKeys } from '@/lib/api-keys';
import { route } from '@/lib/http';
import { requireUser } from '@/lib/auth';

export const runtime = 'nodejs';

/** Your API keys for MCP (never the keys themselves). */
export const GET = route(async () => Response.json(await listKeys((await requireUser()).id)));

/** A new key; the whole key is in this response only. */
export const POST = route(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as { name?: unknown };
  return Response.json(await createKey((await requireUser()).id, body.name), { status: 201 });
});
