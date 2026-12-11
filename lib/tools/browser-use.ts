import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { serial } from './browser';
import type { Session } from '../sessions';

/**
 * browser_use: hands a whole web task to the browser-use agent (local Browser Use sessions only), which works in
 * this session's own browser with the session's model and reports back. In the browser queue, so the agent's own
 * browser tools wait for it.
 */
export function browserUseTool(session: Session, llm: Record<string, string>) {
  return createTool({
    id: 'browser_use',
    description: 'Hand a self-contained web task to browser-use, a browser agent that works in this same browser (same tabs, cookies and logins) on its own and reports back. '
      + 'Good for long multi-page work: research across sites, comparing products, filling long forms. Describe the goal and what to report. '
      + 'It cannot ask the user or use the Vault: never put a password or secret in the task (sign in first yourself with type_secret). '
      + 'It can take minutes. Afterwards, check the page yourself with browser_read before relying on the result.',
    inputSchema: z.object({
      task: z.string().min(3).describe('The goal and what to report back, in full sentences.'),
      maxSteps: z.number().int().min(1).max(100).optional().describe('Its step budget (default 30).'),
    }),
    execute: async ({ task, maxSteps }) => serial(session.id, async () => {
      const url = session.cloud?.agentUrl;
      if (!url) return { error: 'browser_use only works in a browser session on Browser Use (local).' };
      await session.cloud!.get(); // a lost browser is replaced first, which gives a new agentUrl
      const signal = AbortSignal.any([AbortSignal.timeout(20 * 60_000), ...(session.run ? [session.run.abort.signal] : [])]);
      try {
        const r = await fetch(session.cloud!.agentUrl!, { method: 'POST', signal, body: JSON.stringify({ task, llm, maxSteps: maxSteps ?? 30, timeout: 900 }) });
        return await r.json() as { result?: string | null; success?: boolean | null; steps?: number; errors?: string[]; error?: string };
      } catch (e) {
        return { error: signal.aborted ? 'browser_use was stopped or timed out.' : `browser_use failed: ${(e as Error).message}` };
      }
    }),
  });
}
