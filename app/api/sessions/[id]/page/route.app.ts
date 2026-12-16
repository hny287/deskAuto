import { cdpFor, ownSession } from '@/lib/sessions';
import { currentPage } from '@/lib/tools/browser';
import { HttpError, route } from '@/lib/http';
import { requireUser } from '@/lib/auth';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

/** The live view of a browser-only session: the page the agent is on, as a JPEG (the UI refreshes it). */
export const GET = route(async (_req: Request, { params }: Ctx) => {
  const s = ownSession((await params).id, (await requireUser()).id);
  if (!s.cloud) throw new HttpError(404, 'Only browser sessions have a page view.');
  // Your Chrome: the person is looking at their own tab. Never screenshot it: Chrome does not draw a background tab, so
  // the capture hangs, and the agent's own commands wait behind it.
  if (s.browserId?.startsWith('ext:')) return new Response(null, { status: 204, headers: { 'x-your-chrome': '1' } });
  const page = await currentPage({ id: s.id, cdp: cdpFor(s), viewport: s.viewport });
  const jpg = await page.screenshot({ type: 'jpeg', quality: 60, timeout: 10_000 });
  return new Response(new Uint8Array(jpg), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store', 'x-page-url': encodeURI(page.url()) } });
});
