import { countUsers, isHttps, sessionCookie, setupOwner } from '@/lib/auth';
import { route } from '@/lib/http';

export const runtime = 'nodejs';

/** Whether this install still needs its owner (the sign-in page sends people to setup). */
export const GET = route(async () => Response.json({ needed: (await countUsers()) === 0 }));

export const POST = route(async (req: Request) => {
  const body = (await req.json().catch(() => null)) as { code?: unknown; name?: unknown; email?: unknown; password?: unknown } | null;
  const u = await setupOwner({ code: body?.code, name: body?.name, email: body?.email, password: body?.password });
  return new Response(null, { status: 204, headers: { 'set-cookie': await sessionCookie(u.id, u.version, isHttps(req)) } });
});
