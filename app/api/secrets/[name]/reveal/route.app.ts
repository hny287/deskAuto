import { confirmPassword, requireUser } from '@/lib/auth';
import { HttpError, route } from '@/lib/http';
import { readSecret } from '@/lib/secrets';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ name: string }> };

/** Show a secret's value to its owner after they confirm their password. */
export const POST = route(async (req: Request, { params }: Ctx) => {
  const me = await requireUser();
  const body = (await req.json().catch(() => null)) as { password?: unknown } | null;
  await confirmPassword(me, body?.password);
  const value = await readSecret(me.id, (await params).name);
  if (value === null) throw new HttpError(404, 'No such secret, or it can no longer be decrypted.');
  return Response.json({ value }, { headers: { 'cache-control': 'no-store' } });
});
