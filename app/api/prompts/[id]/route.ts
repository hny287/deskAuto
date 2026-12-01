import { deletePreset, deleteTemplate, savePreset, saveTemplate } from '@/lib/prompts';
import { HttpError, route } from '@/lib/http';
import type { Preset } from '@/lib/types';
import { requireAdmin } from '@/lib/auth';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route(async (req: Request, { params }: Ctx) => {
  await requireAdmin();
  const id = (await params).id;
  const body = (await req.json().catch(() => null)) as { preset?: Omit<Preset, 'id'>; template?: { name: string; body: string } } | null;
  if (body?.preset) return Response.json(await savePreset({ ...body.preset, id }));
  if (body?.template) return Response.json(await saveTemplate({ ...body.template, id }));
  throw new HttpError(400, 'Send { preset } or { template }.');
});

export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  await requireAdmin();
  const id = (await params).id;
  await deletePreset(id);
  await deleteTemplate(id);
  return new Response(null, { status: 204 });
});
