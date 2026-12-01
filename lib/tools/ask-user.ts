import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { waitFor } from '../approvals';
import { setStatus, type Session } from '../sessions';

/** Pause the run and ask the user (CAPTCHAs, 2FA codes, approval for bulk or irreversible actions). */
export function askUser(session: Session) {
  return createTool({
    id: 'ask_user',
    description: 'Ask the user a question and wait for the answer. Use it for CAPTCHAs, 2FA codes, missing information, and before bulk or irreversible actions the task did not approve. Offer choices when the answer is one of a few options.',
    inputSchema: z.object({ question: z.string().min(1).max(2000), choices: z.array(z.string()).max(10).optional() }),
    execute: async ({ question, choices }, ctx) => {
      const c = ctx as { agent?: { toolCallId?: string }; toolCallId?: string } | undefined;
      const callId = c?.agent?.toolCallId ?? c?.toolCallId ?? `ask-${Date.now()}`;
      session.events.push({ type: 'ask_user', callId, question, choices });
      setStatus(session, 'waiting_for_user');
      try {
        const v = (await waitFor(callId, session.run?.abort.signal)) as { answer?: unknown };
        return { answer: String(v?.answer ?? '') };
      } finally {
        if (session.run && !session.run.abort.signal.aborted) setStatus(session, 'running');
      }
    },
  });
}
