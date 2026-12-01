import { changePassword, isHttps, requireUser, sessionCookie } from '@/lib/auth';
import { route } from '@/lib/http';

export const runtime = 'nodejs';

/** Change your password. Other devices are signed out; this one gets a fresh cookie. */
export const POST = route(async (req: Request) => {
  const body = (await req.json().catch(() => null)) as { current?: unknown; next?: unknown } | null;
  const me = await requireUser();
  const version = await changePassword(me, body?.current, body?.next);
  return new Response(null, { status: 204, headers: { 'set-cookie': await sessionCookie(me.id, version, isHttps(req)) } });
});
