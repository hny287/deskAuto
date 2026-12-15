import { route } from '@/lib/http';
import { requireUser } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Relay = { tabs(userId: string): { shareId: string; title: string; url: string }[] };

/** Tabs you shared from your own Chrome (the DeskAuto extension), for "Where it runs". */
export const GET = route(async () => {
  const user = await requireUser();
  const relay = (globalThis as { __ext?: Relay }).__ext;
  return Response.json((relay?.tabs(user.id) ?? []).map((t) => ({ id: `ext:${t.shareId}`, title: t.title, url: t.url })));
});
