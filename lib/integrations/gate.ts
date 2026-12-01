import { createTool } from '@mastra/core/tools';
import { waitFor } from '../approvals';
import type { EventBuffer } from '../events';

type Owner = { events: EventBuffer; run?: { abort: AbortController } };
type AnyTool = ReturnType<typeof createTool>;
export type ApprovalMode = 'ask' | 'auto';

/**
 * Tools that change something wait for the user's Allow or Deny in the step log,
 * unless the integration marks them auto. A deny goes back to the model as an error.
 */
export function gate(tool: AnyTool, mode: ApprovalMode, owner: Owner): AnyTool {
  if (mode === 'auto') return tool;
  return createTool({ // typed as the tool it wraps; schemas vary per tool
    id: tool.id,
    description: tool.description,
    inputSchema: tool.inputSchema as never,
    execute: async (input: unknown, ctx: unknown) => {
      const c = ctx as { agent?: { toolCallId?: string }; toolCallId?: string } | undefined;
      const callId = c?.agent?.toolCallId ?? c?.toolCallId ?? `approve-${Date.now()}`;
      owner.events.push({ type: 'approval', callId, name: tool.id, args: input });
      const decision = (await waitFor(callId, owner.run?.abort.signal)) as { allow?: boolean };
      if (!decision?.allow) return { ok: false, error: 'denied by user' };
      return tool.execute!(input as never, ctx as never);
    },
  }) as unknown as AnyTool;
}
