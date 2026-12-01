import { Agent } from '@mastra/core/agent';
import { Workspace } from '@mastra/core/workspace';
import { BASE_PROMPT } from './prompt-base';
import { resolveModel } from './providers/configs';
import { memory } from './storage';
import type { Session } from './sessions';
import type { Preset } from './types';

/** One Mastra agent per session: its model, its desktop as the workspace, and memory. */
export async function buildAgent(session: Session, preset?: Preset): Promise<Agent> {
  const { model } = await resolveModel('agent', { configId: session.modelConfigId, preset });
  return new Agent({
    id: `cua-${session.id}`,
    name: 'desk-agent',
    instructions: BASE_PROMPT, // the prompting task assembles preset + session instructions here
    model: model as never, // AI SDK model; Mastra bundles its own copy of the provider types
    workspace: new Workspace({
      sandbox: session.sandbox,
      tools: { mastra_workspace_execute_command: { name: 'run_command' } },
    }),
    memory: memory(),
  });
}
