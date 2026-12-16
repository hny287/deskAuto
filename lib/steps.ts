/** How steps read in the UI, and a session's summary for Mission control. Pure: shared by server and browser. */
import { layerOf } from './layers';
import type { SessionEvent } from './types';

export type Layer = ReturnType<typeof layerOf> | 'memory';

const SKILL_LABELS: Record<string, string> = { skill: 'Using skill', skill_read: 'Reading skill notes', skill_search: 'Searching skills' };
export const toolLabel = (name: string) => SKILL_LABELS[name] ?? name.replace('mastra_workspace_computer_', '').replace('mastra_workspace_', '').replace(/^browser_/, 'browser.');

/** The tool layer a step belongs to; the notebook counts as memory. */
export const stepLayer = (name: string): Layer => (/notebook|memory/.test(name) ? 'memory' : layerOf(name));

export function argText(args: unknown): string {
  const a = args as Record<string, unknown> | null;
  if (!a || typeof a !== 'object') return '';
  if (typeof a.command === 'string') return a.command;
  if (typeof a.url === 'string') return a.url;
  if (typeof a.text === 'string') return `"${a.text}"`;
  if (typeof a.name === 'string') return a.name;
  if (typeof a.x === 'number') return `${a.x}, ${a.y}`;
  if (typeof a.key === 'string' || Array.isArray(a.key)) return String(a.key);
  const s = JSON.stringify(a);
  return s === '{}' ? '' : s.slice(0, 80);
}

export type Pending =
  | { kind: 'ask'; callId: string; question: string; choices?: string[]; secretName?: string; at: string }
  | { kind: 'approval'; callId: string; name: string; args: unknown; at: string };

export type Summary = { steps: number; tokens: number; current: string | null; pending: Pending[] };

/** Steps and tokens so far, what the agent is doing now, and what is waiting for the user. */
export function summarize(events: SessionEvent[]): Summary {
  let steps = 0, tokens = 0;
  let current: string | null = null;
  let worked = false; // a desktop that has not run a task yet is "ready", not "done"
  const open = new Map<string, Pending>();
  for (const e of events) {
    if (e.type === 'status' && e.status === 'running') worked = true;
    if (e.type === 'usage') { steps++; tokens += e.inputTokens + e.outputTokens; }
    else if (e.type === 'tool') current = `${toolLabel(e.name)} ${argText(e.args)}`.trim();
    else if (e.type === 'ask_user') open.set(e.callId, { kind: 'ask', callId: e.callId, question: e.question, choices: e.choices, secretName: e.secretName, at: e.at });
    else if (e.type === 'approval') open.set(e.callId, { kind: 'approval', callId: e.callId, name: e.name, args: e.args, at: e.at });
    else if (e.type === 'tool_result') open.delete(e.callId);
    else if (e.type === 'status' && e.status !== 'running' && e.status !== 'waiting_for_user') {
      open.clear(); // a run that ended has nobody left waiting on an answer
      if (e.status === 'idle' && worked) current = 'Done';
    }
  }
  return { steps, tokens, current, pending: [...open.values()] };
}

/** The divider where a session came back: says what it came back on (your Chrome tab, a browser, a desktop). */
export function dividerText(e: { reason: 'reopened' | 'resumed'; where?: 'desktop' | 'browser' | 'chrome' }): string {
  if (e.reason === 'resumed') return 'Resumed after a restart';
  return e.where === 'chrome' ? 'Continued in your Chrome tab' : e.where === 'browser' ? 'Reopened in a new browser' : 'Reopened on a new desktop';
}
