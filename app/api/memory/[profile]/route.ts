import { Memory } from '@mastra/memory';
import { HttpError, route } from '@/lib/http';
import { LONG_TERM_TEMPLATE, resourceFor } from '@/lib/memory';
import { storage } from '@/lib/storage';
import { requireUser } from '@/lib/auth';
import { ownsProfile } from '@/lib/profiles';

export const runtime = 'nodejs';
type Ctx = { params: Promise<{ profile: string }> };

// Reads and edits need no models: a plain Memory over the same store, with our working-memory template.
const mem = () => new Memory({ storage: storage(), options: { workingMemory: { enabled: true, scope: 'resource', template: LONG_TERM_TEMPLATE } } });
/** "default" is the person's memory for tasks without a profile; any other name must be their own profile. */
const resourceOf = async (params: Ctx['params']) => {
  const { profile } = await params;
  if (!/^[\w-]{1,40}$/.test(profile)) throw new HttpError(400, 'Invalid profile name.');
  const me = await requireUser();
  if (profile === 'default') return resourceFor(me.id, null);
  if (!(await ownsProfile(me.id, profile))) throw new HttpError(404, `No profile named "${profile}".`);
  return resourceFor(me.id, profile);
};

/** Long-term memory, past sessions and (with ?q=) a text search over this profile's messages. */
export const GET = route(async (req: Request, { params }: Ctx) => {
  const resourceId = await resourceOf(params);
  const m = mem();
  const workingMemory = await m.getWorkingMemory({ threadId: `profile-${resourceId}`, resourceId });
  const threads = await m.listThreads({ filter: { resourceId }, perPage: 50 } as never) as { threads?: { id: string; title?: string; updatedAt?: Date }[] };
  const q = new URL(req.url).searchParams.get('q')?.trim().toLowerCase();
  let matches: { threadId: string; text: string; at: string }[] = [];
  if (q) {
    const { messages } = await m.recall({ resourceId, perPage: 500 } as never) as { messages: { threadId?: string; createdAt: Date; content: { parts?: { type: string; text?: string }[] } }[] };
    matches = messages
      .map((msg) => ({ threadId: msg.threadId ?? '', at: new Date(msg.createdAt).toISOString(), text: (msg.content.parts ?? []).filter((p) => p.type === 'text').map((p) => p.text).join(' ') }))
      .filter((x) => x.text.toLowerCase().includes(q)).slice(0, 20);
  }
  return Response.json({ profile: (await params).profile, workingMemory: workingMemory ?? LONG_TERM_TEMPLATE, sessions: threads.threads ?? [], matches });
});

export const PUT = route(async (req: Request, { params }: Ctx) => {
  const resourceId = await resourceOf(params);
  const body = (await req.json().catch(() => null)) as { workingMemory?: unknown } | null;
  if (typeof body?.workingMemory !== 'string') throw new HttpError(400, 'workingMemory must be text.');
  await mem().updateWorkingMemory({ threadId: `profile-${resourceId}`, resourceId, workingMemory: body.workingMemory });
  return new Response(null, { status: 204 });
});

/** Forget: delete every stored session thread for this profile and clear long-term memory. */
export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  const resourceId = await resourceOf(params);
  const m = mem();
  const { threads = [] } = await m.listThreads({ filter: { resourceId }, perPage: false } as never) as { threads?: { id: string }[] };
  for (const t of threads) await m.deleteThread(t.id);
  await m.updateWorkingMemory({ threadId: `profile-${resourceId}`, resourceId, workingMemory: LONG_TERM_TEMPLATE });
  return new Response(null, { status: 204 });
});
