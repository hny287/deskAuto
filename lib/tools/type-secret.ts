import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { readSecret } from '../secrets';
import type { Session } from '../sessions';
import { fillSecret } from './browser';

/**
 * Type a stored secret into the focused field. The model sees the person's secret names and
 * notes (in the description), never a value.
 */
export function typeSecret(session: Session, page: Parameters<typeof fillSecret>[0], available: { name: string; note: string }[] = []) {
  const list = available.length
    ? `Stored secrets: ${available.map((s) => (s.note ? `${s.name} (${s.note})` : s.name)).join('; ')}.`
    : 'No secrets are stored yet.';
  return createTool({
    id: 'type_secret',
    description: `Put a stored secret (password, token) into a field without seeing it. For a web page give the field's ref from browser_read: it is filled in one step. Without a ref it is typed into the focused field (click it first). Only click Sign in / Submit after this returns. ${list} If the one you need is not stored, use ask_user to ask the user to save it in the Vault under a name you suggest, then use that name.`,
    inputSchema: z.object({ name: z.string().min(1).max(64), ref: z.string().max(20).optional() }),
    execute: async ({ name, ref }) => {
      const value = session.userId ? await readSecret(session.userId, name) : null;
      if (value === null) return { ok: false, error: `No secret named "${name}". Ask the user for it with ask_user and secretName "${name}"; they type it into the Vault, then try again.` };
      // A web field (ref, or any browser-only session) is filled in one step, in order with the other browser
      // actions; a desktop app's focused field is typed through the keyboard (xdotool).
      if (ref || !session.sandbox) await fillSecret(page, value, ref);
      else await session.sandbox.computer.type(value);
      session.withholdNextScreenshot = true; // the next screen may show what was typed
      return { ok: true, typed: name };
    },
  });
}
