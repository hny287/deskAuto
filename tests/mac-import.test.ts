import { describe, expect, it } from 'vitest';
import { exportForMac } from '../lib/mac-import';

const model = (id: string, allowMac: boolean | undefined) => ({ id, name: id, provider: 'anthropic', model: 'claude-sonnet-5-5', credentials: { apiKey: `enc:${id}` }, params: {}, priority: 0, enabled: true, vision: true, contextWindow: 200_000, allowMac });

describe('exportForMac', () => {
  it('sends models, but a key only where the owner allowed it on the Mac', () => {
    const out = exportForMac({ models: [model('a', true), model('b', false), model('c', undefined)], notes: 'Priya prefers mornings.', recipes: [{ name: 'Weekly report', text: 'Send the weekly report' }] }, (s) => s.replace('enc:', 'sk-'), { keys: true });
    expect(out.models.map((m) => [m.name, m.key])).toEqual([['a', 'sk-a'], ['b', undefined], ['c', undefined]]);
    expect(JSON.stringify(out)).not.toContain('enc:');
    expect(out.notes).toBe('Priya prefers mornings.');
    expect(out.recipes).toHaveLength(1);
  });
  it('disabled models are left out', () => {
    expect(exportForMac({ models: [{ ...model('x', true), enabled: false }] }, (s) => s).models).toEqual([]);
  });
});

describe('who may get keys', () => {
  it('keys go only to owners and admins (the models are shared)', () => {
    const m = { id: 'a', name: 'a', provider: 'anthropic', model: 'x', credentials: { apiKey: 'enc:a' }, params: {}, priority: 0, enabled: true, vision: true, contextWindow: 1, allowMac: true };
    expect(exportForMac({ models: [m] }, (s) => s, { keys: false }).models[0].key).toBeUndefined();
    expect(exportForMac({ models: [m] }, (s) => s, { keys: true }).models[0].key).toBe('enc:a');
  });
});
