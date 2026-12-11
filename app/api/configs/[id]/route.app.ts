import { deleteConfig, saveConfig, viewConfig, type ConfigInput } from '@/lib/providers/configs';
import { HttpError, route } from '@/lib/http';
import { requireAdmin } from '@/lib/auth';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route(async (req: Request, { params }: Ctx) => {
  await requireAdmin();
  const body = (await req.json().catch(() => null)) as ConfigInput | null;
  if (!body || typeof body.provider !== 'string' || typeof body.model !== 'string') throw new HttpError(400, 'provider and model are required.');
  return Response.json(viewConfig(await saveConfig({ ...body, id: (await params).id })));
});

export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  await requireAdmin();
  await deleteConfig((await params).id);
  return new Response(null, { status: 204 });
});
