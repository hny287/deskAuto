import { expect, test } from 'vitest';
import { Artifact } from '@/lib/artifact';

test('artifacts: the agent can compose tables, charts, cards and more from known blocks', () => {
  const ok = Artifact.safeParse({
    title: 'Laptops under €1,500',
    blocks: [
      { type: 'stats', items: [{ label: 'Found', value: '12' }, { label: 'Cheapest', value: '€1,049' }] },
      { type: 'table', columns: ['Model', 'Price', 'RAM'], rows: [['XPS 14', 1399, '32 GB'], ['ThinkPad X1', 1490, '32 GB']] },
      { type: 'chart', kind: 'bar', labels: ['XPS 14', 'X1'], series: [{ name: 'Price', values: [1399, 1490] }], unit: '€' },
      { type: 'cards', items: [{ title: 'XPS 14', url: 'https://example.com/xps', badge: 'Best value' }] },
      { type: 'checklist', items: [{ text: 'Compare 4 shops', done: true }] },
      { type: 'files', items: [{ path: '/home/user/Documents/laptops.csv' }] },
      { type: 'markdown', text: '**Pick:** XPS 14' },
    ],
  });
  expect(ok.success).toBe(true);
});

test('artifacts: unknown blocks, scripts in links and oversize charts are refused', () => {
  expect(Artifact.safeParse({ title: 't', blocks: [{ type: 'html', html: '<script>' }] }).success).toBe(false);
  expect(Artifact.safeParse({ title: 't', blocks: [{ type: 'links', items: [{ title: 'x', url: 'javascript:alert(1)' }] }] }).success).toBe(false);
  expect(Artifact.safeParse({ title: 't', blocks: [{ type: 'chart', kind: 'bar', labels: ['a'], series: [1, 2, 3, 4].map((i) => ({ name: `s${i}`, values: [1] })) }] }).success).toBe(false);
});
