import { describe, expect, it } from 'vitest';
import { PROVIDERS, buildLanguageModel, missingFields, provider } from '@/lib/providers/catalog';

describe('provider catalogue', () => {
  it('has exactly the seven Phase 1 provider types', () => {
    expect(PROVIDERS.map((p) => p.id).sort()).toEqual(['anthropic', 'azure', 'bedrock', 'compatible', 'google', 'ollama', 'openai']);
  });
  it('lists missing required credentials by label', () => {
    expect(missingFields('anthropic', {})).toEqual(['API key']);
    expect(missingFields('anthropic', { apiKey: 'k' })).toEqual([]);
    expect(missingFields('azure', { apiKey: 'k' })).toEqual(['Endpoint']);
  });
  it('requires an API key for Ollama Cloud and defaults its base URL', () => {
    expect(missingFields('ollama', {})).toEqual(['API key']);
    expect(provider('ollama')?.fields.find((f) => f.key === 'baseURL')?.placeholder).toBe('https://ollama.com/api');
  });
  it('accepts either an API key or an access key pair for Bedrock', () => {
    expect(missingFields('bedrock', { region: 'us-east-1' })).toEqual(['API key or access key pair']);
    expect(missingFields('bedrock', { region: 'us-east-1', accessKeyId: 'a', secretAccessKey: 's' })).toEqual([]);
  });
  it('refuses to build a model with missing credentials', () => {
    expect(() => buildLanguageModel('openai', 'gpt-4.1', {})).toThrow('OpenAI needs: API key');
  });
  it('builds a model when credentials are complete', () => {
    expect(buildLanguageModel('openai', 'gpt-4.1', { apiKey: 'k' })).toMatchObject({ modelId: 'gpt-4.1' });
  });
  it('marks which providers can embed', () => {
    expect(provider('anthropic')?.capabilities).not.toContain('embed');
    expect(provider('azure')?.capabilities).toContain('embed');
  });
});
