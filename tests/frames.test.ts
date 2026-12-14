import { describe, expect, it } from 'vitest';
import { loadFrame, pruneFrames, saveFrame } from '@/lib/frames';
import { db } from '@/lib/db';

describe('step pictures kept for replay', () => {
  it('are kept per session, for their owner only', async () => {
    await saveFrame({ id: 'a1', sessionId: 'fr-s1', userId: 'fr-ana', data: Buffer.from('jpeg-1') });
    expect(String(await loadFrame('fr-s1', 'a1', 'fr-ana'))).toBe('jpeg-1');
    expect(await loadFrame('fr-s1', 'a1', 'fr-bo')).toBeUndefined();
    expect(await loadFrame('fr-s2', 'a1', 'fr-ana')).toBeUndefined();
  });

  it('keep the newest 300 of a session, and none older than 30 days', async () => {
    for (let i = 0; i < 305; i++) await saveFrame({ id: `p${i}`, sessionId: 'fr-big', userId: 'fr-ana', data: Buffer.from(String(i)) });
    const k = await db();
    const { n } = await k.selectFrom('frames').select((e) => e.fn.countAll<number>().as('n')).where('session_id', '=', 'fr-big').executeTakeFirstOrThrow();
    expect(Number(n)).toBe(300);
    await k.updateTable('frames').set({ created_at: new Date(Date.now() - 31 * 86_400_000).toISOString() as never }).where('id', '=', 'fr-s1:a1').execute();
    expect(await pruneFrames()).toBeGreaterThanOrEqual(1);
    expect(await loadFrame('fr-s1', 'a1', 'fr-ana')).toBeUndefined();
  }, 60_000);
});
