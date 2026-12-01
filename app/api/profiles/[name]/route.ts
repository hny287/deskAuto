import { deleteProfile } from '@/lib/profiles';
import { route } from '@/lib/http';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ name: string }> };

export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  await deleteProfile((await params).name);
  return new Response(null, { status: 204 });
});
