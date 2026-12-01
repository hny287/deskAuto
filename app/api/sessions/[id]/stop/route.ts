import { stopRun } from '@/lib/runs';
import { route } from '@/lib/http';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (_req: Request, { params }: Ctx) => {
  stopRun((await params).id);
  return new Response(null, { status: 204 });
});
