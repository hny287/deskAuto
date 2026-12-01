import { isHttps, sessionCookie, signIn } from '@/lib/auth';
import { route } from '@/lib/http';

export const runtime = 'nodejs';

export const POST = route(async (req: Request) => {
  const body = (await req.json().catch(() => null)) as { email?: unknown; password?: unknown } | null;
  const u = await signIn(body?.email, body?.password);
  return new Response(null, { status: 204, headers: { 'set-cookie': await sessionCookie(u.id, u.version, isHttps(req)) } });
});
