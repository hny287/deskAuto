import { ownSession } from '@/lib/sessions';
import { HttpError, route } from '@/lib/http';
import { requireUser } from '@/lib/auth';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string; sid: string }> };

export const GET = route(async (_req: Request, { params }: Ctx) => {
  const { id, sid } = await params;
  const img = ownSession(id, (await requireUser()).id).screenshots.get(sid);
  if (!img) throw new HttpError(404, 'No such screenshot.');
  return new Response(new Uint8Array(img), { headers: { 'content-type': 'image/png', 'cache-control': 'private, max-age=3600' } });
});
