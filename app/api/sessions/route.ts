import { createSession, listSessions, view, type NewSession } from '@/lib/sessions';
import { route } from '@/lib/http';

export const runtime = 'nodejs';

export const GET = route(async () =>
  Response.json(await Promise.all(listSessions().map(view)), { headers: { 'x-max-sessions': String(Number(process.env.MAX_SESSIONS) || 3) } }));

export const POST = route(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as NewSession;
  const s = await createSession({
    title: typeof body.title === 'string' ? body.title : undefined,
    profile: typeof body.profile === 'string' && /^[\w-]{1,40}$/.test(body.profile) ? body.profile : undefined,
    presetId: typeof body.presetId === 'string' ? body.presetId : undefined,
    modelConfigId: typeof body.modelConfigId === 'string' ? body.modelConfigId : undefined,
    integrationIds: Array.isArray(body.integrationIds) ? body.integrationIds.filter((x): x is string => typeof x === 'string') : undefined,
  });
  return Response.json(await view(s), { status: 201 });
});
