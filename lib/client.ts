'use client';
import type { Pending } from './steps';
import type { SessionStatus } from './types';
import type { Autonomy } from './autonomy';

let base = ''; // the DeskAuto address when the app runs inside the Chrome extension; '' = this site
let token: string | null = null;
/** Inside the Chrome extension: every request goes to the connected DeskAuto. */
export function setApiBase(b: string | null) { base = (b ?? '').replace(/\/$/, ''); }
export const apiUrl = (path: string) => `${base}${path}`;
let onUnauthorized: (() => void) | null = null;
/**
 * The Chrome side panel (/ext/panel) has no cookie: it signs every request with its scoped token, kept in memory.
 * onExpired: called on a 401, so the panel can ask the extension for a new token.
 */
export function setApiToken(t: string | null, onExpired?: () => void) { token = t; onUnauthorized = onExpired ?? null; }
export const apiToken = () => token;
export const authHeaders = (): Record<string, string> => (token ? { authorization: `Bearer ${token}` } : {});

/** JSON fetch for the app's own API; throws the server's error message. */
export async function api<T = unknown>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(apiUrl(path), {
    ...rest,
    headers: { ...(json !== undefined ? { 'content-type': 'application/json' } : {}), ...authHeaders(), ...rest.headers },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (res.status === 401 && token) onUnauthorized?.();
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error((data as { error?: string } | null)?.error ?? `Request failed (${res.status})`);
  return data as T;
}

/** An open desktop, as GET /api/sessions returns it. */
export type SessionView = {
  id: string; kind: 'desktop' | 'browser'; desktop: 'docker' | 'e2b' | null; liveUrl: string | null; viewport: { width: number; height: number } | null; title: string; status: SessionStatus; profile: string | null; presetId: string | null; modelConfigId: string | null;
  integrationIds: string[] | null; streamUrl: string; lastActiveAt: number; instructions: string; runStartedAt: number | null; autonomy: Autonomy | null;
  steps: number; tokens: number; current: string | null; pending: Pending[];
  /** skills attached to the session, and the session type's own (always on) */
  skills: string[]; defaultSkill: string;
  /** the browser integration, or ext:<shareId> for a tab shared from the person's Chrome */
  browserId: string | null;
};

/** A closed session from the database. */
export type PastSession = {
  sessionId: string; title: string; status: SessionStatus; profile: string | null; presetId: string | null; modelConfigId: string | null;
  goal: string | null; steps: number; instructions?: string | null; createdAt?: string; updatedAt?: string; closedAt?: string | null;
};

export type Activity = { sessionId: string; title: string; at: string; text: string; tone: 'info' | 'needs-you' | 'error' | 'done' };

export const ago = (t: number | string | null | undefined) => {
  if (!t) return '';
  const s = Math.max(0, Math.round((Date.now() - new Date(t).getTime()) / 1000));
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m`;
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};
