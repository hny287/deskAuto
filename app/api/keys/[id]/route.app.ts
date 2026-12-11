import { revokeKey } from '@/lib/api-keys';
import { route } from '@/lib/http';
import { requireUser } from '@/lib/auth';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  await revokeKey((await requireUser()).id, (await params).id);
  return new Response(null, { status: 204 });
});
