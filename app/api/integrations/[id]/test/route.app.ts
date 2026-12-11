import { probe } from '@/lib/integrations';
import { route } from '@/lib/http';
import { requireUser } from '@/lib/auth';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

export const POST = route(async (_req: Request, { params }: Ctx) => (await requireUser(), Response.json(await probe((await params).id))));
