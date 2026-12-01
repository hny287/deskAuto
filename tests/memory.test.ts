import { describe, expect, it } from 'vitest';
import { LONG_TERM_TEMPLATE, memoryOptions } from '@/lib/memory';

const fakeModel = { modelId: 'm' } as never;

describe('memoryOptions', () => {
  it('scales compaction thresholds to the model window', () => {
    const m = memoryOptions({ contextWindow: 200_000, observer: fakeModel, canEmbed: true });
    expect(m.observationalMemory.observation.messageTokens).toBe(60_000);
    expect(m.observationalMemory.reflection.observationTokens).toBe(40_000);
  });
  it('keeps long-term memory per profile (resource scope) with our template', () => {
    const m = memoryOptions({ contextWindow: 128_000, observer: fakeModel, canEmbed: true });
    expect(m.workingMemory).toMatchObject({ enabled: true, scope: 'resource', template: LONG_TERM_TEMPLATE });
  });
  it('searches past sessions on the same profile when an embedder exists', () => {
    const m = memoryOptions({ contextWindow: 128_000, observer: fakeModel, canEmbed: true });
    expect(m.semanticRecall).toMatchObject({ topK: 5, messageRange: 2, scope: 'resource' });
    expect(m.observationalMemory.retrieval).toEqual({ vector: true, scope: 'resource' });
  });
  it('turns vector search off without an embedder instead of failing', () => {
    const m = memoryOptions({ contextWindow: 128_000, observer: fakeModel, canEmbed: false });
    expect(m.semanticRecall).toBe(false);
    expect(m.observationalMemory.retrieval).toEqual({ vector: false, scope: 'resource' });
  });
});

describe('memory never forwards images', () => {
  it('turns attachment observation off (screenshots may hold typed secrets)', () => {
    const m = memoryOptions({ contextWindow: 128_000, observer: fakeModel, canEmbed: true });
    expect(m.observationalMemory.observation.observeAttachments).toBe(false);
  });
});
