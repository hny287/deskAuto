import { randomUUID } from 'node:crypto';
import { HttpError } from './http';
import { BASE_PROMPT, BROWSER_PROMPT, E2B_DESKTOP_PROMPT, chromePrompt } from './prompt-base';
import { db } from './db';
import type { Preset, SessionKind, Template } from './types';
import { AUTONOMY_PROMPT, isAutonomy, type Autonomy } from './autonomy';

/** The system prompt: base prompt → preset → session instructions. */
export function assemblePrompt(o: { preset?: Preset; sessionInstructions?: string; autonomy?: Autonomy; kind?: SessionKind; desktop?: 'e2b'; chrome?: { url?: string; title?: string } }): string {
  // chrome: a tab the person shared from their own Chrome (and the page it is on)
  const base = o.kind === 'browser' ? (o.chrome ? chromePrompt(o.chrome) : BROWSER_PROMPT) : o.desktop === 'e2b' ? E2B_DESKTOP_PROMPT : BASE_PROMPT;
  const parts = [base, AUTONOMY_PROMPT[o.autonomy ?? o.preset?.autonomy ?? 'blocked']];
  if (o.preset?.instructions?.trim()) parts.push(`## Preset: ${o.preset.name ?? 'preset'}\n${o.preset.instructions.trim()}`);
  if (o.sessionInstructions?.trim()) parts.push(`## Instructions for this session\n${o.sessionInstructions.trim()}`);
  return parts.join('\n\n');
}

export { renderTemplate, templateVars } from './templates';

type PresetRow = Awaited<ReturnType<typeof presetRows>>[number];
const presetRows = async () => (await db()).selectFrom('presets').selectAll().orderBy('created_at').execute();
const toPreset = (r: PresetRow): Preset => ({
  id: r.id, name: r.name, isDefault: r.is_default, instructions: r.instructions, roles: r.roles,
  integrations: r.integrations, toolOverrides: r.tool_overrides, budgets: r.budgets ?? undefined,
  autonomy: isAutonomy(r.autonomy) ? r.autonomy : undefined,
});
export const listPresets = async () => (await presetRows()).map(toPreset);
export const getPreset = async (id?: string) => (id ? (await listPresets()).find((p) => p.id === id) : undefined);
export const defaultPreset = async () => (await listPresets()).find((p) => p.isDefault);

export async function savePreset(i: Omit<Preset, 'id'> & { id?: string }): Promise<Preset> {
  if (!i.name?.trim()) throw new HttpError(400, 'A preset needs a name.');
  const positive = (n: unknown) => (typeof n === 'number' && n > 0 ? Math.floor(n) : undefined);
  const prev = i.id ? await getPreset(i.id) : undefined;
  if (i.id && !prev) throw new HttpError(404, 'No such preset.');
  const saved: Preset = {
    id: prev?.id ?? randomUUID(), name: i.name.trim(), isDefault: !!i.isDefault, instructions: i.instructions ?? '',
    roles: i.roles ?? {}, integrations: i.integrations ?? [], toolOverrides: i.toolOverrides ?? {},
    budgets: i.budgets ? { steps: positive(i.budgets.steps), minutes: positive(i.budgets.minutes), tokens: positive(i.budgets.tokens) } : undefined,
    autonomy: isAutonomy(i.autonomy) ? i.autonomy : undefined,
  };
  const row = {
    name: saved.name!, is_default: !!saved.isDefault, instructions: saved.instructions ?? '', roles: JSON.stringify(saved.roles),
    integrations: JSON.stringify(saved.integrations), tool_overrides: JSON.stringify(saved.toolOverrides),
    budgets: JSON.stringify(saved.budgets ?? null), autonomy: saved.autonomy ?? null, updated_at: new Date().toISOString(),
  };
  await (await db()).transaction().execute(async (tx) => {
    if (saved.isDefault) await tx.updateTable('presets').set({ is_default: false }).where('id', '!=', saved.id).execute(); // one default
    await tx.insertInto('presets').values({ id: saved.id, ...row }).onConflict((oc) => oc.column('id').doUpdateSet(row)).execute();
  });
  return saved;
}

export async function deletePreset(id: string): Promise<void> {
  await (await db()).deleteFrom('presets').where('id', '=', id).execute();
}

export const listTemplates = async (): Promise<Template[]> =>
  (await db()).selectFrom('templates').select(['id', 'name', 'body']).orderBy('created_at').execute();

export async function saveTemplate(i: { id?: string; name: string; body: string }): Promise<Template> {
  if (!i.name?.trim() || !i.body?.trim()) throw new HttpError(400, 'A template needs a name and text.');
  const t: Template = { id: i.id ?? randomUUID(), name: i.name.trim(), body: i.body };
  const row = { name: t.name, body: t.body, updated_at: new Date().toISOString() };
  await (await db()).insertInto('templates').values({ id: t.id, ...row }).onConflict((oc) => oc.column('id').doUpdateSet(row)).execute();
  return t;
}

export async function deleteTemplate(id: string): Promise<void> {
  await (await db()).deleteFrom('templates').where('id', '=', id).execute();
}
