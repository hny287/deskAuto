import type { LanguageModel } from 'ai';
import { Memory } from '@mastra/memory';
import { HttpError } from './http';
import { resolveModel } from './providers/configs';
import { storage, vector } from './storage';
import type { Preset } from './types';

/** Memory belongs to a profile; tasks without one share the person's own "default" memory. */
export const resourceFor = (userId: string | undefined, profile: string | null | undefined) => profile ?? (userId ? `default:${userId}` : 'default');

export const LONG_TERM_TEMPLATE = `# About the user
# Preferences
# Sites and logins (names only, never secrets)
# Reusable know-how
`;

/**
 * Mastra Memory, four layers: session history compacted by Observational Memory (observer +
 * reflector, thresholds scaled to the model's window), long-term working memory per profile,
 * and cross-session recall. The notebook is ours (lib/notebook) and is never compacted.
 */
export function memoryOptions(o: { contextWindow: number; observer: LanguageModel; canEmbed: boolean }) {
  return {
    observationalMemory: {
      model: o.observer as never,
      // observeAttachments off: screenshots (possibly showing a typed secret) never go to the observer model
      // Compact at 30% of the window, but never later than 60k / 40k tokens: a 1M window would otherwise
      // resend up to 300k tokens of history on every step. ponytail: fixed caps; per-preset if it matters.
      observation: { messageTokens: Math.min(Math.round(0.3 * o.contextWindow), 60_000), observeAttachments: false },
      reflection: { observationTokens: Math.min(Math.round(0.2 * o.contextWindow), 40_000) },
      retrieval: { vector: o.canEmbed, scope: 'resource' as const },
    },
    workingMemory: { enabled: true, scope: 'resource' as const, template: LONG_TERM_TEMPLATE },
    semanticRecall: o.canEmbed ? { topK: 5, messageRange: 2, scope: 'resource' as const } : (false as const),
  };
}

/** Build the memory for one run. Without an embedding model, recall falls back to non-vector browsing. */
export async function buildMemory(o: { contextWindow: number; agentModel: LanguageModel; preset?: Preset }): Promise<Memory> {
  const observer = await resolveModel('observer', { preset: o.preset }).then((r) => r.model as LanguageModel, () => o.agentModel);
  const embedder = await resolveModel('embedder', { preset: o.preset }).then((r) => r.model, (e) => {
    if (e instanceof HttpError) return undefined;
    throw e;
  });
  const options = memoryOptions({ contextWindow: o.contextWindow, observer, canEmbed: !!embedder });
  return new Memory({
    storage: storage(),
    ...(embedder ? { vector: vector(), embedder: embedder as never } : {}),
    options: options as never,
  });
}
