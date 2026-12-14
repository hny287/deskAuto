import { buildAgent, runInstructions } from '@/lib/agent';
import { defaultPreset, getPreset } from '@/lib/prompts';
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
  const system = await runInstructions(s, preset); // the same text buildAgent gives the agent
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
