import { describe, expect, it, test } from 'vitest';
import { stepLayer, summarize, toolLabel } from '@/lib/steps';
import type { SessionEvent } from '@/lib/types';

let seq = 0;
const ev = (e: Record<string, unknown>) => ({ seq: ++seq, at: '2026-12-01T10:00:00Z', ...e }) as SessionEvent;

test('summarize counts steps and tokens, tracks the current step and what is waiting', () => {
  const s = summarize([
    ev({ type: 'status', status: 'running' }),
    ev({ type: 'tool', callId: 'a', name: 'mastra_workspace_execute_command', args: { command: 'ls' } }),
    ev({ type: 'tool_result', callId: 'a', ok: true, summary: 'ok' }),
    ev({ type: 'usage', inputTokens: 100, outputTokens: 20, step: 1 }),
    ev({ type: 'ask_user', callId: 'q1', question: 'Code?', choices: ['A', 'B'] }),
    ev({ type: 'approval', callId: 'p1', name: 'crm_delete', args: { id: 1 } }),
    ev({ type: 'tool_result', callId: 'p1', ok: true, summary: 'denied' }),
    ev({ type: 'usage', inputTokens: 50, outputTokens: 5, step: 2 }),
  ]);
  expect(s).toMatchObject({ steps: 2, tokens: 175, current: 'execute_command ls' });
  expect(s.pending).toEqual([{ kind: 'ask', callId: 'q1', question: 'Code?', choices: ['A', 'B'], at: '2026-12-01T10:00:00Z' }]);
});

test('a finished run leaves nothing pending and reads as done', () => {
  const s = summarize([ev({ type: 'status', status: 'running' }), ev({ type: 'ask_user', callId: 'q', question: '?' }), ev({ type: 'status', status: 'idle' })]);
  expect(s.pending).toEqual([]);
  expect(s.current).toBe('Done');
});

test('labels and layers', () => {
  expect(toolLabel('mastra_workspace_computer_left_click')).toBe('left_click');
  expect(toolLabel('browser_click')).toBe('browser.click');
  expect(stepLayer('notebook_update')).toBe('memory');
  expect(stepLayer('mastra_workspace_computer_screenshot')).toBe('screen');
});

test('a desktop that has not worked yet is not done', () => {
  expect(summarize([ev({ type: 'status', status: 'starting' }), ev({ type: 'status', status: 'idle' })]).current).toBeNull();
});

describe('where a session came back', () => {
  it('says what it is: your Chrome tab, a browser, or a desktop', async () => {
    const { dividerText } = await import('@/lib/steps');
    expect(dividerText({ reason: 'reopened', where: 'chrome' })).toBe('Continued in your Chrome tab');
    expect(dividerText({ reason: 'reopened', where: 'browser' })).toBe('Reopened in a new browser');
    expect(dividerText({ reason: 'reopened', where: 'desktop' })).toBe('Reopened on a new desktop');
    expect(dividerText({ reason: 'reopened' })).toBe('Reopened on a new desktop'); // older events
    expect(dividerText({ reason: 'resumed', where: 'chrome' })).toBe('Resumed after a restart');
  });
});
