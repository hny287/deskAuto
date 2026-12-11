import { listConfigs, saveConfig, viewConfig, type ConfigInput } from '@/lib/providers/configs';
import { HttpError, route } from '@/lib/http';
import { requireAdmin, requireUser } from '@/lib/auth';

export const runtime = 'nodejs';

export const GET = route(async () => (await requireUser(), Response.json((await listConfigs()).map(viewConfig))));

export const POST = route(async (req: Request) => {
  await requireAdmin();
  const body = (await req.json().catch(() => null)) as ConfigInput | null;
  if (!body || typeof body.provider !== 'string' || typeof body.model !== 'string') throw new HttpError(400, 'provider and model are required.');
  return Response.json(viewConfig(await saveConfig({ ...body, id: undefined })), { status: 201 });
});
