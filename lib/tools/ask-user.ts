import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { waitFor } from '../approvals';
import { setStatus, type Session } from '../sessions';

/**
 * Pause the run and ask the user. The user cannot see the desktop and answers by tapping:
 * questions come with quick-reply choices, and passwords go straight into the Vault (secretName).
 */
export function askUser(session: Session) {
  return createTool({
    id: 'ask_user',
    description: 'Ask the user a question and wait for the answer. The user cannot see your desktop: say what you need in words. Give 2-5 short choices (quick replies), most likely first, whenever you can anticipate the answers; the user taps one, writes their own, or says "Decide yourself". To get a password or token, set secretName (e.g. "linkedin_password"): the user types it into the Vault and the answer only confirms it is saved; then use type_secret with that name.',
    inputSchema: z.object({
      question: z.string().min(1).max(2000),
      choices: z.array(z.string().min(1).max(120)).max(6).optional().describe('Quick replies, most likely first'),
      secretName: z.string().regex(/^[A-Za-z][\w.-]{0,63}$/).optional().describe('Ask for a password or token, saved in the Vault under this name'),
    }),
    execute: async ({ question, choices, secretName }, ctx) => {
      const c = ctx as { agent?: { toolCallId?: string }; toolCallId?: string } | undefined;
      const callId = c?.agent?.toolCallId ?? c?.toolCallId ?? `ask-${Date.now()}`;
      session.events.push({ type: 'ask_user', callId, question, choices, secretName });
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
