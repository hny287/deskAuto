import { listIntegrations, saveIntegration, viewIntegration, type IntegrationInput } from '@/lib/integrations';
import { HttpError, route } from '@/lib/http';

export const runtime = 'nodejs';

export const GET = route(async () => Response.json((await listIntegrations()).map(viewIntegration)));

export const POST = route(async (req: Request) => {
  const body = (await req.json().catch(() => null)) as IntegrationInput | null;
  if (!body) throw new HttpError(400, 'Send the integration as JSON.');
  return Response.json(viewIntegration(await saveIntegration({ ...body, id: undefined } as IntegrationInput)), { status: 201 });
});
