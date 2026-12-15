/**
 * Your Chrome and DeskAuto's memory (lib/memory): the agent loop runs in the extension, not in Mastra, so it reads and
 * writes the same memory store directly. Long-term memory is the person's (or profile's) one working memory, the same
 * every DeskAuto task reads and the Memory page edits; each Chrome chat is a session thread of it (its id is the
 * session's), so it is listed and searched with the others, and its history comes back after the server restarts.
 */
import { randomUUID } from 'node:crypto';
import { Memory } from '@mastra/memory';
import { LONG_TERM_TEMPLATE, resourceFor } from './memory';
import { storage } from './storage';
import type { Session } from './sessions';

type Who = Pick<Session, 'id' | 'userId' | 'profile' | 'title'>;
// No models needed: a plain Memory over the same store, with our working-memory template (as the Memory page uses).
const mem = () => new Memory({ storage: storage(), options: { workingMemory: { enabled: true, scope: 'resource', template: LONG_TERM_TEMPLATE } } });
const resource = (s: Who) => resourceFor(s.userId, s.profile);

/** The long-term memory this chat starts with. */
export async function longTerm(s: Who): Promise<string> {
  const resourceId = resource(s);
  return (await mem().getWorkingMemory({ threadId: `profile-${resourceId}`, resourceId })) ?? LONG_TERM_TEMPLATE;
}

/** Replace the long-term memory (the agent's memory_update tool; the whole text, as Mastra's agents do). */
export async function updateLongTerm(s: Who, markdown: string): Promise<void> {
  const resourceId = resource(s);
  await mem().updateWorkingMemory({ threadId: `profile-${resourceId}`, resourceId, workingMemory: markdown });
}

/** Save one exchange of the chat (the person's message and the agent's answer) to its session thread. */
export async function saveExchange(s: Who, user: string, assistant: string): Promise<void> {
  const m = mem();
  const resourceId = resource(s);
  if (!(await m.getThreadById({ threadId: s.id }))) {
    const now = new Date();
    await m.saveThread({ thread: { id: s.id, resourceId, title: s.title ?? 'Your Chrome', createdAt: now, updatedAt: now, metadata: { kind: 'chrome' } } as never });
  }
  const at = Date.now();
  const msg = (role: 'user' | 'assistant', text: string, n: number) => ({
    id: randomUUID(), role, threadId: s.id, resourceId, createdAt: new Date(at + n), type: 'v2',
    content: { format: 2, parts: [{ type: 'text', text }], content: text },
  });
  await m.saveMessages({ messages: [msg('user', user, 0), ...(assistant.trim() ? [msg('assistant', assistant, 1)] : [])] as never });
}

/** The chat so far, as plain messages for the agent: after a restart its follow-ups keep their context. */
export async function chatHistory(s: Who): Promise<{ role: 'user' | 'assistant'; content: string }[]> {
  const m = mem();
  const thread = await m.getThreadById({ threadId: s.id });
  if (!thread || thread.resourceId !== resource(s)) return []; // only the person's own chat
  const { messages } = await m.recall({ threadId: s.id, resourceId: resource(s), perPage: false } as never) as { messages: { role: string; createdAt: Date; content: { parts?: { type: string; text?: string }[] } }[] };
  return messages
    .filter((x) => x.role === 'user' || x.role === 'assistant')
    .sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt))
    .map((x) => ({ role: x.role as 'user' | 'assistant', content: (x.content.parts ?? []).filter((p) => p.type === 'text').map((p) => p.text).join('') }))
    .filter((x) => x.content);
}
