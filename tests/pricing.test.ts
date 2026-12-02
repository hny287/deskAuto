import { expect, test } from 'vitest';

test('cache writes cost 1.25x input, reads the cached rate', async () => {
  const { costOf } = await import('@/lib/pricing');
  expect(costOf({ input: 4, output: 20, cached: 0.2 }, { inputTokens: 1_000_000, outputTokens: 0, cachedTokens: 600_000, cacheWriteTokens: 300_000 })).toBeCloseTo(0.4 + 1.5 + 0.12);
});
