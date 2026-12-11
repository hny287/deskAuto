import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { readSecret } from '../secrets';
import type { Session } from '../sessions';
import { currentPage } from './browser';

/**
 * Type a stored secret into the focused field. The model sees the person's secret names and
 * notes (in the description), never a value.
 */
export function typeSecret(session: Session, page: Parameters<typeof currentPage>[0], available: { name: string; note: string }[] = []) {
  const list = available.length
    ? `Stored secrets: ${available.map((s) => (s.note ? `${s.name} (${s.note})` : s.name)).join('; ')}.`
    : 'No secrets are stored yet.';
  return createTool({
    id: 'type_secret',
    description: `Type a stored secret (password, token) into the focused field without seeing it. Click the field first. ${list} If the one you need is not stored, use ask_user to ask the user to save it in the Vault under a name you suggest, then use that name.`,
    inputSchema: z.object({ name: z.string().min(1).max(64) }),
    execute: async ({ name }) => {
      const value = session.userId ? await readSecret(session.userId, name) : null;
      if (value === null) return { ok: false, error: `No secret named "${name}". Ask the user for it with ask_user and secretName "${name}"; they type it into the Vault, then try again.` };
      // a desktop types through the keyboard (xdotool); a browser session into the page's focused field
      if (session.sandbox) await session.sandbox.computer.type(value);
      else await (await currentPage(page)).keyboard.type(value);
      session.withholdNextScreenshot = true; // the next screen may show what was typed
      return { ok: true, typed: name };
    },
  });
}
