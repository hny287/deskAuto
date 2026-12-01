import { removeMember, requireAdmin, updateMember } from '@/lib/auth';
import { route } from '@/lib/http';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route(async (req: Request, { params }: Ctx) => {
  const body = (await req.json().catch(() => null)) as { role?: unknown; disabled?: unknown } | null;
  return Response.json(await updateMember(await requireAdmin(), (await params).id, { role: body?.role, disabled: body?.disabled }));
});

export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  await removeMember(await requireAdmin(), (await params).id);
  return new Response(null, { status: 204 });
});
