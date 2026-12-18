import { describe, expect, it } from 'vitest';
import type { ModelMessage } from 'ai';
import { shrinkReads, budgetFor } from '../mac/ui/src/agent/window';

const read = (i: number) => `Notes — window 7 "Q4"\n## Window "Q4"\n[${i}] button "Export"\n[${i + 1}] button "Share"`;
function convo(reads: number, shots = 0): ModelMessage[] {
  const m: ModelMessage[] = [{ role: 'user', content: 'export it' }];
  for (let i = 0; i < reads; i++) {
    m.push({ role: 'assistant', content: [{ type: 'tool-call', toolCallId: `r${i}`, toolName: 'mac_read', input: {} }] });
    m.push({ role: 'tool', content: [{ type: 'tool-result', toolCallId: `r${i}`, toolName: 'mac_read', output: { type: 'text', value: read(i * 10) } }] });
  }
  for (let i = 0; i < shots; i++) {
    m.push({ role: 'assistant', content: [{ type: 'tool-call', toolCallId: `s${i}`, toolName: 'mac_screenshot', input: {} }] });
    m.push({ role: 'tool', content: [{ type: 'tool-result', toolCallId: `s${i}`, toolName: 'mac_screenshot', output: { type: 'content', value: [{ type: 'text', text: `Screenshot s${i}` }, { type: 'image-data', data: 'AAAA', mediaType: 'image/png' }] } }] });
  }
  return m;
}
const outputs = (m: ModelMessage[]) => m.flatMap((x) => (x.role === 'tool' ? x.content : [])).map((p) => JSON.stringify((p as { output: unknown }).output));

describe('the sliding window', () => {
  it('keeps the two newest reads whole', () => {
    const out = outputs(shrinkReads(convo(9)));
    expect(out.filter((o) => o.includes('[80] button')).length + out.filter((o) => o.includes('[70] button')).length).toBe(2);
    expect(out[0]).toContain('read earlier');
  });
  it('shrinks in batches of 4, so the start stays the same across calls', () => {
    const a = JSON.stringify(shrinkReads(convo(7)).slice(0, 7));
    const b = JSON.stringify(shrinkReads(convo(8)).slice(0, 7));
    const c = JSON.stringify(shrinkReads(convo(9)).slice(0, 7));
    expect(a).toBe(b);
    expect(b).toBe(c);
  });
  it('keeps only the newest screenshot', () => {
    const out = outputs(shrinkReads(convo(0, 6)));
    expect(out.filter((o) => o.includes('image-data')).length).toBeLessThanOrEqual(4);
    expect(out[out.length - 1]).toContain('image-data');
    expect(out[0]).not.toContain('image-data');
  });
  it('budget from the context size', () => {
    expect(budgetFor(200_000)).toEqual({ soft: 120_000, hard: 160_000 });
  });
});
