import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { DockerDesktopSandbox, dockerClient } from './sandbox/docker';
import { CloudBrowser } from './sandbox/cloud-browser';
import { browserAccount, desktopAccount } from './integrations';
import { E2BDesktopSandbox } from './sandbox/e2b';
import { defaultSkill } from './skills';
import { EventBuffer } from './events';
import { HttpError } from './http';
import { appendEvent, loadRun, saveRun, scrubEvents, updateRun } from './persist';
import { redact } from './secrets';
import { touchProfile } from './profiles';
import { closeBrowser, desktopCdp } from './tools/browser';
import { WITHHELD } from './context';
import { startPruning } from './frames';
import { summarize } from './steps';
import type { Autonomy } from './autonomy';
import type { SessionEvent, SessionKind, SessionStatus } from './types';

export type Session = {
  id: string;
  /** the person whose desktop this is */
  userId?: string;
  title: string;
  status: SessionStatus;
  profile?: string;
  presetId?: string;
  modelConfigId?: string;
  /** integrations this session may use; undefined = all enabled */
  integrationIds?: string[];
  /** desktop sessions run on a Linux desktop (sandbox); browser sessions only on a Cloudflare headless browser (cloud) */
  kind: SessionKind;
  sandbox?: DockerDesktopSandbox | E2BDesktopSandbox;
  cloud?: CloudBrowser;
  /** A browser session: stay open after a task (the browser's Integrations setting), or close (stops billing). */
  keepOpen?: boolean;
  /** the "Cloudflare browser" integration a browser session runs on */
  browserId?: string;
  /** the desktop integration (E2B) a desktop session runs on; unset = this server's Docker */
  desktopId?: string;
  /** the page size of a browser session (from its integration) */
  viewport?: { width: number; height: number };
  events: EventBuffer;
  screenshots: Map<string, Buffer>;
  lastActiveAt: number;
  run?: { abort: AbortController; startedAt: number };
  /** Your Chrome: the conversation so far (AI SDK messages), for the agent loop that runs in the extension (lib/ext-agent.ts). */
  chromeMessages?: unknown[];
  /** The agent's clipboard (lib/clipboard): what it collected in this chat, to paste. */
  clipboard?: import('./clipboard').Clip;
  /** extra instructions for this session, editable between runs */
  instructions?: string;
  /** when the agent involves the user */
  autonomy?: Autonomy;
  /** skills attached to the session (/name or the picker), in force for every run (lib/skills) */
  skills?: string[];
  /** "provider:model" of the agent's current run, for cost and usage */
  model?: string;
  /** set by type_secret: the next screenshot is kept out of the log, storage and the model's view */
  withholdNextScreenshot?: boolean;
  /** tool call ids whose screenshots were withheld */
  withheld?: Set<string>;
  /** values typed where they should not be (password fields): blanked from the log like vault secrets */
  sensitive?: Set<string>;
};

export type NewSession = { userId?: string; title?: string; profile?: string; presetId?: string; modelConfigId?: string; integrationIds?: string[]; autonomy?: Autonomy; kind?: SessionKind; browserId?: string; desktopId?: string; skills?: string[] };

// The map lives on globalThis so dev hot reload keeps live desktops attached.
type State = { sessions: Map<string, Session>; reaper?: ReturnType<typeof setInterval> };
const g = globalThis as typeof globalThis & { __cua?: State };
const state: State = (g.__cua ??= { sessions: new Map() });
const sessions = state.sessions;

/** The reaper runs in whichever process holds the sessions (Next serves routes from a worker). */
function ensureReaper() {
  state.reaper ??= setInterval(() => reapIdle(Date.now()), 60_000);
  state.reaper.unref?.();
  startPruning(); // replay pictures older than 30 days
}

/** How many may be open at once, per kind: desktops (MAX_SESSIONS; Docker and E2B) and browser-only sessions (MAX_BROWSER_SESSIONS). */
export const sessionLimits = () => ({ desktop: Number(process.env.MAX_SESSIONS) || 3, browser: Number(process.env.MAX_BROWSER_SESSIONS) || 30 });
const idleMs = () => (Number(process.env.SESSION_IDLE_MINUTES) || 15) * 60_000;

export function setStatus(s: Session, status: SessionStatus) {
  s.status = status;
  s.events.push({ type: 'status', status });
  void updateRun(s.id, { status }).catch(() => {}); // keeps the run row's status current, so a crash knows what to resume
}

/** restore: used when resuming after a restart — same session id (same memory thread) and its past events. */
export async function createSession(i: NewSession, restore?: { id: string; history: SessionEvent[]; reason?: 'reopened' | 'resumed' }): Promise<Session> {
  const kind: SessionKind = i.kind === 'browser' ? 'browser' : 'desktop';
  const max = sessionLimits()[kind];
  if ([...sessions.values()].filter((x) => x.kind === kind).length >= max) {
    throw new HttpError(429, kind === 'browser' ? `At most ${max} browser sessions can run at once (MAX_BROWSER_SESSIONS).` : `At most ${max} desktops can run at once (MAX_SESSIONS).`);
  }
  // ext:<shareId> = a tab the person shared from their own Chrome (the extension); no integration, no viewport
  const shareId = kind === 'browser' && i.browserId?.startsWith('ext:') ? i.browserId.slice(4) : undefined;
  if (shareId !== undefined && !i.userId) throw new HttpError(400, 'Sign in to use your Chrome.');
  const account = shareId !== undefined
    ? { id: i.browserId!, name: 'Your Chrome', provider: 'extension' as const, spec: { provider: 'extension' as const, userId: i.userId!, shareId }, viewport: undefined }
    : kind === 'browser' ? await browserAccount(i.browserId) : null;
  const remote = kind === 'desktop' && i.desktopId ? await desktopAccount(i.desktopId) : null;
  if (kind === 'desktop' && i.desktopId && !remote) throw new HttpError(400, 'That desktop provider is not available: check it on the Integrations page.');
  if (remote) i = { ...i, profile: undefined }; // profiles are Docker volumes on this server
  if (kind === 'browser') {
    if (!account) throw new HttpError(400, 'No cloud browser is set up: add a Cloudflare browser on the Integrations page.');
    i = { ...i, profile: undefined, browserId: account.id }; // profiles are Chrome profiles on a desktop; a cloud browser starts clean
  }
  if (i.profile && listSessions().some((x) => x.profile === i.profile)) {
    throw new HttpError(409, `A desktop is already open on the "${i.profile}" profile. Two desktops cannot share one profile.`);
  }
  const id = restore?.id ?? randomUUID();
  const s: Session = {
    id, userId: i.userId, title: i.title?.trim() || 'Untitled session', status: 'starting',
    profile: i.profile, presetId: i.presetId, modelConfigId: i.modelConfigId, integrationIds: i.integrationIds,
    kind, browserId: i.browserId, desktopId: remote?.id, viewport: account?.viewport, keepOpen: account && 'keepOpen' in account ? account.keepOpen : undefined, skills: i.skills?.length ? [...new Set(i.skills)] : undefined,
    ...(account ? { cloud: new CloudBrowser(account.spec, account.viewport, shareId === undefined ? {} : {
      // The person's tab went away: stop the task and say why (killSession aborts the run).
      onGone: (message) => { s.events.push({ type: 'error', message }); void killSession(id); },
    }) }
      : { sandbox: remote ? new E2BDesktopSandbox({ sessionId: id, apiKey: remote.apiKey }) : new DockerDesktopSandbox({ sessionId: id, profile: i.profile }) }),
    events: new EventBuffer(restore?.history), screenshots: new Map(), lastActiveAt: Date.now(),
  };
  // The agent's clipboard comes back with the session (its last clipboard event).
  const clip = [...(restore?.history ?? [])].reverse().find((e) => e.type === 'clipboard');
  if (clip?.type === 'clipboard') s.clipboard = { columns: clip.columns, rows: clip.rows, text: clip.text };
  // Screenshots withheld after type_secret stay withheld after a restart.
  for (const e of restore?.history ?? []) if (e.type === 'tool_result' && e.summary === WITHHELD) (s.withheld ??= new Set()).add(e.callId);
  sessions.set(id, s); // reserve the slot before the slow container start
  ensureReaper();
  try {
    // The session is a database row from the start; reopening keeps its goal, steps and instructions.
    const prev = restore ? await loadRun(id) : null;
    s.instructions = prev?.instructions || undefined;
    s.autonomy = i.autonomy ?? prev?.autonomy ?? undefined;
    await saveRun({
      sessionId: id, userId: s.userId ?? null, title: s.title, profile: s.profile ?? null, presetId: s.presetId ?? null, modelConfigId: s.modelConfigId ?? null,
      integrationIds: s.integrationIds ?? null, instructions: s.instructions ?? '', goal: prev?.goal ?? null, status: 'starting', steps: prev?.steps ?? 0,
      autonomy: s.autonomy ?? null, kind, browserId: s.browserId ?? null, desktopId: s.desktopId ?? null, skills: s.skills ?? [],
    });
    if (s.profile) await touchProfile(s.userId, s.profile);
  } catch (e) {
    sessions.delete(id);
    throw e;
  }
  s.events.subscribe((e) => appendEvent(id, e));
  if (restore?.reason) { // marks where the new desktop's (browser's, tab's) activity starts
    const k = sessionKindForSkills(s);
    s.events.push({ type: 'desktop', reason: restore.reason, where: k === 'chrome' ? 'chrome' : k === 'browser' ? 'browser' : 'desktop' });
  }
  try {
    await (s.cloud ?? s.sandbox!).start();
  } catch (e) {
    sessions.delete(id);
    await (s.cloud ?? s.sandbox!).destroy().catch(() => {});
    const message = `Could not start the ${kind === 'browser' ? 'cloud browser' : 'desktop'}: ${(e as Error).message}`;
    // the row must not stay "starting": it is a past session that failed, with the reason in its log
    s.events.push({ type: 'error', message });
    await updateRun(id, { status: 'error', closed: true }).catch(() => {});
    throw new HttpError(502, message);
  }
  if (!s.run) setStatus(s, 'idle'); // a run may already have started while the desktop came up
  return s;
}

export const getSession = (id: string) => sessions.get(id);

/** Which built-in skills fit a session: desktop (Docker), e2b, browser (cloud/local) or chrome (a shared tab). */
export function sessionKindForSkills(s: Pick<Session, 'kind' | 'browserId' | 'sandbox'>): 'desktop' | 'e2b' | 'browser' | 'chrome' {
  if (s.kind === 'browser') return s.browserId?.startsWith('ext:') ? 'chrome' : 'browser';
  return s.sandbox instanceof E2BDesktopSandbox ? 'e2b' : 'desktop';
}

/**
 * For a Your Chrome session (browserId ext:<shareId>): the shared tab's current page, from the extension relay, so
 * the agent starts where the person is. Only the session owner's own share; undefined for any other session.
 */
export function chromeTab(s: Pick<Session, 'browserId' | 'userId'>): { url?: string; title?: string } | undefined {
  if (!s.browserId?.startsWith('ext:')) return undefined;
  const relay = (globalThis as { __ext?: { tabs(userId: string): { shareId: string; title: string; url: string }[] } }).__ext;
  const t = s.userId ? relay?.tabs(s.userId).find((x) => x.shareId === s.browserId!.slice(4)) : undefined;
  return t ? { url: t.url, title: t.title } : {};
}

/** The session's browser for the browser tools: the desktop's Chrome, or its cloud browser. */
export const cdpFor = (s: Session) => (s.cloud ? () => s.cloud!.get() : desktopCdp(s.sandbox as DockerDesktopSandbox));
/** Whether the agent gets the browser_* tools: a cloud browser, or the Chrome on this server's Docker desktops (not E2B's). */
export const hasBrowser = (s: Session) => !!s.cloud || s.sandbox instanceof DockerDesktopSandbox;

/**
 * A value that must not stay in the log (a password typed where only type_secret belongs): blanked in
 * the live log, in stored events, and in everything the run logs after this.
 */
export async function markSensitive(s: Session, value: string): Promise<void> {
  if (value.length < 4) return;
  (s.sensitive ??= new Set()).add(value);
  for (const e of s.events.since(0)) Object.assign(e, redact(e, [value]));
  await scrubEvents(s.id, value).catch((err) => console.error('[cua] could not scrub the log:', (err as Error).message));
}
/** Open desktops; with userId, only that person's. */
export const listSessions = (userId?: string) => [...sessions.values()].filter((s) => !userId || s.userId === userId);

/** A person's own open session, else a 404 (other people's desktops are invisible). */
export function ownSession(id: string, userId: string): Session {
  const s = sessions.get(id);
  if (!s || (s.userId && s.userId !== userId)) throw new HttpError(404, 'No such session.');
  return s;
}

/** Close a desktop. A user close ends its run for good; a shutdown (keepRun) leaves it to resume on restart. */
export async function killSession(id: string, o: { keepRun?: boolean } = {}): Promise<boolean> {
  const s = sessions.get(id);
  if (!s) return false;
  const hadRun = !!s.run;
  s.run?.abort.abort();
  sessions.delete(id);
  // A user close ends the session (kept in the database as closed); a shutdown leaves it open to resume.
  if (!o.keepRun) await updateRun(id, { ...(hadRun ? { status: 'stopped' as const } : {}), closed: true }).catch(() => {});
  await s.cloud?.destroy().catch(() => {}); // ends the remote browser before the connection goes
  await closeBrowser(id);
  await s.sandbox?.destroy().catch(() => {});
  return true;
}

/**
 * Remove desktops idle past SESSION_IDLE_MINUTES. Sessions with a run or waiting on the user are never reaped, and
 * neither are browser sessions: a browser stays connected until the person closes it (a cloud one closes when its
 * task ends, lib/runs.ts endOfTask).
 */
export function reapIdle(now: number): string[] {
  const ids = listSessions()
    .filter((s) => s.kind !== 'browser' && !s.run && s.status !== 'waiting_for_user' && now - s.lastActiveAt > idleMs())
    .map((s) => s.id);
  for (const id of ids) void killSession(id);
  return ids;
}

/** Remove containers left by a crash: any `cua.session` container not in activeIds. */
export async function cleanupOrphans(activeIds: string[]): Promise<number> {
  const keep = new Set(activeIds);
  const docker = dockerClient();
  const list = await docker.listContainers({ all: true, filters: { label: ['cua.session'] } });
  const orphans = list.filter((c) => !keep.has(c.Labels['cua.session']));
  await Promise.all(orphans.map((c) => docker.getContainer(c.Id).remove({ force: true }).catch(() => {})));
  return orphans.length;
}

/**
 * Exit hook: remove every desktop container synchronously. Next.js exits on SIGTERM before
 * async cleanup can finish, and the process that exits may not be the worker holding the
 * session map, so this goes by the container label instead of the in-memory list.
 * ponytail: assumes one app instance per Docker host (single user), so every cua.session container is ours.
 */
export function removeAllSync(): void {
  try {
    const ids = String(execFileSync('docker', ['ps', '-aq', '--filter', 'label=cua.session'], { timeout: 10_000 })).split('\n').filter(Boolean);
    if (ids.length) execFileSync('docker', ['rm', '-f', ...ids], { stdio: 'ignore', timeout: 20_000 });
  } catch { /* leftovers go at next boot */ }
}

export async function shutdownAll(): Promise<void> {
  await Promise.all(listSessions().map((s) => killSession(s.id, { keepRun: true })));
}

/**
 * The live view through the app's own port (server.mjs proxies /live/<id>/ to the desktop's noVNC).
 * It moved from /vnc/: browsers had cached an older noVNC's scripts there, which broke the newer one.
 */
async function viewerUrl(s: Session): Promise<string> {
  // A desktop still starting has no viewer yet: listing it must not fail the whole list.
  if (!s.sandbox) return ''; // browser sessions are watched through /api/sessions/<id>/page.jpg
  try { s.sandbox.info(); } catch { return ''; }
  if (s.sandbox instanceof E2BDesktopSandbox) return s.sandbox.streamUrl(false); // E2B's own noVNC; the viewer sets view_only
  const query = new URL(await s.sandbox.streamUrl()).search.slice(1);
  return `/live/${s.id}/vnc.html?${query}&path=${encodeURIComponent(`live/${s.id}/websockify`)}`;
}

/** What the browser sees: no sandbox internals. */
export async function view(s: Session) {
  return {
    id: s.id, kind: s.kind, desktop: s.sandbox instanceof E2BDesktopSandbox ? 'e2b' : s.sandbox ? 'docker' : null, viewport: s.viewport ?? null, liveUrl: s.cloud?.liveUrl ?? null, title: s.title, status: s.status, profile: s.profile ?? null,
    presetId: s.presetId ?? null, modelConfigId: s.modelConfigId ?? null, integrationIds: s.integrationIds ?? null,
    streamUrl: await viewerUrl(s), lastActiveAt: s.lastActiveAt, instructions: s.instructions ?? '',
    autonomy: s.autonomy ?? null, runStartedAt: s.run?.startedAt ?? null, ...summarize(s.events.since(0)),
    browserId: s.browserId ?? null, skills: s.skills ?? [], defaultSkill: defaultSkill(sessionKindForSkills(s)), // attached skills (lib/skills); the default is always on
  };
}

export type Activity = { sessionId: string; title: string; at: string; text: string; tone: 'info' | 'needs-you' | 'error' | 'done' };

/** Notable moments across open desktops, newest first: questions, finishes, errors. */
export function activity(userId: string, limit = 30): Activity[] {
  const out: Activity[] = [];
  for (const s of listSessions(userId)) {
    let worked = false;
    for (const e of s.events.since(0)) {
      if (e.type === 'status' && e.status === 'running') worked = true;
      const base = { sessionId: s.id, title: s.title, at: e.at };
      if (e.type === 'ask_user') out.push({ ...base, text: `asked: ${e.question}`, tone: 'needs-you' });
      else if (e.type === 'approval') out.push({ ...base, text: `wants approval for ${e.name}`, tone: 'needs-you' });
      else if (e.type === 'error') out.push({ ...base, text: e.message, tone: 'error' });
      else if (e.type === 'compaction') out.push({ ...base, text: `compacted its memory (${e.before} → ${e.after} messages)`, tone: 'info' });
      else if (e.type === 'status' && e.status === 'idle' && worked) out.push({ ...base, text: 'finished its task', tone: 'done' });
      else if (e.type === 'status' && e.status === 'running') out.push({ ...base, text: 'started working', tone: 'info' });
    }
  }
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}
