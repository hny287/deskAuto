import { randomUUID } from 'node:crypto';
import { HttpError } from './http';
import { BASE_PROMPT } from './prompt-base';
import { readConfig, updateConfig } from './store';
import type { Preset, Template } from './types';

/** The system prompt: base prompt → preset → session instructions. */
export function assemblePrompt(o: { preset?: Preset; sessionInstructions?: string }): string {
  const parts = [BASE_PROMPT];
  if (o.preset?.instructions?.trim()) parts.push(`## Preset: ${o.preset.name ?? 'preset'}\n${o.preset.instructions.trim()}`);
  if (o.sessionInstructions?.trim()) parts.push(`## Instructions for this session\n${o.sessionInstructions.trim()}`);
  return parts.join('\n\n');
}

export { renderTemplate, templateVars } from './templates';

// Presets and templates live in config.json.
export const listPresets = async () => (await readConfig()).presets as Preset[];
export const getPreset = async (id?: string) => (id ? (await listPresets()).find((p) => p.id === id) : undefined);
export const defaultPreset = async () => (await listPresets()).find((p) => p.isDefault);

export async function savePreset(i: Omit<Preset, 'id'> & { id?: string }): Promise<Preset> {
  if (!i.name?.trim()) throw new HttpError(400, 'A preset needs a name.');
  const positive = (n: unknown) => (typeof n === 'number' && n > 0 ? Math.floor(n) : undefined);
  let saved!: Preset;
  await updateConfig((c) => {
    const all = c.presets as Preset[];
    const prev = i.id ? all.find((p) => p.id === i.id) : undefined;
    if (i.id && !prev) throw new HttpError(404, 'No such preset.');
    saved = {
      id: prev?.id ?? randomUUID(), name: i.name!.trim(), isDefault: !!i.isDefault, instructions: i.instructions ?? '',
      roles: i.roles ?? {}, integrations: i.integrations ?? [], toolOverrides: i.toolOverrides ?? {},
      budgets: i.budgets ? { steps: positive(i.budgets.steps), minutes: positive(i.budgets.minutes), tokens: positive(i.budgets.tokens) } : undefined,
    };
    const rest = all.filter((p) => p.id !== saved.id).map((p) => (saved.isDefault ? { ...p, isDefault: false } : p));
    return { ...c, presets: [...rest, saved] };
  });
  return saved;
}

export async function deletePreset(id: string): Promise<void> {
  await updateConfig((c) => ({ ...c, presets: (c.presets as Preset[]).filter((p) => p.id !== id) }));
}

export const listTemplates = async () => (await readConfig()).templates as Template[];

export async function saveTemplate(i: { id?: string; name: string; body: string }): Promise<Template> {
  if (!i.name?.trim() || !i.body?.trim()) throw new HttpError(400, 'A template needs a name and text.');
  const t: Template = { id: i.id ?? randomUUID(), name: i.name.trim(), body: i.body };
  await updateConfig((c) => ({ ...c, templates: [...(c.templates as Template[]).filter((x) => x.id !== t.id), t] }));
  return t;
}

export async function deleteTemplate(id: string): Promise<void> {
  await updateConfig((c) => ({ ...c, templates: (c.templates as Template[]).filter((x) => x.id !== id) }));
}
