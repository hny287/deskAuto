import { createSession, listSessions, sessionLimits, view, type NewSession } from '@/lib/sessions';
import { listClosed } from '@/lib/persist';
import { isAutonomy } from '@/lib/autonomy';
import { route } from '@/lib/http';
import { requireUser } from '@/lib/auth';

export const runtime = 'nodejs';

/** Open desktops; with ?closed=1, past sessions from the database instead. */
export const GET = route(async (req: Request) => {
  const me = await requireUser();
  if (new URL(req.url).searchParams.get('closed')) return Response.json(await listClosed(me.id));
  return Response.json(await Promise.all(listSessions(me.id).map(view)), { headers: { 'x-max-sessions': String(sessionLimits().desktop), 'x-max-browser-sessions': String(sessionLimits().browser) } });
});

export const POST = route(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as NewSession;
  const s = await createSession({
    userId: (await requireUser()).id,
    title: typeof body.title === 'string' ? body.title : undefined,
    profile: typeof body.profile === 'string' && /^[\w-]{1,40}$/.test(body.profile) ? body.profile : undefined,
    presetId: typeof body.presetId === 'string' ? body.presetId : undefined,
    modelConfigId: typeof body.modelConfigId === 'string' ? body.modelConfigId : undefined,
    integrationIds: Array.isArray(body.integrationIds) ? body.integrationIds.filter((x): x is string => typeof x === 'string') : undefined,
    autonomy: isAutonomy(body.autonomy) ? body.autonomy : undefined,
    kind: body.kind === 'browser' ? 'browser' : 'desktop',
    browserId: typeof body.browserId === 'string' ? body.browserId : undefined,
    desktopId: typeof body.desktopId === 'string' ? body.desktopId : undefined,
  });
  return Response.json(await view(s), { status: 201 });
});
