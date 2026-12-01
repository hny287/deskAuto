import { buildAgent } from '@/lib/agent';
import { instructionsFor } from '@/lib/notebook';
import { assemblePrompt, defaultPreset, getPreset } from '@/lib/prompts';
import { getSession } from '@/lib/sessions';
import { HttpError, route } from '@/lib/http';
import { requireUser } from '@/lib/auth';
import { ownSession } from '@/lib/sessions';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ id: string }> };

/** Exactly what the agent gets for this session: the system prompt and its tool list. */
export const GET = route(async (_req: Request, { params }: Ctx) => {
  const s = ownSession((await params).id, (await requireUser()).id);
  if (!s) throw new HttpError(404, 'No such session.');
  const preset = (await getPreset(s.presetId)) ?? (await defaultPreset());
  const system = await instructionsFor(s.id, assemblePrompt({ preset, sessionInstructions: s.instructions, autonomy: s.autonomy }));
  let tools: string[] = [];
  let note: string | undefined;
  try {
    const agent = await buildAgent(s, preset);
    tools = Object.keys(await agent.listTools()).sort();
  } catch (e) {
    note = `Tools appear once a model is configured: ${(e as Error).message}`;
  }
  return Response.json({ system, tools, preset: preset?.name ?? null, note });
});
