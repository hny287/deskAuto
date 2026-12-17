/**
 * DeskAuto as an MCP server: tools another platform (Claude, Cursor, another agent) uses to start and drive
 * tasks here. Every tool acts as the person whose API key was used, on their own sessions only.
 */
import { createTool } from '@mastra/core/tools';
import { checkSessionSkills, defaultSkills, kindOfNewSession, listSkills } from '../skills';
import { parseAttached } from '../skills/rules';
import { z } from 'zod';
import type { User } from '../auth';
import { AUTONOMY } from '../autonomy';
import { answer as answerWait } from '../approvals';
import { HttpError } from '../http';
import { listIntegrations } from '../integrations';
import { listClosed, loadEvents, loadRun } from '../persist';
import { listProfiles } from '../profiles';
import { listPresets, listTemplates } from '../prompts';
import { listConfigs } from '../providers/configs';
import { startRun, stopRun } from '../runs';
import { putSecret } from '../secrets';
import { createSession, getSession, killSession, listSessions, ownSession, sessionKindForSkills, view } from '../sessions';
import { summarize, toolLabel } from '../steps';
import type { SessionEvent } from '../types';

const short = (v: unknown, n = 160) => { const s = typeof v === 'string' ? v : JSON.stringify(v ?? ''); return s.length > n ? `${s.slice(0, n)}…` : s; };

/** The agent's words, its latest notebook and what it is waiting for, from a session's events. */
function digest(events: SessionEvent[]) {
  const sum = summarize(events);
  let lastMessage = '', notebook = '';
  for (const e of events) {
    if (e.type === 'user') lastMessage = '';
    else if (e.type === 'text') lastMessage += e.delta;
    else if (e.type === 'notebook') notebook = e.markdown;
  }
  return {
    steps: sum.steps, tokens: sum.tokens, current: sum.current,
    waiting_for_you: sum.pending.map((p) => p.kind === 'ask'
      ? { call_id: p.callId, kind: 'question', question: p.question, choices: p.choices ?? [], needs_secret: p.secretName ? { vault_name: p.secretName } : undefined }
      : { call_id: p.callId, kind: 'approval', wants_to_run: toolLabel(p.name), args: short(p.args, 400) }),
    last_message: lastMessage.trim().slice(-4000), notebook: notebook.slice(0, 4000),
  };
}

export function deskTools(user: User, base: string) {
  const link = (id: string) => `${base}/s/${id}`;
  /** An open session of this person, or (for reading) a past one. */
  const mine = async (id: string) => {
    const open = getSession(id);
    if (open) return { open: ownSession(id, user.id) };
    const row = await loadRun(id);
    if (!row || row.userId !== user.id) throw new HttpError(404, 'No such session.');
    return { row };
  };

  return {
    list_options: createTool({
      id: 'list_options',
      description: 'What a task can use: models, presets, task templates, profiles, browsers and desktops (with the ids start_task takes), and the autonomy levels.',
      inputSchema: z.object({}),
      execute: async () => {
        const ints = await listIntegrations();
        return {
          models: (await listConfigs()).filter((c) => c.enabled).map((c) => ({ id: c.id, name: c.name, provider: c.provider, model: c.model, sees_images: c.vision })),
          presets: (await listPresets()).map((p) => ({ id: p.id, name: p.name, default: p.isDefault })),
          templates: (await listTemplates()).map((t) => ({ id: t.id, name: t.name, body: t.body })),
          profiles: (await listProfiles(user.id)).map((p) => p.name),
          browsers: ints.filter((i) => i.kind === 'browser' && i.enabled).map((i) => ({ id: i.id, name: i.name, provider: (i.config as { provider?: string }).provider ?? 'cloudflare' })),
          desktops: [{ id: null, name: 'This server (Docker, Ubuntu GNOME)' }, ...ints.filter((i) => i.kind === 'desktop' && i.enabled).map((i) => ({ id: i.id, name: `${i.name} (E2B)` }))],
          autonomy: AUTONOMY.map((a) => ({ value: a.value, label: a.label })),
        };
      },
    }),

    start_task: createTool({
      id: 'start_task',
      description: 'Start a task: a new session (a desktop, or a browser only) with the agent working on it. Returns the session id and a link to watch it. Then poll get_session; answer its questions with answer.',
      inputSchema: z.object({
        task: z.string().min(1).max(20_000).describe('What the agent should do, in plain words. Start it with /skill-name to attach skills (list_skills).'),
        title: z.string().max(120).optional(),
        runs_on: z.enum(['desktop', 'browser']).optional().describe('desktop (default) or browser (needs a browser integration)'),
        browser_id: z.string().optional().describe('Which browser integration (list_options); default: the first.'),
        desktop_id: z.string().optional().describe('An E2B desktop integration (list_options); default: this server.'),
        profile: z.string().regex(/^[\w-]{1,40}$/).optional().describe('Desktop profile that keeps logins and files'),
        model_id: z.string().optional(),
        preset_id: z.string().optional(),
        autonomy: z.enum(['blocked', 'irreversible', 'often']).optional().describe('When the agent involves you; default blocked (only when truly blocked)'),
      }),
      execute: async (i) => {
        // /skill-name at the start attaches skills: checked before a desktop or browser starts
        const all = await listSkills();
        const parsed = parseAttached(i.task, (n) => all.some((x) => x.name === n));
        const skills = await checkSessionSkills(parsed.names, kindOfNewSession({ kind: i.runs_on ?? 'desktop', browserId: i.browser_id, desktopId: i.desktop_id }));
        const task = parsed.text || 'Continue with the attached skills.';
        const s = await createSession({
          userId: user.id, title: i.title ?? task.split(/\s+/).slice(0, 7).join(' '), kind: i.runs_on ?? 'desktop',
          browserId: i.browser_id, desktopId: i.desktop_id, skills, profile: i.profile, modelConfigId: i.model_id, presetId: i.preset_id, autonomy: i.autonomy,
        });
        await startRun(s.id, task);
        return { session_id: s.id, url: link(s.id), status: s.status, runs_on: s.kind };
      },
    }),

    list_skills: createTool({
      id: 'list_skills',
      description: 'Skills the agent can use: built-in and your team\'s. Attach one to a task by starting its text with /skill-name.',
      inputSchema: z.object({}),
      execute: async () => ({ skills: (await listSkills()).map((x) => ({ name: x.name, description: x.description, builtin: x.builtin })) }),
    }),

    list_sessions: createTool({
      id: 'list_sessions',
      description: 'Your open sessions (and, with include_closed, recent past ones), newest first.',
      inputSchema: z.object({ include_closed: z.boolean().optional() }),
      execute: async ({ include_closed }) => {
        const open = await Promise.all(listSessions(user.id).map(async (s) => {
          const v = await view(s);
          return { session_id: s.id, title: s.title, runs_on: s.kind, status: v.pending.length ? 'waiting_for_you' : v.status, steps: v.steps, current: v.current, url: link(s.id), open: true };
        }));
        const closed = include_closed ? (await listClosed(user.id, 20)).map((r) => ({ session_id: r.sessionId, title: r.title, runs_on: r.kind ?? 'desktop', status: r.status, steps: r.steps, url: link(r.sessionId), open: false, closed_at: r.closedAt })) : [];
        return { sessions: [...open, ...closed] };
      },
    }),

    get_session: createTool({
      id: 'get_session',
      description: 'A session now: status, what it is doing, the questions or approvals waiting for you (with call_id for answer), the agent’s latest message and its notebook.',
      inputSchema: z.object({ session_id: z.string() }),
      execute: async ({ session_id }) => {
        const m = await mine(session_id);
        if (m.open) {
          const d = digest(m.open.events.since(0));
          const skills = [...defaultSkills(sessionKindForSkills(m.open)), ...(m.open.skills ?? [])]; // in force for its runs
          return { session_id, title: m.open.title, runs_on: m.open.kind, status: d.waiting_for_you.length ? 'waiting_for_you' : m.open.status, open: true, url: link(session_id), skills, ...d };
        }
        const d = digest(await loadEvents(session_id));
        return { session_id, title: m.row!.title, runs_on: m.row!.kind ?? 'desktop', status: m.row!.status, open: false, url: link(session_id), ...d, waiting_for_you: [] };
      },
    }),

    get_steps: createTool({
      id: 'get_steps',
      description: 'The latest steps of a session (what the agent did, said and asked), oldest first.',
      inputSchema: z.object({ session_id: z.string(), limit: z.number().int().min(1).max(200).optional() }),
      execute: async ({ session_id, limit }) => {
        const m = await mine(session_id);
        const events = m.open ? m.open.events.since(0) : await loadEvents(session_id);
        const out: Record<string, unknown>[] = [];
        let text = '';
        const flush = () => { if (text.trim()) out.push({ said: text.trim().slice(0, 2000) }); text = ''; };
        for (const e of events) {
          if (e.type === 'text') { text += e.delta; continue; }
          flush();
          if (e.type === 'user') out.push({ at: e.at, you: e.text.slice(0, 2000) });
          else if (e.type === 'tool') out.push({ at: e.at, did: toolLabel(e.name), args: short(e.args) });
          else if (e.type === 'tool_result') out.push({ at: e.at, result: e.ok ? 'ok' : 'failed', summary: short(e.summary, 300) });
          else if (e.type === 'ask_user') out.push({ at: e.at, asked: e.question, choices: e.choices });
          else if (e.type === 'status') out.push({ at: e.at, status: e.status });
          else if (e.type === 'error') out.push({ at: e.at, error: e.message });
        }
        flush();
        return { session_id, steps: out.slice(-(limit ?? 40)) };
      },
    }),

    send_message: createTool({
      id: 'send_message',
      description: 'Give an open session its next task or a follow-up (when it is not running). To answer a question it asked, use answer.',
      inputSchema: z.object({ session_id: z.string(), text: z.string().min(1).max(20_000) }),
      execute: async ({ session_id, text }) => {
        await startRun(ownSession(session_id, user.id).id, text);
        return { ok: true, url: link(session_id) };
      },
    }),

    answer: createTool({
      id: 'answer',
      description: 'Answer what a session is waiting for (get_session → waiting_for_you): a question (answer, or "Decide yourself"), an approval (allow true/false), or a password request (secret_value: saved to your Vault, never shown to the agent).',
      inputSchema: z.object({
        session_id: z.string(), call_id: z.string().optional().describe('Default: the oldest thing waiting'),
        answer: z.string().max(5000).optional(), allow: z.boolean().optional(), secret_value: z.string().max(2000).optional(),
      }),
      execute: async ({ session_id, call_id, answer, allow, secret_value }) => {
        const s = ownSession(session_id, user.id);
        const pending = summarize(s.events.since(0)).pending;
        const p = call_id ? pending.find((x) => x.callId === call_id) : pending[0];
        if (!p) throw new HttpError(404, 'Nothing is waiting for an answer in that session.');
        let value: { answer: string } | { allow: boolean };
        if (p.kind === 'approval') {
          if (typeof allow !== 'boolean') throw new HttpError(400, 'This is an approval: send allow true or false.');
          value = { allow };
        } else if (p.secretName && secret_value) {
          await putSecret(user.id, p.secretName, secret_value, p.question.slice(0, 200));
          value = { answer: `Saved in the Vault as "${p.secretName}". Use type_secret with that name.` };
        } else {
          if (!answer?.trim()) throw new HttpError(400, p.secretName ? `This asks for a secret: send secret_value (saved to the Vault as "${p.secretName}").` : 'Send an answer.');
          value = { answer: answer.trim() };
        }
        if (!answerWait(p.callId, value)) throw new HttpError(404, 'Nothing is waiting for that answer anymore.');
        return { ok: true, answered: p.callId };
      },
    }),

    stop_session: createTool({
      id: 'stop_session',
      description: 'Stop the agent in a session. A desktop, a local browser or Your Chrome stays open for a new task; a cloud browser session closes.',
      inputSchema: z.object({ session_id: z.string() }),
      execute: async ({ session_id }) => { stopRun(ownSession(session_id, user.id).id); return { ok: true }; },
    }),

    close_session: createTool({
      id: 'close_session',
      description: 'Close a session: its desktop or browser ends; it stays under Sessions and can be reopened.',
      inputSchema: z.object({ session_id: z.string() }),
      execute: async ({ session_id }) => { await killSession(ownSession(session_id, user.id).id); return { ok: true }; },
    }),

    reopen_session: createTool({
      id: 'reopen_session',
      description: 'Reopen a past session on a fresh desktop or browser, with the same notebook and memory. Then send_message.',
      inputSchema: z.object({ session_id: z.string() }),
      execute: async ({ session_id }) => {
        if (getSession(session_id)) throw new HttpError(409, 'This session is already open.');
        const r = await loadRun(session_id);
        if (!r || r.userId !== user.id) throw new HttpError(404, 'No such session.');
        const s = await createSession(
          { userId: user.id, title: r.title, profile: r.profile ?? undefined, presetId: r.presetId ?? undefined, modelConfigId: r.modelConfigId ?? undefined,
            integrationIds: r.integrationIds ?? undefined, autonomy: r.autonomy ?? undefined, kind: r.kind, browserId: r.browserId ?? undefined, desktopId: r.desktopId ?? undefined },
          { id: session_id, history: await loadEvents(session_id), reason: 'reopened' },
        );
        return { ok: true, session_id: s.id, url: link(s.id), status: s.status };
      },
    }),
  };
}

export const MCP_INSTRUCTIONS = `DeskAuto runs AI agents on their own computers: a full Linux desktop, or a browser only. Start work with start_task (list_options shows models, profiles, browsers and desktops), then poll get_session every few seconds. When status is waiting_for_you, answer with answer (a question, an approval, or a password as secret_value, which goes to the Vault). A cloud browser session (Cloudflare, Browserbase, Browser Use cloud) closes itself when the task ends unless its Integrations setting keeps it open; a desktop, a local browser (Playwright, Browser Use local) and Your Chrome stay open for send_message follow-ups, with their pages and logins, until closed or idle for 15 minutes. Every session has a url a person can open to watch it live.`;
