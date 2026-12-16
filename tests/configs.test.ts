import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/auth', () => ({ requireUser: async () => ({ id: 'u1', role: 'member' }), requireAdmin: async () => ({ id: 'u1', role: 'owner' }) }));
import { resolveModel, saveConfig, listConfigs, viewConfig } from '@/lib/providers/configs';
import { db } from '@/lib/db';

const ENV = ['AGENT_MODEL', 'OBSERVER_MODEL', 'EMBED_MODEL', 'AZURE_OPENAI_ENDPOINT', 'AZURE_OPENAI_API_KEY', 'OPENAI_API_KEY'];
beforeEach(async () => {
  process.env.APP_SECRET = 'x'.repeat(32);
  for (const k of ENV) delete process.env[k];
  await (await db()).deleteFrom('model_configs').execute(); // each test starts with no model configurations
});

const base = { provider: 'openai', model: 'gpt-4.1', credentials: { apiKey: 'sk-secret-123' }, enabled: true };

describe('resolveModel', () => {
  it('uses the explicitly chosen configuration first', async () => {
    const a = await saveConfig({ ...base, name: 'A', priority: 1 });
    const b = await saveConfig({ ...base, name: 'B', priority: 9 });
    expect((await resolveModel('agent', { configId: a.id })).config.name).toBe('A');
    expect((await resolveModel('agent', {})).config.name).toBe(b.name);
  });
  it('uses the preset role assignment before priority', async () => {
    const a = await saveConfig({ ...base, name: 'A', priority: 1 });
    await saveConfig({ ...base, name: 'B', priority: 9 });
    expect((await resolveModel('observer', { preset: { id: 'p', roles: { observer: a.id } } })).config.name).toBe('A');
  });
  it('skips configurations without vision for the agent role', async () => {
    await saveConfig({ ...base, name: 'blind', priority: 9, vision: false });
    await saveConfig({ ...base, name: 'sees', priority: 1, vision: true });
    expect((await resolveModel('agent', {})).config.name).toBe('sees');
  });
  it('rejects an explicitly chosen configuration that cannot see, for the agent', async () => {
    const c = await saveConfig({ ...base, name: 'blind', priority: 1, vision: false });
    await expect(resolveModel('agent', { configId: c.id })).rejects.toMatchObject({ status: 400 });
  });
  it('requires the embed capability for the embedder role', async () => {
    await saveConfig({ provider: 'anthropic', model: 'claude-sonnet-5-5', credentials: { apiKey: 'k' }, name: 'claude', priority: 9, enabled: true });
    await expect(resolveModel('embedder', {})).rejects.toMatchObject({ status: 400 });
    await saveConfig({ ...base, model: 'text-embedding-3-small', name: 'emb', priority: 1 });
    expect((await resolveModel('embedder', {})).config.name).toBe('emb');
  });
  it('never picks a chat model as the embedder, even from a provider that can embed', async () => {
    // an Ollama chat model (gemma) was chosen for memory's embeddings, so every agent failed to start
    await saveConfig({ provider: 'ollama', model: 'gemma4:31b-cloud', credentials: {}, name: 'gemma', priority: 9, enabled: true, vision: true });
    await saveConfig({ ...base, name: 'gpt', priority: 5 });
    await expect(resolveModel('embedder', {})).rejects.toMatchObject({ status: 400 });
    await saveConfig({ provider: 'ollama', model: 'nomic-embed-text', credentials: { apiKey: 'k' }, name: 'nomic', priority: 1, enabled: true });
    expect((await resolveModel('embedder', {})).config.name).toBe('nomic');
  });
  it('falls back to the environment (Azure defaults)', async () => {
    process.env.AGENT_MODEL = 'azure:gpt-4.1';
    process.env.AZURE_OPENAI_ENDPOINT = 'https://x.openai.azure.com';
    process.env.AZURE_OPENAI_API_KEY = 'k';
    const r = await resolveModel('agent', {});
    expect(r.config).toMatchObject({ id: 'env:agent', provider: 'azure', model: 'gpt-4.1' });
  });
  it('throws 400 when nothing is configured', async () => {
    await expect(resolveModel('agent', {})).rejects.toMatchObject({ status: 400, message: 'no model configured for agent' });
  });
  it('ignores disabled configurations', async () => {
    await saveConfig({ ...base, name: 'off', priority: 9, enabled: false });
    await expect(resolveModel('agent', {})).rejects.toMatchObject({ status: 400 });
  });
});

describe('configuration storage and views', () => {
  it('seals credentials at rest and never returns them', async () => {
    const c = await saveConfig({ ...base, name: 'A', priority: 1 });
    const stored = JSON.stringify(await listConfigs());
    expect(stored).not.toContain('sk-secret-123');
    const view = JSON.stringify(viewConfig(c));
    expect(view).not.toContain('sk-secret-123');
    expect(view).not.toContain('enc:v1:');
    expect(viewConfig(c).credentialsSet).toEqual(['apiKey']);
  });
  it('keeps a stored secret when an update leaves it blank', async () => {
    const c = await saveConfig({ ...base, name: 'A', priority: 1 });
    await saveConfig({ id: c.id, ...base, name: 'A2', priority: 1, credentials: { apiKey: '' } });
    expect((await resolveModel('agent', { configId: c.id })).config.name).toBe('A2');
  });
  it('takes the context window from the catalogue when not given', async () => {
    const c = await saveConfig({ ...base, name: 'A', priority: 1 });
    expect(c.contextWindow).toBeGreaterThan(100_000);
  });
});

describe('GET /api/configs', () => {
  it('returns no sealed values and no raw keys', async () => {
    await saveConfig({ ...base, name: 'A', priority: 1 });
    const { GET } = await import('@/app/api/configs/route.app');
    const text = await (await GET()).text();
    expect(text).toContain('"credentialsSet":["apiKey"]');
    expect(text).not.toContain('enc:v');
    expect(text).not.toContain('sk-secret-123');
  });
});
