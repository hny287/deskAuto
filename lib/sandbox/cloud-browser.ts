/**
 * A browser-only session's browser: Cloudflare Browser Run (headless Chrome).
 * Follows https://developers.cloudflare.com/browser-run/get-started/: the session is created over REST
 * (it returns a sessionId and each tab's devtoolsFrontendUrl), Playwright connects to that session over CDP,
 * and the session is ended with DELETE. Kept alive while the Desk session is open.
 */
import { chromium, type Browser } from 'playwright-core';

const KEEP_ALIVE_MS = 600_000; // Browser Run closes a browser after this much inactivity (max 20 min)
const HEARTBEAT_MS = 60_000; // a CDP command this often keeps it alive while the agent waits on the user
const API = 'https://api.cloudflare.com/client/v4/accounts';

type Account = { accountId: string; token: string };
type Created = { sessionId?: string; targets?: { id: string; devtoolsFrontendUrl?: string }[] };

/** Cloudflare's own error, in words (the API answers { success: false, errors: [{ code, message }] }). */
export function cloudflareError(status: number, body: string, accountId?: string): string {
  let msg = '';
  try { msg = ((JSON.parse(body) as { errors?: { message?: string }[] }).errors ?? []).map((e) => e.message).filter(Boolean).join('; '); } catch { /* not JSON */ }
  msg ||= body.slice(0, 200) || 'no details';
  if (status === 401 || status === 403) {
    return `Cloudflare refused the token (${status}: ${msg}). It needs the permission Browser Run → Edit (Read is not enough; older docs call it Browser Rendering - Edit), with account ${accountId ?? ''} included under Account Resources.`;
  }
  if (status === 429) return `Cloudflare limit reached (429: ${msg}): too many browsers at once, or the account's daily browser time is used up.`;
  return `Cloudflare Browser Run error (${status}: ${msg}).`;
}

export class CloudBrowser {
  private browser?: Browser;
  private connecting?: Promise<Browser>;
  private beat?: NodeJS.Timeout;
  /** the Browser Run session (REST), for DELETE */
  sessionId?: string;
  /** DevTools for the session's first tab, as Browser Run returns it */
  devtoolsUrl?: string;
  /** set when the remote browser was lost and a fresh one replaced it (open pages and logins are gone) */
  replaced = false;

  /** A Cloudflare account (from a "Cloudflare browser" integration); endpoint is for tests (any CDP browser). */
  constructor(private o: Account | { endpoint: string }) {}

  private cf(path: string, init: RequestInit = {}): Promise<Response> {
    const a = this.o as Account;
    return fetch(`${API}/${encodeURIComponent(a.accountId)}/browser-run/${path}`, {
      ...init, headers: { Authorization: `Bearer ${a.token}` }, signal: AbortSignal.timeout(30_000),
    });
  }

  /** A new Browser Run session: its CDP address. */
  private async acquire(): Promise<{ url: string; headers: Record<string, string> }> {
    if ('endpoint' in this.o) return { url: this.o.endpoint, headers: {} };
    const r = await this.cf(`devtools/browser?keep_alive=${KEEP_ALIVE_MS}&targets=true`, { method: 'POST' });
    const body = await r.text();
    if (!r.ok) throw new Error(cloudflareError(r.status, body, this.o.accountId));
    const j = JSON.parse(body) as Created & { result?: Created };
    const c = j.sessionId ? j : j.result ?? {};
    if (!c.sessionId) throw new Error(`Cloudflare Browser Run returned no session id: ${body.slice(0, 200)}`);
    this.sessionId = c.sessionId;
    this.devtoolsUrl = c.targets?.find((t) => t.devtoolsFrontendUrl)?.devtoolsFrontendUrl;
    return {
      url: `wss://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(this.o.accountId)}/browser-run/devtools/browser/${encodeURIComponent(this.sessionId)}`,
      headers: { Authorization: `Bearer ${this.o.token}` },
    };
  }

  /** The session's browser; a lost one (expired, Cloudflare restart) is replaced by a fresh one. */
  async get(): Promise<Browser> {
    if (this.browser?.isConnected()) return this.browser;
    const lost = !!this.browser;
    this.connecting ??= (async () => {
      const { url, headers } = await this.acquire();
      const b = await chromium.connectOverCDP(url, { headers, timeout: 30_000 }).catch(async (e: Error) => {
        await this.end();
        // Playwright's message carries the request headers: never pass the token on
        const token = 'token' in this.o ? this.o.token : '';
        throw new Error(`Could not connect to the Cloudflare browser: ${(token ? e.message.split(token).join('[secret]') : e.message).split('\n')[0]}`);
      });
      if (lost) this.replaced = true;
      this.browser = b;
      return b;
    })().finally(() => { this.connecting = undefined; });
    return this.connecting;
  }

  async start(): Promise<void> {
    await this.get();
    this.beat = setInterval(() => {
      const b = this.browser;
      if (b?.isConnected()) void b.newBrowserCDPSession().then((c) => c.send('Browser.getVersion').finally(() => c.detach())).catch(() => {});
    }, HEARTBEAT_MS);
    this.beat.unref();
  }

  /** End the Browser Run session (DELETE), so it stops using browser time and a concurrency slot. */
  private async end(): Promise<void> {
    const id = this.sessionId;
    this.sessionId = undefined;
    if (id && !('endpoint' in this.o)) await this.cf(`devtools/browser/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {});
  }

  async destroy(): Promise<void> {
    clearInterval(this.beat);
    const b = this.browser;
    this.browser = undefined;
    // A test endpoint has no REST session: close that browser over CDP instead.
    if ('endpoint' in this.o && b?.isConnected()) await b.newBrowserCDPSession().then((c) => c.send('Browser.close')).catch(() => {});
    await this.end();
    await b?.close().catch(() => {});
  }
}
