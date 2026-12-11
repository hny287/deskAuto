import { deleteSecret, setSecretNote } from '@/lib/secrets';
import { HttpError, route } from '@/lib/http';
import { requireUser } from '@/lib/auth';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ name: string }> };

export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  await deleteSecret((await requireUser()).id, (await params).name);
  return new Response(null, { status: 204 });
});

export const PATCH = route(async (req: Request, { params }: Ctx) => {
  const body = (await req.json().catch(() => null)) as { note?: unknown } | null;
  if (typeof body?.note !== 'string' || body.note.length > 500) throw new HttpError(400, 'note must be text (up to 500 characters).');
  await setSecretNote((await requireUser()).id, (await params).name, body.note);
  return new Response(null, { status: 204 });
});
