// Cloudbrowser sessions created here are owned by DeskAuto, not existing
// user browsers. Closing a CDP client alone does not delete the browser.
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const API = 'https://cloudbrowser.tv/api/v1';
const WAIT_MS = 120_000;
const POLL_MS = 1000;
type Operation = { id: string; browserId: string; status: 'pending' | 'running' | 'succeeded' | 'failed' };
export type CloudbrowserAllocation = { id: string; endpoint: string; release: () => Promise<void> };

class TransportError extends Error {}

function statusError(action: string, status: number) {
  const hint = status === 401 || status === 403 ? ' Check the Cloudbrowser API key and its permissions.'
    : status === 402 || status === 429 ? ' Check browser hours, plan limits and concurrency.' : '';
  return new Error(`Cloudbrowser ${action} failed (HTTP ${status}).${hint}`);
}

/** The API key and issued CDP URL are secrets. Never propagate response
 * bodies or fetch/Playwright error text from this provider to session logs. */
async function request(key: string, method: string, path: string, action: string,
  body?: object, idempotency?: string, allowMissing = false): Promise<Record<string, unknown> | null> {
  const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
  if (body) headers['Content-Type'] = 'application/json';
  if (idempotency) headers['Idempotency-Key'] = idempotency;
  let response: Response;
  try {
    response = await fetch(API + path, {
      method, headers, redirect: 'error', signal: AbortSignal.timeout(30_000),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new TransportError(`Cloudbrowser ${action} request did not complete.`);
  }
  if (allowMissing && response.status === 404) return null;
  if (!response.ok) throw statusError(action, response.status);
  try {
    const data: unknown = await response.json();
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data as Record<string, unknown>;
  } catch {
    throw new Error(`Cloudbrowser returned an invalid ${action} response.`);
  }
}

function operation(data: Record<string, unknown> | null, action: string): Operation {
  if (!data || typeof data.id !== 'string' || !data.id || typeof data.browserId !== 'string' || !data.browserId ||
      !['pending', 'running', 'succeeded', 'failed'].includes(String(data.status))) {
    throw new Error(`Cloudbrowser returned an invalid ${action} operation.`);
  }
  return { id: data.id, browserId: data.browserId, status: data.status as Operation['status'] };
}

async function waitForOperation(key: string, initial: Operation, action: string): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  let current = initial;
  while (current.status === 'pending' || current.status === 'running') {
    if (Date.now() >= deadline) throw new Error(`Cloudbrowser ${action} did not complete in time.`);
    await delay(POLL_MS);
    const next = operation(await request(key, 'GET', `/operations/${encodeURIComponent(initial.id)}`, action), action);
    if (next.id !== initial.id || next.browserId !== initial.browserId) throw new Error(`Cloudbrowser returned a mismatched ${action} operation.`);
    current = next;
  }
  if (current.status !== 'succeeded') throw new Error(`Cloudbrowser ${action} operation failed. Check the Cloudbrowser Console.`);
}

function validEndpoint(value: unknown, browserId: string): string {
  if (typeof value === 'string') {
    try {
      const url = new URL(value);
      if (url.protocol === 'wss:' && url.hostname === 'cloudbrowser.tv' && !url.port &&
          !url.username && !url.password && url.pathname === `/connect/${browserId}` &&
          !!url.searchParams.get('token') && !url.hash) return value;
    } catch { /* never expose malformed endpoint */ }
  }
  throw new Error('Cloudbrowser returned no valid browser-scoped CDP URL.');
}

export async function allocateCloudbrowser(key: string): Promise<CloudbrowserAllocation> {
  const createKey = randomUUID();
  const name = `DeskAuto ${createKey.slice(0, 8)}`;
  const create = () => request(key, 'POST', '/browsers', 'create', { name, browserType: 'chrome', autoPause: true }, createKey);
  let data: Record<string, unknown> | null;
  try {
    try { data = await create(); }
    catch (e) {
      if (!(e instanceof TransportError)) throw e;
      // A lost response can still represent an accepted creation. Replay the
      // same key once, not a second creation.
      data = await create();
    }
  } catch (e) {
    if (e instanceof TransportError) throw new Error(`Cloudbrowser creation outcome is unconfirmed. Check the Console for ${name}; auto-pause was requested.`);
    throw e;
  }
  // From this point on we know which browser this allocation owns.
  // If the response contains the browser identity but an invalid operation,
  // we can still release that owned browser rather than leave it behind.
  if (typeof data?.browserId !== 'string' || !data.browserId) {
    throw new Error(`Cloudbrowser creation identity is unconfirmed. Check the Console for ${name}; auto-pause was requested.`);
  }
  const id = data.browserId;
  const path = `/browsers/${encodeURIComponent(id)}`;
  const deleteKey = randomUUID();
  let releasePromise: Promise<void> | undefined;
  let released = false;
  const release = () => {
    if (released) return Promise.resolve();
    releasePromise ??= (async () => {
      // Deletion revokes every grant for this owned browser. Do not leave a
      // browser running on an ambiguous CDP disconnect.
      const remove = () => request(key, 'DELETE', path, 'delete', undefined, deleteKey, true);
      let removed: Record<string, unknown> | null;
      try { removed = await remove(); }
      catch (e) {
        if (!(e instanceof TransportError)) throw e;
        removed = await remove(); // same idempotency key
      }
      if (removed !== null) {
        const op = operation(removed, 'delete');
        if (op.browserId !== id) throw new Error('Cloudbrowser returned a mismatched delete operation.');
        await waitForOperation(key, op, 'delete');
      }
      released = true;
    })().finally(() => { releasePromise = undefined; });
    return releasePromise;
  };
  try {
    const created = operation(data, 'create');
    await waitForOperation(key, created, 'create');
    const grant = await request(key, 'POST', path + '/grants', 'CDP grant', { audience: 'cdp', permission: 'control', name: 'DeskAuto' });
    const endpoint = validEndpoint(grant?.cdpUrl, id);
    return { id, endpoint, release };
  } catch (e) {
    try { await release(); }
    catch { throw new Error(`Cloudbrowser session setup failed and deletion was not confirmed. Check the Console for ${name}.`); }
    throw e;
  }
}
