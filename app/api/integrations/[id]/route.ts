import { deleteIntegration, saveIntegration, viewIntegration, type IntegrationInput } from '@/lib/integrations';
import { HttpError, route } from '@/lib/http';
import { requireAdmin } from '@/lib/auth';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route(async (req: Request, { params }: Ctx) => {
  await requireAdmin();
  const body = (await req.json().catch(() => null)) as IntegrationInput | null;
  if (!body) throw new HttpError(400, 'Send the changes as JSON.');
  return Response.json(viewIntegration(await saveIntegration({ ...body, id: (await params).id })));
});

export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  await requireAdmin();
  await deleteIntegration((await params).id);
  return new Response(null, { status: 204 });
});
