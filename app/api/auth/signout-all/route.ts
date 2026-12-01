import { clearCookie, requireUser, signOutEverywhere } from '@/lib/auth';
import { route } from '@/lib/http';

export const runtime = 'nodejs';

export const POST = route(async () => {
  await signOutEverywhere(await requireUser());
  return new Response(null, { status: 204, headers: { 'set-cookie': clearCookie() } });
});
