import { HttpError, route } from '@/lib/http';
import { requireUser } from '@/lib/auth';
import { draftRecipe, type RecordedStep } from '@/lib/recipes';
import { resolveModel } from '@/lib/providers/configs';
import type { LanguageModel } from 'ai';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** A recording from the Chrome side panel → a recipe draft for its site (shown to the person; POST /api/skills saves it). */
export const POST = route(async (req: Request) => {
  await requireUser();
  const body = (await req.json().catch(() => null)) as { url?: unknown; notes?: unknown; steps?: unknown; modelConfigId?: unknown } | null;
  if (!body || typeof body.url !== 'string' || !Array.isArray(body.steps)) throw new HttpError(400, 'Send { url, steps }.');
  const { model } = await resolveModel('agent', { configId: typeof body.modelConfigId === 'string' ? body.modelConfigId : undefined });
  return Response.json(await draftRecipe(model as LanguageModel, { url: body.url, notes: typeof body.notes === 'string' ? body.notes : undefined, steps: body.steps as RecordedStep[] }));
});
