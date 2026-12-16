import { HttpError, route } from '@/lib/http';
import { requireUser } from '@/lib/auth';

export const runtime = 'nodejs';

type Relay = { requestShare(userId: string): Promise<string> };

/** "Use my Chrome": ask your browser to share its current tab. Only Allow in Chrome shares it (up to 60 s). */
export const POST = route(async () => {
  const user = await requireUser();
  const relay = (globalThis as { __ext?: Relay }).__ext;
  if (!relay) throw new HttpError(404, 'The DeskAuto extension is not connected');
  try {
    return Response.json({ id: `ext:${await relay.requestShare(user.id)}` });
  } catch (e) {
    const err = e as { status?: number; message: string };
    throw new HttpError(err.status ?? 500, err.message);
  }
});
