import { describe, expect, it } from 'vitest';
import { exportForMac } from '../lib/mac-import';

const model = (id: string, allowMac: boolean | undefined) => ({ id, name: id, provider: 'anthropic', model: 'claude-sonnet-5-5', credentials: { apiKey: `enc:${id}` }, params: {}, priority: 0, enabled: true, vision: true, contextWindow: 200_000, allowMac });

describe('exportForMac', () => {
  it('sends models, but a key only where the owner allowed it on the Mac', () => {
    const out = exportForMac({ models: [model('a', true), model('b', false), model('c', undefined)], notes: 'Priya prefers mornings.', recipes: [{ name: 'Weekly report', text: 'Send the weekly report' }] }, (s) => s.replace('enc:', 'sk-'));
    expect(out.models.map((m) => [m.name, m.key])).toEqual([['a', 'sk-a'], ['b', undefined], ['c', undefined]]);
    expect(JSON.stringify(out)).not.toContain('enc:');
    expect(out.notes).toBe('Priya prefers mornings.');
    expect(out.recipes).toHaveLength(1);
  });
  it('disabled models are left out', () => {
    expect(exportForMac({ models: [{ ...model('x', true), enabled: false }] }, (s) => s).models).toEqual([]);
  });
});
