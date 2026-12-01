import { deleteProfile, setProfileNotes } from '@/lib/profiles';
import { HttpError, route } from '@/lib/http';
import { requireUser } from '@/lib/auth';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ name: string }> };

export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  await deleteProfile((await requireUser()).id, (await params).name);
  return new Response(null, { status: 204 });
});

export const PATCH = route(async (req: Request, { params }: Ctx) => {
  const body = (await req.json().catch(() => null)) as { notes?: unknown } | null;
  if (typeof body?.notes !== 'string' || body.notes.length > 2000) throw new HttpError(400, 'notes must be text (up to 2,000 characters).');
  await setProfileNotes((await requireUser()).id, (await params).name, body.notes);
  return new Response(null, { status: 204 });
});
