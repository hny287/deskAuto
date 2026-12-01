import { listPresets, listTemplates, savePreset, saveTemplate } from '@/lib/prompts';
import { HttpError, route } from '@/lib/http';
import type { Preset } from '@/lib/types';

export const runtime = 'nodejs';

export const GET = route(async () => Response.json({ presets: await listPresets(), templates: await listTemplates() }));

/** Body: { preset } or { template }. */
export const POST = route(async (req: Request) => {
  const body = (await req.json().catch(() => null)) as { preset?: Omit<Preset, 'id'>; template?: { name: string; body: string } } | null;
  if (body?.preset) return Response.json(await savePreset({ ...body.preset, id: undefined }), { status: 201 });
  if (body?.template) return Response.json(await saveTemplate({ ...body.template, id: undefined }), { status: 201 });
  throw new HttpError(400, 'Send { preset } or { template }.');
});
