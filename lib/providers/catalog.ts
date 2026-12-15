/**
 * The provider catalogue: every model provider the app can talk to, and what the UI
 * needs to configure one. Ported from memlane packages/ai/src/catalog.ts, trimmed to
 * the seven Phase 1 provider types. Adding a provider is one entry plus one SDK.
 */
import { createAmazonBedrock } from '@ai-sdk/amazon-bedrock';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createAzure } from '@ai-sdk/azure';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { wrapLanguageModel, type EmbeddingModel, type LanguageModel } from 'ai';
import { createOllama } from 'ollama-ai-provider-v2';

export type Capability = 'chat' | 'vision' | 'embed';
export type CredentialField = { key: string; label: string; secret: boolean; required: boolean; placeholder?: string; hint?: string };
export type DesktopControl = 'recommended' | 'experimental' | 'depends';

export type ProviderMeta = {
  id: string;
  label: string;
  sdk: string;
  description: string;
  capabilities: Capability[];
  desktopControl: DesktopControl;
  fields: CredentialField[];
  chatModels: string[];
  embedModels: string[];
  /** context window per suggested model, tokens */
  contextWindow: Record<string, number>;
  defaultContextWindow: number;
  modelHint?: string;
};

const apiKey = (placeholder = 'sk-…', required = true): CredentialField => ({ key: 'apiKey', label: 'API key', secret: true, required, placeholder });
const baseURL = (placeholder: string, required = false, hint?: string): CredentialField => ({ key: 'baseURL', label: 'Base URL', secret: false, required, placeholder, hint });

export const PROVIDERS: ProviderMeta[] = [
  {
    id: 'azure', label: 'Azure OpenAI', sdk: '@ai-sdk/azure', desktopControl: 'recommended',
    description: 'OpenAI models in your own Azure tenant. The default for this app.',
    capabilities: ['chat', 'vision', 'embed'],
    fields: [
      { key: 'endpoint', label: 'Endpoint', secret: false, required: true, placeholder: 'https://my-resource.openai.azure.com' },
      apiKey('Azure key'),
      { key: 'apiVersion', label: 'API version', secret: false, required: false, placeholder: '2024-10-21' },
    ],
    chatModels: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'o4-mini'],
    embedModels: ['text-embedding-3-small', 'text-embedding-3-large'],
    contextWindow: { 'gpt-4.1': 1_047_576, 'gpt-4.1-mini': 1_047_576, 'gpt-4o': 128_000, 'o4-mini': 200_000 },
    defaultContextWindow: 128_000,
    modelHint: 'Use your deployment name, not the model family.',
  },
  {
    id: 'openai', label: 'OpenAI', sdk: '@ai-sdk/openai', desktopControl: 'recommended',
    description: 'GPT and o-series models.',
    capabilities: ['chat', 'vision', 'embed'],
    fields: [
      apiKey(),
      baseURL('https://api.openai.com/v1', false, 'Only for a proxy or gateway.'),
      { key: 'organization', label: 'Organization ID', secret: false, required: false, placeholder: 'org-…' },
      { key: 'project', label: 'Project ID', secret: false, required: false, placeholder: 'proj-…' },
    ],
    chatModels: ['gpt-4.1', 'gpt-4.1-mini', 'o4-mini', 'o3'],
    embedModels: ['text-embedding-3-small', 'text-embedding-3-large'],
    contextWindow: { 'gpt-4.1': 1_047_576, 'gpt-4.1-mini': 1_047_576, 'o4-mini': 200_000, o3: 200_000 },
    defaultContextWindow: 128_000,
  },
  {
    id: 'anthropic', label: 'Anthropic', sdk: '@ai-sdk/anthropic', desktopControl: 'recommended',
    description: 'Claude models. Strong at computer use.',
    capabilities: ['chat', 'vision'],
    fields: [apiKey('sk-ant-…'), baseURL('https://api.anthropic.com/v1')],
    chatModels: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'],
    embedModels: [],
    contextWindow: { 'claude-sonnet-5-5': 200_000, 'claude-opus-5-5': 200_000, 'claude-haiku-5-5': 200_000 },
    defaultContextWindow: 200_000,
  },
  {
    id: 'google', label: 'Google Gemini', sdk: '@ai-sdk/google', desktopControl: 'recommended',
    description: 'Gemini models and Gemini embeddings.',
    capabilities: ['chat', 'vision', 'embed'],
    fields: [apiKey('AIza…'), baseURL('https://generativelanguage.googleapis.com/v1beta')],
    chatModels: ['gemini-2.5-pro', 'gemini-2.5-flash'],
    embedModels: ['gemini-embedding-001'],
    contextWindow: { 'gemini-2.5-pro': 1_048_576, 'gemini-2.5-flash': 1_048_576 },
    defaultContextWindow: 1_048_576,
  },
  {
    id: 'bedrock', label: 'Amazon Bedrock', sdk: '@ai-sdk/amazon-bedrock', desktopControl: 'recommended',
    description: 'Claude and other models through your AWS account.',
    capabilities: ['chat', 'vision', 'embed'],
    fields: [
      { key: 'region', label: 'Region', secret: false, required: true, placeholder: 'us-east-1' },
      { key: 'accessKeyId', label: 'Access key ID', secret: false, required: false, placeholder: 'AKIA…' },
      { key: 'secretAccessKey', label: 'Secret access key', secret: true, required: false },
      { key: 'sessionToken', label: 'Session token', secret: true, required: false, hint: 'Only for temporary credentials.' },
      { key: 'apiKey', label: 'Bedrock API key', secret: true, required: false, hint: 'Alternative to access keys.' },
    ],
    chatModels: ['anthropic.claude-sonnet-4-20250514-v1:0', 'amazon.nova-pro-v1:0'],
    embedModels: ['amazon.titan-embed-text-v2:0'],
    contextWindow: { 'anthropic.claude-sonnet-4-20250514-v1:0': 200_000, 'amazon.nova-pro-v1:0': 300_000 },
    defaultContextWindow: 200_000,
    modelHint: 'Desktop control is recommended with Claude models.',
  },
  {
    id: 'ollama', label: 'Ollama Cloud', sdk: 'ollama-ai-provider-v2', desktopControl: 'experimental',
    description: 'Hosted open models on ollama.com. No local inference.',
    capabilities: ['chat', 'vision', 'embed'],
    fields: [apiKey('Ollama API key'), baseURL('https://ollama.com/api')],
    chatModels: [],
    embedModels: [],
    contextWindow: {},
    defaultContextWindow: 128_000,
    modelHint: 'Pick a cloud model that supports vision and tool calling.',
  },
  {
    id: 'compatible', label: 'OpenAI-compatible', sdk: '@ai-sdk/openai-compatible', desktopControl: 'depends',
    description: 'vLLM, LM Studio, LiteLLM or any gateway that speaks the OpenAI API.',
    capabilities: ['chat', 'vision', 'embed'],
    fields: [baseURL('https://llm.example.com/v1', true), apiKey('optional', false)],
    chatModels: [],
    embedModels: [],
    contextWindow: {},
    defaultContextWindow: 128_000,
  },
];

export const provider = (id: string) => PROVIDERS.find((p) => p.id === id);
export type Credentials = Record<string, string | undefined>;
const str = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

/** Missing required credentials, by label. Empty when the configuration is complete. */
export function missingFields(providerId: string, c: Credentials): string[] {
  const meta = provider(providerId);
  if (!meta) return [`unknown provider "${providerId}"`];
  const missing = meta.fields.filter((f) => f.required && !str(c[f.key])).map((f) => f.label);
  if (providerId === 'bedrock' && !str(c.apiKey) && !(str(c.accessKeyId) && str(c.secretAccessKey))) missing.push('API key or access key pair');
  return missing;
}

function sdkFor(providerId: string, c: Credentials) {
  const key = str(c.apiKey);
  const url = str(c.baseURL);
  switch (providerId) {
    case 'azure':
      return createAzure({
        apiKey: key,
        baseURL: `${(str(c.endpoint) ?? '').replace(/\/+$/, '').replace(/\/openai$/, '')}/openai`,
        useDeploymentBasedUrls: true,
        apiVersion: str(c.apiVersion) ?? '2024-10-21',
      });
    case 'openai': return createOpenAI({ apiKey: key, baseURL: url, organization: str(c.organization), project: str(c.project) });
    case 'anthropic': return createAnthropic({ apiKey: key, baseURL: url });
    case 'google': return createGoogleGenerativeAI({ apiKey: key, baseURL: url });
    case 'bedrock':
      return createAmazonBedrock({
        region: str(c.region),
        ...(str(c.accessKeyId)
          ? { accessKeyId: str(c.accessKeyId), secretAccessKey: str(c.secretAccessKey), sessionToken: str(c.sessionToken) }
          : { apiKey: key }),
      } as Parameters<typeof createAmazonBedrock>[0]);
    case 'ollama':
      return createOllama({ baseURL: url ?? 'https://ollama.com/api', headers: key ? { Authorization: `Bearer ${key}` } : undefined });
    case 'compatible':
      return createOpenAICompatible({ name: 'compatible', baseURL: url ?? '', apiKey: key });
    default:
      throw new Error(`unknown provider "${providerId}"`);
  }
}

function assertComplete(providerId: string, c: Credentials) {
  const missing = missingFields(providerId, c);
  if (missing.length) throw new Error(`${provider(providerId)?.label ?? providerId} needs: ${missing.join(', ')}`);
}

/**
 * ollama-ai-provider-v2 (4.1.0) hands image bytes to an AI SDK helper that now expects them wrapped, and fails with
 * "Cannot read properties of undefined (reading 'replace')" on every image (the Test button's, every screenshot). It
 * reads base64 text correctly: give it images as base64. Remove when the provider is fixed.
 */
const imagesAsBase64 = {
  specificationVersion: 'v3' as const,
  transformParams: async ({ params }: { params: { prompt: { role: string; content: unknown }[] } }) => ({
    ...params,
    prompt: params.prompt.map((m) => (Array.isArray(m.content)
      ? { ...m, content: m.content.map((p: { type?: string; data?: { type?: string; data?: unknown } }) => (p.type === 'file' && p.data?.type === 'data' && typeof p.data.data !== 'string' && p.data.data
        ? { ...p, data: { ...p.data, data: Buffer.from(p.data.data as Uint8Array).toString('base64') } }
        : p)) }
      : m)),
  }),
};

export function buildLanguageModel(providerId: string, modelId: string, c: Credentials): LanguageModel {
  assertComplete(providerId, c);
  if (providerId === 'ollama') {
    const p = sdkFor(providerId, c) as unknown as (id: string) => LanguageModel;
    return wrapLanguageModel({ model: p(modelId) as never, middleware: imagesAsBase64 as never }) as LanguageModel;
  }
  const p = sdkFor(providerId, c) as unknown as { chat?: (id: string) => LanguageModel; languageModel?: (id: string) => LanguageModel } & ((id: string) => LanguageModel);
  // Chat Completions where a vendor offers both: it is what Azure deployments and OpenAI-compatible gateways serve.
  if ((providerId === 'azure' || (providerId === 'openai' && str(c.baseURL))) && p.chat) return p.chat(modelId);
  return p.languageModel ? p.languageModel(modelId) : p(modelId);
}

export function buildEmbeddingModel(providerId: string, modelId: string, c: Credentials): EmbeddingModel {
  const meta = provider(providerId);
  if (!meta?.capabilities.includes('embed')) throw new Error(`${meta?.label ?? providerId} does not offer embeddings`);
  assertComplete(providerId, c);
  const p = sdkFor(providerId, c) as unknown as Record<string, ((id: string) => EmbeddingModel) | undefined>;
  const make = p.embeddingModel ?? p.textEmbeddingModel ?? p.embedding;
  if (!make) throw new Error(`${meta.label} SDK has no embedding model`);
  return make.call(p, modelId);
}
