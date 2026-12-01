import { stopRun } from '@/lib/runs';
import { route } from '@/lib/http';
import { requireUser } from '@/lib/auth';
import { ownSession } from '@/lib/sessions';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (_req: Request, { params }: Ctx) => {
  stopRun(ownSession((await params).id, (await requireUser()).id).id);
  return new Response(null, { status: 204 });
});
