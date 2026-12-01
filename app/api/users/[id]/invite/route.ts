import { reinvite, requireAdmin } from '@/lib/auth';
import { route } from '@/lib/http';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

/** A fresh sign-in link for someone who has not set a password yet. */
export const POST = route(async (req: Request, { params }: Ctx) => {
  await requireAdmin();
  return Response.json({ link: `${new URL(req.url).origin}/invite/${await reinvite((await params).id)}` });
});
