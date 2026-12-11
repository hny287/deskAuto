import { invite, listUsers, requireAdmin, requireUser } from '@/lib/auth';
import { route } from '@/lib/http';

export const runtime = 'nodejs';

export const GET = route(async () => (await requireUser(), Response.json(await listUsers())));

/** Add a person; the response carries their one-time sign-in link to send them. */
export const POST = route(async (req: Request) => {
  const me = await requireAdmin();
  const body = (await req.json().catch(() => null)) as { name?: unknown; email?: unknown; role?: unknown } | null;
  const { user, token } = await invite(me, { name: body?.name, email: body?.email, role: body?.role });
  return Response.json({ user, link: `${new URL(req.url).origin}/invite/${token}` }, { status: 201 });
});
