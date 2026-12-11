import { acceptInvite, inviteFor, isHttps, sessionCookie } from '@/lib/auth';
import { HttpError, route } from '@/lib/http';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ token: string }> };

/** Who the link is for (to greet them), if it is still valid. */
export const GET = route(async (_req: Request, { params }: Ctx) => {
  const who = await inviteFor((await params).token);
  if (!who) throw new HttpError(410, 'This link has expired or was already used. Ask an admin for a new one.');
  return Response.json({ name: who.name, email: who.email });
});

/** Choose a password and sign in. */
export const POST = route(async (req: Request, { params }: Ctx) => {
  const body = (await req.json().catch(() => null)) as { password?: unknown } | null;
  const u = await acceptInvite((await params).token, body?.password);
  return new Response(null, { status: 204, headers: { 'set-cookie': await sessionCookie(u.id, u.version, isHttps(req)) } });
});
