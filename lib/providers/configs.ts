import { randomUUID } from 'node:crypto';
import type { EmbeddingModel, LanguageModel } from 'ai';
import { HttpError } from '../http';
import { db } from '../db';
import { seal, unseal } from '../store';
import type { ModelConfig, Preset, Role } from '../types';
import { buildEmbeddingModel, buildLanguageModel, provider, type Credentials } from './catalog';

export type ConfigInput = Partial<Omit<ModelConfig, 'id' | 'credentials'>> & {
  id?: string; provider: string; model: string; credentials?: Record<string, string>;
};
export type ConfigView = Omit<ModelConfig, 'credentials'> & { credentialsSet: string[] };
/** creds: the unsealed credentials, for handing the same model to another agent (browser-use); never sent to the browser. */
export type Resolved = { config: ModelConfig; model: LanguageModel | EmbeddingModel; creds: Credentials };

export const viewConfig = ({ credentials, ...c }: ModelConfig): ConfigView => ({ ...c, credentialsSet: Object.keys(credentials).sort() });
type Row = Awaited<ReturnType<typeof rows>>[number];
const rows = async () => (await db()).selectFrom('model_configs').selectAll().orderBy('created_at').execute();
const toConfig = (r: Row): ModelConfig => ({
  id: r.id, name: r.name, provider: r.provider, model: r.model, credentials: r.credentials, params: r.params,
  priority: r.priority, enabled: r.enabled, vision: r.vision, contextWindow: r.context_window,
});
export const listConfigs = async () => (await rows()).map(toConfig);

/** Create or update. A blank credential in an update keeps the stored one; secrets are sealed. */
export async function saveConfig(i: ConfigInput): Promise<ModelConfig> {
  const meta = provider(i.provider);
  if (!meta) throw new HttpError(400, `Unknown provider "${i.provider}".`);
  if (!i.model?.trim()) throw new HttpError(400, 'Model is required.');
  const prev = i.id ? (await listConfigs()).find((m) => m.id === i.id) : undefined;
  if (i.id && !prev) throw new HttpError(404, 'No such configuration.');
  const credentials = { ...(prev?.credentials ?? {}) };
  for (const [k, v] of Object.entries(i.credentials ?? {})) if (v.trim()) credentials[k] = seal(v.trim());
  const saved: ModelConfig = {
    id: prev?.id ?? randomUUID(),
    name: i.name?.trim() || prev?.name || `${meta.label} ${i.model}`,
    provider: i.provider,
    model: i.model.trim(),
    credentials,
    params: i.params ?? prev?.params ?? {},
    priority: i.priority ?? prev?.priority ?? 0,
    enabled: i.enabled ?? prev?.enabled ?? true,
    vision: i.vision ?? prev?.vision ?? meta.capabilities.includes('vision'),
    contextWindow: i.contextWindow ?? prev?.contextWindow ?? meta.contextWindow[i.model.trim()] ?? meta.defaultContextWindow,
  };
  const row = {
    name: saved.name, provider: saved.provider, model: saved.model, credentials: JSON.stringify(saved.credentials),
    params: JSON.stringify(saved.params), priority: saved.priority, enabled: saved.enabled, vision: saved.vision,
    context_window: saved.contextWindow, updated_at: new Date().toISOString(),
  };
  await (await db()).insertInto('model_configs').values({ id: saved.id, ...row }).onConflict((oc) => oc.column('id').doUpdateSet(row)).execute();
  return saved;
}

export async function deleteConfig(id: string): Promise<void> {
  await (await db()).deleteFrom('model_configs').where('id', '=', id).execute();
}

function capable(c: ModelConfig, role: Role): boolean {
  if (role === 'embedder') { // the provider embeds and this is an embedding model, not a chat model (gemma, gpt-4.1)
    const p = provider(c.provider);
    return !!p?.capabilities.includes('embed') && (p.embedModels.includes(c.model) || /embed|minilm|bge-/i.test(c.model));
  }
  if (role === 'agent') return c.vision;
  return true;
}

const unsealAll = (c: Record<string, string>): Credentials =>
  Object.fromEntries(Object.entries(c).map(([k, v]) => [k, unseal(v) ?? undefined]));

function build(c: ModelConfig, role: Role, creds: Credentials): Resolved {
  try {
    const model = role === 'embedder' ? buildEmbeddingModel(c.provider, c.model, creds) : buildLanguageModel(c.provider, c.model, creds);
    return { config: c, model, creds };
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
}

const ENV_MODEL: Record<Role, string> = { agent: 'AGENT_MODEL', observer: 'OBSERVER_MODEL', embedder: 'EMBED_MODEL' };
const env = (k: string) => process.env[k]?.trim() || undefined;
function envCredentials(p: string): Credentials {
  switch (p) {
    case 'azure': return { endpoint: env('AZURE_OPENAI_ENDPOINT'), apiKey: env('AZURE_OPENAI_API_KEY'), apiVersion: env('AZURE_OPENAI_API_VERSION') };
    case 'openai': return { apiKey: env('OPENAI_API_KEY'), baseURL: env('OPENAI_BASE_URL') };
    case 'anthropic': return { apiKey: env('ANTHROPIC_API_KEY') };
    case 'google': return { apiKey: env('GOOGLE_GENERATIVE_AI_API_KEY') };
    case 'bedrock': return { region: env('AWS_REGION'), accessKeyId: env('AWS_ACCESS_KEY_ID'), secretAccessKey: env('AWS_SECRET_ACCESS_KEY'), sessionToken: env('AWS_SESSION_TOKEN'), apiKey: env('AWS_BEARER_TOKEN_BEDROCK') };
    case 'ollama': return { apiKey: env('OLLAMA_API_KEY'), baseURL: env('OLLAMA_BASE_URL') };
    case 'compatible': return { baseURL: env('COMPATIBLE_BASE_URL'), apiKey: env('COMPATIBLE_API_KEY') };
    default: return {};
  }
}

/**
 * Which model serves a role. Order: the configuration picked for the session → the
 * preset's assignment → the highest-priority enabled capable configuration →
 * the environment (AGENT_MODEL / OBSERVER_MODEL / EMBED_MODEL as provider:model).
 */
export async function resolveModel(role: Role, o: { configId?: string; preset?: Preset }): Promise<Resolved> {
  const configs = await listConfigs();
  const pick = o.configId ?? o.preset?.roles?.[role];
  if (pick) {
    const c = configs.find((m) => m.id === pick);
    if (!c) throw new HttpError(400, `The chosen model configuration no longer exists.`);
    if (!capable(c, role)) throw new HttpError(400, role === 'agent' ? `"${c.name}" cannot see images, so it cannot drive a desktop.` : `"${c.name}" cannot make embeddings.`);
    return build(c, role, unsealAll(c.credentials));
  }
  const best = configs.filter((c) => c.enabled && capable(c, role)).sort((a, b) => b.priority - a.priority)[0];
  if (best) return build(best, role, unsealAll(best.credentials));

  const spec = env(ENV_MODEL[role]);
  const [p, ...rest] = spec?.split(':') ?? [];
  const meta = p ? provider(p) : undefined;
  if (meta && rest.length && (role !== 'embedder' || meta.capabilities.includes('embed'))) {
    const model = rest.join(':');
    const config: ModelConfig = {
      id: `env:${role}`, name: `${meta.label} ${model} (environment)`, provider: p, model, credentials: {},
      params: {}, priority: -1, enabled: true, vision: meta.capabilities.includes('vision'),
      contextWindow: meta.contextWindow[model] ?? meta.defaultContextWindow,
    };
    return build(config, role, envCredentials(p));
  }
  throw new HttpError(400, `no model configured for ${role}`);
}

/** One tiny vision call: proves the key works and the model accepts images. */
export async function testConfig(id: string): Promise<{ ok: boolean; ms: number; error?: string }> {
  const t0 = Date.now();
  try {
    const { generateText } = await import('ai');
    const { config, model } = await resolveModel('agent', { configId: id }).catch(async (e) => {
      const c = (await listConfigs()).find((m) => m.id === id);
      if (c && !c.vision) return build(c, 'observer', unsealAll(c.credentials)); // text-only configs test without the image
      throw e;
    });
    const image = Buffer.from(RED_PNG_64, 'base64');
    await generateText({
      model: model as LanguageModel,
      maxOutputTokens: 20,
      messages: [{ role: 'user', content: config.vision
        ? [{ type: 'text', text: 'What colour is this image? One word.' }, { type: 'image', image, mediaType: 'image/png' }]
        : [{ type: 'text', text: 'Reply with OK.' }] }],
    });
    return { ok: true, ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, error: (e as Error).message };
  }
}

// 64×64 solid red PNG
const RED_PNG_64 =
  'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAS0lEQVR42u3PQQkAAAgAsetfWiP4FgYrsKZeS0BAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEDgsqnc8OJg6Ln3AAAAAElFTkSuQmCC';
