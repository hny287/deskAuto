import { getSession, ownSession } from '@/lib/sessions';
import { HttpError, route } from '@/lib/http';
import { requireUser } from '@/lib/auth';
import { loadFrame } from '@/lib/frames';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string; sid: string }> };

/** A step's picture: from the live session, else kept for its replay (lib/frames), always the person's own. */
export const GET = route(async (_req: Request, { params }: Ctx) => {
  const { id, sid } = await params;
  const me = await requireUser();
  const img = getSession(id) ? ownSession(id, me.id).screenshots.get(sid) ?? await loadFrame(id, sid, me.id) : await loadFrame(id, sid, me.id);
  if (!img) throw new HttpError(404, 'No such screenshot.');
  const type = img[0] === 0xff && img[1] === 0xd8 ? 'image/jpeg' : 'image/png';
  return new Response(new Uint8Array(img), { headers: { 'content-type': type, 'cache-control': 'private, max-age=86400' } });
});
