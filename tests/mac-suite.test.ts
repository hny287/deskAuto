import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { scoreTask, runSuite, type SuiteTask } from '../mac/ui/src/agent/suite';

const task: SuiteTask = { id: 'notes-export', app: 'Notes', text: 'Export the note as PDF', allow: ['Export', 'File', 'Save', 'Export as PDF'], check: { kind: 'ax', query: 'Saved' } };

describe('the Mac task suite', () => {
  it('the task file has 40 tasks with checks', () => {
    const tasks = JSON.parse(readFileSync('eval/mac-tasks.json', 'utf8')) as SuiteTask[];
    expect(tasks).toHaveLength(40);
    expect(new Set(tasks.map((t) => t.id)).size).toBe(40);
    for (const t of tasks) expect(['ax', 'file', 'script'].includes(t.check.kind)).toBe(true);
  });
  it('the scorer counts wrong-target actions from the trace', () => {
    const s = scoreTask(task, [
      { type: 'tool_result', ok: true, summary: 'Chose File › Export as PDF… → sheet "Save" opened' },
      { type: 'tool_result', ok: true, summary: 'Clicked [9] button "Save" → sheet "Save" closed' },
      { type: 'tool_result', ok: true, summary: 'Clicked [4] button "Delete Note" → 1 item changed' },
    ], true);
    expect(s).toMatchObject({ success: true, steps: 3, wrongTarget: 1 });
  });
  it('the suite refuses irreversible tasks without the owner flag', async () => {
    const ran: string[] = [];
    const out = await runSuite([{ ...task, id: 'mail-send', irreversible: true }, task], { ownerAllowsIrreversible: false, run: async (t) => { ran.push(t.id); return { status: 'done', events: [], checked: true }; } });
    expect(ran).toEqual(['notes-export']);
    expect(out.results[0]).toMatchObject({ id: 'mail-send', skipped: 'needs the owner flag for irreversible steps' });
    expect(out.summary).toMatchObject({ ran: 1, passed: 1, wrongTarget: 0 });
  });
});
