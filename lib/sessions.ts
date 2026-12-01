import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { DockerDesktopSandbox, dockerClient } from './sandbox/docker';
import { EventBuffer } from './events';
import { HttpError } from './http';
import type { SessionStatus } from './types';

export type Session = {
  id: string;
  title: string;
  status: SessionStatus;
  profile?: string;
  presetId?: string;
  modelConfigId?: string;
  sandbox: DockerDesktopSandbox;
  events: EventBuffer;
  screenshots: Map<string, Buffer>;
  lastActiveAt: number;
  run?: { abort: AbortController; startedAt: number };
};

export type NewSession = { title?: string; profile?: string; presetId?: string; modelConfigId?: string };

// The map lives on globalThis so dev hot reload keeps live desktops attached.
type State = { sessions: Map<string, Session>; reaper?: ReturnType<typeof setInterval> };
const g = globalThis as typeof globalThis & { __cua?: State };
const state: State = (g.__cua ??= { sessions: new Map() });
const sessions = state.sessions;

/** The reaper runs in whichever process holds the sessions (Next serves routes from a worker). */
function ensureReaper() {
  state.reaper ??= setInterval(() => reapIdle(Date.now()), 60_000);
  state.reaper.unref?.();
}

const maxSessions = () => Number(process.env.MAX_SESSIONS) || 3;
const idleMs = () => (Number(process.env.SESSION_IDLE_MINUTES) || 15) * 60_000;

export function setStatus(s: Session, status: SessionStatus) {
  s.status = status;
  s.events.push({ type: 'status', status });
}

export async function createSession(i: NewSession): Promise<Session> {
  if (sessions.size >= maxSessions()) throw new HttpError(429, `At most ${maxSessions()} desktops can run at once (MAX_SESSIONS).`);
  const id = randomUUID();
  const s: Session = {
    id, title: i.title?.trim() || 'Untitled session', status: 'starting',
    profile: i.profile, presetId: i.presetId, modelConfigId: i.modelConfigId,
    sandbox: new DockerDesktopSandbox({ sessionId: id, profile: i.profile }),
    events: new EventBuffer(), screenshots: new Map(), lastActiveAt: Date.now(),
  };
  sessions.set(id, s); // reserve the slot before the slow container start
  ensureReaper();
  try {
    await s.sandbox.start();
  } catch (e) {
    sessions.delete(id);
    await s.sandbox.destroy().catch(() => {});
    throw new HttpError(502, `Could not start the desktop: ${(e as Error).message}`);
  }
  setStatus(s, 'idle');
  return s;
}

export const getSession = (id: string) => sessions.get(id);
export const listSessions = () => [...sessions.values()];

export async function killSession(id: string): Promise<boolean> {
  const s = sessions.get(id);
  if (!s) return false;
  s.run?.abort.abort();
  sessions.delete(id);
  await s.sandbox.destroy().catch(() => {});
  return true;
}

/** Remove desktops idle past SESSION_IDLE_MINUTES. Sessions with a run or waiting on the user are never reaped. */
export function reapIdle(now: number): string[] {
  const ids = listSessions()
    .filter((s) => !s.run && s.status !== 'waiting_for_user' && now - s.lastActiveAt > idleMs())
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
  await Promise.all(listSessions().map((s) => killSession(s.id)));
}

/** What the browser sees: no sandbox internals. */
export async function view(s: Session) {
  return {
    id: s.id, title: s.title, status: s.status, profile: s.profile ?? null,
    presetId: s.presetId ?? null, modelConfigId: s.modelConfigId ?? null,
    streamUrl: await s.sandbox.streamUrl(), lastActiveAt: s.lastActiveAt,
  };
}
