import { Agent } from '@mastra/core/agent';
import { createTool } from '@mastra/core/tools';
import { Workspace } from '@mastra/core/workspace';
import type { LanguageModel } from 'ai';
import { z } from 'zod';
import { dropEarlierReasoning, dropEmptyImages, offloadLarge, pruneScreenshots, stripModelOutputCopies, withheldResults, type Prompt, markCache } from './context';
import { buildMemory } from './memory';
import { instructionsFor, readNotebook, writeNotebook } from './notebook';
import { assemblePrompt } from './prompts';
import { gate } from './integrations/gate';
import { listSecrets, redact, secretValues } from './secrets';
import { resolveModel } from './providers/configs';
import { askUser } from './tools/ask-user';
import { browserTools, pageTools } from './tools/browser';
import { typeSecret } from './tools/type-secret';
import { browserUseTool } from './tools/browser-use';
import { present } from './tools/present';
import { markSensitive, cdpFor, hasBrowser, chromeTab, sessionKindForSkills } from './sessions';
import { attachedInstructions, defaultSkills, recipesFor, skillsForRun, toMastra } from './skills';
import { traceSecrets, tracing } from './tracing';
import { E2BDesktopSandbox } from './sandbox/e2b';
import { integrationTools } from './integrations';
import type { Session } from './sessions';
import type { Preset } from './types';
import type { Autonomy } from './autonomy';

/** Write text into the desktop through stdin (large outputs never travel as command arguments). */
async function writeIntoDesktop(session: Session, path: string, text: string) {
  if (!session.sandbox) return; // browser sessions keep big outputs inline (offloading needs a desktop)
  const sb = session.sandbox;
  if (sb instanceof E2BDesktopSandbox) { await sb.writeFile(path, text).catch((e: Error) => session.events.push({ type: 'error', message: `Could not save a large output to ${path}: ${e.message}` })); return; }
  const dir = path.slice(0, path.lastIndexOf('/'));
  // a failed save only loses the full copy (the model still gets the preview): report it, never fail the run
  const fail = (why: string) => session.events.push({ type: 'error', message: `Could not save a large output to ${path}: ${why}` });
  try {
    const h = await sb.trusted.spawnTrusted(`mkdir -p '${dir}' && cat > '${path}'`);
    await h.sendStdin(text);
    await h.closeStdin();
    const r = await h.wait();
    if (r.exitCode !== 0) fail(r.stderr.trim() || `exit ${r.exitCode}`);
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
  }
}

export function notebookTools(session: Session) {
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

/**
 * A run's skills: the built-ins that fit the session plus every team skill (the agent sees them all and loads one with
 * the skill tool), and the attached ones in full for its instructions: the session type's own skill, then those
 * attached with /name or the picker. Names that no longer exist are returned in `missing`.
 */
export async function skillsForSession(session: Session) {
  const kind = sessionKindForSkills(session);
  const all = await skillsForRun(kind);
  // Your Chrome: the recipes recorded for the shared tab's site come from the start (lib/recipes)
  const recipes = kind === 'chrome' ? recipesFor(chromeTab(session)?.url, all).map((r) => r.name) : [];
  const { text, missing } = attachedInstructions([...defaultSkills(kind), ...recipes, ...(session.skills ?? [])], all);
  return { skills: all.map(toMastra), instructions: text, missing };
}

/** The run's full instructions: the base prompt for the session type, preset, session instructions, attached skills, notebook. */
export async function runInstructions(session: Session, preset?: Preset, autonomy?: Autonomy, runSkills?: Awaited<ReturnType<typeof skillsForSession>>): Promise<string> {
  const skills = runSkills ?? await skillsForSession(session);
  const base = assemblePrompt({ preset, sessionInstructions: session.instructions, autonomy: autonomy ?? session.autonomy ?? preset?.autonomy, kind: session.kind, desktop: session.sandbox instanceof E2BDesktopSandbox ? 'e2b' : undefined, chrome: chromeTab(session) });
  return instructionsFor(session.id, base + (skills.instructions ? `\n\n${skills.instructions}` : ''));
}

/** One Mastra agent per run: the session's model, its desktop as the workspace, memory, and our tools. */
export async function buildAgent(session: Session, preset?: Preset): Promise<Agent> {
  const { config, model, creds } = await resolveModel('agent', { configId: session.modelConfigId, preset });
  session.model = `${config.provider}:${config.model}`;
  const memory = await buildMemory({ contextWindow: config.contextWindow, agentModel: model as LanguageModel, preset });
  const offloaded = new Set<string>();
  const integrationIds = session.integrationIds ?? (preset?.integrations?.length ? preset.integrations : undefined);
  const autonomy = session.autonomy ?? preset?.autonomy ?? 'blocked';
  const integrations = await integrationTools(integrationIds, session, autonomy);
  const overrides = preset?.toolOverrides ?? {};
  // Preset tool rules: turn tools off, or make them ask first. Mastra's own desktop/shell tools can only be turned off.
  type AnyTool = Parameters<typeof gate>[0];
  const page = { id: session.id, cdp: cdpFor(session), onSensitive: (v: string) => markSensitive(session, v), viewport: session.viewport, yours: session.browserId?.startsWith('ext:') };
  const own: Record<string, AnyTool> = {
    ...integrations, ...notebookTools(session), ...(hasBrowser(session) ? browserTools(page) : {}), ...(session.cloud ? pageTools(page) : {}), ...(session.cloud?.provider === 'browseruse-local' ? { browser_use: browserUseTool(session, { provider: config.provider, model: config.model, ...creds }) } : {}), ask_user: askUser(session), present: present(), type_secret: typeSecret(session, page, session.userId ? await listSecrets(session.userId).catch(() => []) : []),
  } as Record<string, AnyTool>;
  const runSkills = await skillsForSession(session);
  const tools = Object.fromEntries(Object.entries(own)
    .filter(([name]) => overrides[name]?.enabled !== false)
    .map(([name, t]) => [name, overrides[name]?.requireApproval ? gate(t, 'ask', session) : t]));
  const workspaceTools = Object.fromEntries(Object.entries(overrides)
    .filter(([name, o]) => name.startsWith('mastra_workspace_') && o.enabled === false)
    .map(([name]) => [name, { enabled: false }]));
  traceSecrets(await secretValues(session.userId).catch(() => []));
  const offload = (p: Prompt) => (session.sandbox ? offloadLarge(p, (path, t) => writeIntoDesktop(session, path, t), offloaded) : Promise.resolve(p));
  const agent = new Agent({
    id: `cua-${session.id}`,
    name: 'desk-agent',
    // Fixed for the whole run so the prompt cache holds (lib/context.ts markCache); the notebook's later
    // changes reach the model through its own notebook_update calls, and the next run starts from the new notebook.
    instructions: await runInstructions(session, preset, autonomy, runSkills),
    // Skills the agent may load with the skill tool (Mastra adds skill, skill_search, skill_read and the list of skills).
    skills: runSkills.skills,
    model: model as never, // AI SDK model; Mastra bundles its own copy of the provider types
    // A desktop session's workspace gives Mastra's screen and shell tools; a browser session has none.
    ...(session.sandbox ? { workspace: new Workspace({
      sandbox: session.sandbox,
      tools: { mastra_workspace_execute_command: { name: 'run_command' }, ...workspaceTools },
    }) } : {}),
    tools,
    memory,
    inputProcessors: [{
      id: 'desk-context',
      // On the final prompt of every model call: newest 3 screenshots as images, big outputs as a file path + preview.
      // Stored secret values are replaced with [secret] wherever they appear (e.g. a field value from browser_read).
      processLLMRequest: async ({ prompt }: { prompt: Prompt }) => ({
        prompt: markCache(redact(await offload(pruneScreenshots(dropEmptyImages(withheldResults(stripModelOutputCopies(dropEarlierReasoning(prompt)), session.withheld ?? new Set())))), await secretValues(session.userId))),
      }),
    } as never],
  });
  agent.__registerMastra(tracing()); // runs are traced (lib/tracing.ts)
  return agent;
}
