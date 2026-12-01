import { deleteSecret } from '@/lib/secrets';
import { route } from '@/lib/http';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ name: string }> };

export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  await deleteSecret((await params).name);
  return new Response(null, { status: 204 });
});
