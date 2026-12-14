import { describe, expect, it } from 'vitest';
import { Memory } from '@mastra/memory';
import { chatHistory, longTerm, saveExchange, updateLongTerm } from '@/lib/chrome-memory';
import { LONG_TERM_TEMPLATE, resourceFor } from '@/lib/memory';
import { storage } from '@/lib/storage';

const session = (id: string, userId = 'cm-ana') => ({ id, userId, profile: undefined, title: 'Find FDE jobs' }) as never;

describe('Your Chrome uses DeskAuto’s memory', () => {
  it('long-term memory is the person’s own, the same one every DeskAuto task reads and the Memory page edits', async () => {
    expect(await longTerm(session('cm-1'))).toBe(LONG_TERM_TEMPLATE);
    await updateLongTerm(session('cm-1'), '# About the user\nAna builds krita.dev, an AI security platform.\n');
    expect(await longTerm(session('cm-2'))).toContain('krita.dev, an AI security platform'); // another chat, same person
    expect(await longTerm(session('cm-3', 'cm-bo'))).toBe(LONG_TERM_TEMPLATE); // never another person's
    const m = new Memory({ storage: storage(), options: { workingMemory: { enabled: true, scope: 'resource', template: LONG_TERM_TEMPLATE } } });
    const resourceId = resourceFor('cm-ana', null);
    expect(await m.getWorkingMemory({ threadId: `profile-${resourceId}`, resourceId })).toContain('krita.dev'); // what the Memory page shows
  });

  it('a Chrome chat is saved as a session of that memory, and its history comes back after a restart', async () => {
    await saveExchange(session('cm-chat'), 'Find FDE jobs in Hyderabad', 'I found 5 FDE manager roles.');
    await saveExchange(session('cm-chat'), 'Apply to Northwind', 'Applied with your CV.');
    expect(await chatHistory(session('cm-chat'))).toEqual([
      { role: 'user', content: 'Find FDE jobs in Hyderabad' }, { role: 'assistant', content: 'I found 5 FDE manager roles.' },
      { role: 'user', content: 'Apply to Northwind' }, { role: 'assistant', content: 'Applied with your CV.' },
    ]);
    const m = new Memory({ storage: storage() });
    const { threads = [] } = await m.listThreads({ filter: { resourceId: resourceFor('cm-ana', null) }, perPage: 50 } as never) as { threads?: { id: string; title?: string }[] };
    expect(threads.find((t) => t.id === 'cm-chat')?.title).toBe('Find FDE jobs');
    expect(await chatHistory(session('cm-chat', 'cm-bo'))).toEqual([]); // another person cannot read it
  });
});
