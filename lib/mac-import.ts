/**
 * "Import configuration" for DeskAuto for Mac (spec 2, 13): models, notes and recipes from this server; a model's key
 * only where its owner turned on "Allow on my Mac" on the Models page, and only for owners and admins (the models are
 * shared by the team) (keys go into the Mac's Keychain, never its
 * store). Pure, so what leaves the server is tested.
 */
import type { ModelConfig } from './types';

export type MacModel = { name: string; provider: string; model: string; vision: boolean; contextWindow: number; key?: string };
export type MacImport = { models: MacModel[]; notes?: string; recipes?: { name: string; text: string }[] };

export function exportForMac(
  data: { models: (ModelConfig & { allowMac?: boolean })[]; notes?: string; recipes?: { name: string; text: string }[] },
  unseal: (sealed: string) => string,
  who: { keys: boolean } = { keys: false },
): MacImport {
  return {
    models: data.models
      .filter((m) => m.enabled)
      .map((m) => {
        const sealed = m.credentials?.apiKey;
        return { name: m.name, provider: m.provider, model: m.model, vision: m.vision, contextWindow: m.contextWindow, ...(who.keys && m.allowMac && sealed ? { key: unseal(sealed) } : {}) };
      }),
    ...(data.notes !== undefined ? { notes: data.notes } : {}),
    ...(data.recipes ? { recipes: data.recipes } : {}),
  };
}
