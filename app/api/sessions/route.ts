import { createSession, listSessions, view, type NewSession } from '@/lib/sessions';
import { listClosed } from '@/lib/persist';
import { isAutonomy } from '@/lib/autonomy';
import { route } from '@/lib/http';
import { requireUser } from '@/lib/auth';
import { cloudBrowserReady } from '@/lib/sandbox/cloud-browser';

export const runtime = 'nodejs';

/** Whether browser-only (Cloudflare) runs are set up, for the New task dialog. */
const browserRuns = () => (cloudBrowserReady() ? '1' : '0');

/** Open desktops; with ?closed=1, past sessions from the database instead. */
export const GET = route(async (req: Request) => {
  const me = await requireUser();
  if (new URL(req.url).searchParams.get('closed')) return Response.json(await listClosed(me.id));
  return Response.json(await Promise.all(listSessions(me.id).map(view)), { headers: { 'x-max-sessions': String(Number(process.env.MAX_SESSIONS) || 3), 'x-browser-runs': browserRuns() } });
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
  });
  return Response.json(await view(s), { status: 201 });
});
