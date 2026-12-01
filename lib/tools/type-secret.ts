import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { readSecret } from '../secrets';
import type { Session } from '../sessions';

/** Type a stored secret into the focused field. The model only ever sees the secret's name. */
export function typeSecret(session: Session) {
  return createTool({
    id: 'type_secret',
    description: 'Type a stored secret (password, token) into the focused field without seeing it. Click the field first. Use the secret name the user gave you.',
    inputSchema: z.object({ name: z.string().min(1).max(64) }),
    execute: async ({ name }) => {
      const value = await readSecret(name);
      if (value === null) return { ok: false, error: `No secret named "${name}". Ask the user to add it under Settings, or to take over and type it.` };
      await session.sandbox.computer.type(value);
      session.withholdNextScreenshot = true; // the next screen may show what was typed
      return { ok: true, typed: name };
    },
  });
}
