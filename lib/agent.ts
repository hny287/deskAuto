import { Agent } from '@mastra/core/agent';
import { createTool } from '@mastra/core/tools';
import { Workspace } from '@mastra/core/workspace';
import type { LanguageModel } from 'ai';
import { z } from 'zod';
import { offloadLarge, pruneScreenshots, stripModelOutputCopies, withheldResults, type Prompt } from './context';
import { buildMemory } from './memory';
import { instructionsFor, readNotebook, writeNotebook } from './notebook';
import { BASE_PROMPT } from './prompt-base';
import { resolveModel } from './providers/configs';
import { askUser } from './tools/ask-user';
import { browserTools } from './tools/browser';
import { typeSecret } from './tools/type-secret';
import { integrationTools } from './integrations';
import type { Session } from './sessions';
import type { Preset } from './types';

/** Write text into the desktop through stdin (large outputs never travel as command arguments). */
async function writeIntoDesktop(session: Session, path: string, text: string) {
  const dir = path.slice(0, path.lastIndexOf('/'));
  const h = await session.sandbox.processes!.spawn(`mkdir -p '${dir}' && cat > '${path}'`);
  await h.sendStdin(text);
  await h.closeStdin();
  await h.wait();
}

function notebookTools(session: Session) {
  return {
    notebook_update: createTool({
      id: 'notebook_update',
      description: 'Replace your task notebook (Markdown): the goal, what is done, what is next, and any lists you are building. You see it on every step; keep it current.',
      inputSchema: z.object({ markdown: z.string().max(50_000) }),
      execute: async ({ markdown }) => {
        await writeNotebook(session.id, markdown);
        session.events.push({ type: 'notebook', markdown });
        return { ok: true };
      },
    }),
    notebook_read: createTool({
      id: 'notebook_read',
      description: 'Read your task notebook.',
      inputSchema: z.object({}),
      execute: async () => ({ markdown: await readNotebook(session.id) }),
    }),
  };
}

/** One Mastra agent per run: the session's model, its desktop as the workspace, memory, and our tools. */
export async function buildAgent(session: Session, preset?: Preset): Promise<Agent> {
  const { config, model } = await resolveModel('agent', { configId: session.modelConfigId, preset });
  const memory = await buildMemory({ contextWindow: config.contextWindow, agentModel: model as LanguageModel, preset });
  const offloaded = new Set<string>();
  const integrations = await integrationTools(session.integrationIds, session);
  return new Agent({
    id: `cua-${session.id}`,
    name: 'desk-agent',
    instructions: () => instructionsFor(session.id, BASE_PROMPT), // re-read each step, so the notebook is always current
    model: model as never, // AI SDK model; Mastra bundles its own copy of the provider types
    workspace: new Workspace({
      sandbox: session.sandbox,
      tools: { mastra_workspace_execute_command: { name: 'run_command' } },
    }),
    tools: { ...integrations, ...notebookTools(session), ...browserTools(session), ask_user: askUser(session), type_secret: typeSecret(session) },
    memory,
    inputProcessors: [{
      id: 'desk-context',
      // On the final prompt of every model call: newest 3 screenshots as images, big outputs as a file path + preview.
      processLLMRequest: async ({ prompt }: { prompt: Prompt }) => ({
        prompt: await offloadLarge(pruneScreenshots(withheldResults(stripModelOutputCopies(prompt), session.withheld ?? new Set())), (p, t) => writeIntoDesktop(session, p, t), offloaded),
      }),
    } as never],
  });
}
