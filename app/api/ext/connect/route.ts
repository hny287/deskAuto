import { route } from '@/lib/http';
import { requireUser } from '@/lib/auth';
import { approveExtension } from '@/lib/ext-connect';

export const runtime = 'nodejs';

/** Approve the DeskAuto Chrome extension: a new "Chrome extension" key, returned to the extension's own redirect. */
export const POST = route(async (req: Request) => {
  const user = await requireUser();
  const body = (await req.json().catch(() => ({}))) as { redirect?: unknown; state?: unknown };
  return Response.json({ location: await approveExtension(user.id, body.redirect, body.state) });
});
