/**
 * A browser-only session's browser, from one of six providers. Each gives Playwright a browser to drive and is
 * ended explicitly when the session ends (disconnecting alone leaves most of them running and billing):
 *
 * - cloudflare:  Browser Run. REST POST .../browser-run/devtools/browser → sessionId; CDP; DELETE.
 *                https://developers.cloudflare.com/browser-run/get-started/
 * - browserbase: POST /v1/sessions → connectUrl (CDP); live view from /debug; POST status REQUEST_RELEASE.
 *                https://docs.browserbase.com/reference/api/create-a-session
 * - browseruse:  POST /api/v4/browsers → cdpUrl + liveUrl; PATCH { action: 'stop' }.
 *                https://docs.browser-use.com/cloud/api-v4/browsers/create-browser-session
 * - cloudbrowser: REST create operation, browser-scoped CDP grant, DELETE operation at task end.
 *                 https://cloudbrowser.tv/docs/api
 * - playwright:  Desk's own Playwright server container (lib/sandbox/playwright-server.ts); every connection
 *                is a fresh browser in that one container, closed with the connection.
 * - browseruse-local: the local Browser Use container (lib/sandbox/browseruse-server.ts): a headless Chromium per
 *                session (CDP), plus the browser-use agent the session's agent can hand web tasks to (agentUrl).
 */
import { chromium, type Browser } from 'playwright-core';
import { playwrightEndpoint } from './playwright-server';
import { browserUseServer } from './browseruse-server';
import { allocateCloudbrowser } from './cloudbrowser-provider';

export type BrowserProvider = 'cloudflare' | 'browserbase' | 'browseruse' | 'cloudbrowser' | 'playwright' | 'browseruse-local';
export type Viewport = { width: number; height: number };
export type BrowserSpec =
  | { provider: 'cloudflare'; accountId: string; token: string }
  | { provider: 'browserbase'; apiKey: string; projectId?: string }
  | { provider: 'browseruse'; apiKey: string }
  | { provider: 'cloudbrowser'; apiKey: string }
  | { provider: 'playwright' }
  | { provider: 'browseruse-local' }
  | { provider: 'test'; endpoint: string }; // any CDP browser, for tests

const KEEP_ALIVE_MS = 600_000; // Cloudflare closes a browser after this much inactivity (max 20 min)
const HEARTBEAT_MS = 60_000; // a CDP command this often keeps it alive while the agent waits on the user
export const PROVIDER_NAME: Record<BrowserProvider, string> = { cloudflare: 'Cloudflare Browser Run', browserbase: 'Browserbase', browseruse: 'Browser Use', cloudbrowser: 'Cloudbrowser', playwright: 'Playwright (local)', 'browseruse-local': 'Browser Use (local)' };

/** The provider's own error, in words (most answer JSON with errors[].message, message or detail). */
export function providerError(provider: BrowserProvider, status: number, body: string, hint?: string): string {
  let msg = '';
  try {
    const j = JSON.parse(body) as { errors?: { message?: string }[]; message?: string; detail?: unknown; error?: unknown };
    msg = (j.errors ?? []).map((e) => e.message).filter(Boolean).join('; ') || (typeof j.message === 'string' ? j.message : '')
      || (typeof j.detail === 'string' ? j.detail : '') || (typeof j.error === 'string' ? j.error : '');
  } catch { /* not JSON */ }
  msg ||= body.slice(0, 200) || 'no details';
  const name = PROVIDER_NAME[provider];
  if (status === 401 || status === 403) return `${name} refused the credentials (${status}: ${msg}).${hint ? ` ${hint}` : ''}`;
  if (status === 402) return `${name}: no credit or spending limit reached (402: ${msg}).`;
  if (status === 429) return `${name} limit reached (429: ${msg}): too many browsers at once, or the plan's browser time is used up.`;
  return `${name} error (${status}: ${msg}).`;
}
/** Kept for the Cloudflare messages and tests. */
export const cloudflareError = (status: number, body: string, accountId?: string) =>
  providerError('cloudflare', status, body, `It needs the permission Browser Run → Edit (Read is not enough; older docs call it Browser Rendering - Edit), with account ${accountId ?? ''} included under Account Resources.`);

type Acquired = { connect: () => Promise<Browser>; release: () => Promise<void> };

export class CloudBrowser {
  private browser?: Browser;
  private connecting?: Promise<Browser>;
  private beat?: NodeJS.Timeout;
  private release?: () => Promise<void>;
  /** the provider's session id (for its own dashboards) */
  sessionId?: string;
  /** an embeddable live view of the browser, when the provider has one (Browserbase, Browser Use) */
  liveUrl?: string;
  /** DevTools for the first tab (Cloudflare) */
  devtoolsUrl?: string;
  /** browseruse-local: where to send a task for the browser-use agent, on this session's browser */
  agentUrl?: string;
  /** set when the remote browser was lost and a fresh one replaced it (open pages and logins are gone) */
  replaced = false;

  /** Legacy shapes ({ accountId, token } = Cloudflare; { endpoint } = test) are still accepted. */
  constructor(spec: BrowserSpec | { accountId: string; token: string } | { endpoint: string }, private viewport?: Viewport) {
    this.spec = 'provider' in spec ? spec : 'endpoint' in spec ? { provider: 'test', endpoint: spec.endpoint } : { provider: 'cloudflare', ...spec };
  }
  private spec: BrowserSpec;
  get provider(): BrowserSpec['provider'] { return this.spec.provider; }

  private async json(provider: BrowserProvider, r: Response, hint?: string) {
    const body = await r.text();
    if (!r.ok) throw new Error(providerError(provider, r.status, body, hint));
    return JSON.parse(body) as Record<string, unknown>;
  }

  /** A new browser at the provider: how to connect to it, and how to end it. */
  private async acquire(): Promise<Acquired> {
    const s = this.spec;
    const timeout = AbortSignal.timeout(30_000);
    const cdp = (url: string, headers: Record<string, string> = {}) => () => chromium.connectOverCDP(url, { headers, timeout: 30_000 });
    switch (s.provider) {
      case 'test':
        return { connect: cdp(s.endpoint), release: async () => {} };
      case 'cloudflare': {
        const api = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(s.accountId)}/browser-run`;
        const auth = { Authorization: `Bearer ${s.token}` };
        const j = await this.json('cloudflare', await fetch(`${api}/devtools/browser?keep_alive=${KEEP_ALIVE_MS}&targets=true`, { method: 'POST', headers: auth, signal: timeout }),
          `It needs the permission Browser Run → Edit (Read is not enough; older docs call it Browser Rendering - Edit), with account ${s.accountId} included under Account Resources.`);
        const c = (j.sessionId ? j : (j.result ?? {})) as { sessionId?: string; targets?: { devtoolsFrontendUrl?: string }[] };
        if (!c.sessionId) throw new Error('Cloudflare Browser Run returned no session id.');
        const id = c.sessionId;
        this.sessionId = id;
        this.devtoolsUrl = c.targets?.find((t) => t.devtoolsFrontendUrl)?.devtoolsFrontendUrl;
        return {
          connect: cdp(`wss://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(s.accountId)}/browser-run/devtools/browser/${encodeURIComponent(id)}`, auth),
          release: async () => { await fetch(`${api}/devtools/browser/${encodeURIComponent(id)}`, { method: 'DELETE', headers: auth }).catch(() => {}); },
        };
      }
      case 'browserbase': {
        const api = 'https://api.browserbase.com/v1/sessions';
        const auth = { 'X-BB-API-Key': s.apiKey, 'content-type': 'application/json' };
        const j = await this.json('browserbase', await fetch(api, {
          method: 'POST', headers: auth, signal: timeout,
          body: JSON.stringify({ ...(s.projectId ? { projectId: s.projectId } : {}), timeout: 21_600, ...(this.viewport ? { browserSettings: { viewport: this.viewport } } : {}) }),
        }), 'Check the API key (and project ID) on the Browserbase dashboard.');
        const id = String(j.id ?? '');
        if (!id || typeof j.connectUrl !== 'string') throw new Error('Browserbase returned no session.');
        this.sessionId = id;
        const debug = await fetch(`${api}/${encodeURIComponent(id)}/debug`, { headers: auth }).then((r) => (r.ok ? r.json() : null), () => null) as { debuggerFullscreenUrl?: string } | null;
        this.liveUrl = debug?.debuggerFullscreenUrl;
        return {
          connect: cdp(j.connectUrl),
          release: async () => { await fetch(`${api}/${encodeURIComponent(id)}`, { method: 'POST', headers: auth, body: JSON.stringify({ status: 'REQUEST_RELEASE' }) }).catch(() => {}); },
        };
      }
      case 'browseruse': {
        const api = 'https://api.browser-use.com/api/v4/browsers';
        const auth = { 'X-Browser-Use-API-Key': s.apiKey, 'content-type': 'application/json' };
        const j = await this.json('browseruse', await fetch(api, {
          method: 'POST', headers: auth, signal: timeout,
          body: JSON.stringify({ timeout: 240, ...(this.viewport ? { browserScreenWidth: this.viewport.width, browserScreenHeight: this.viewport.height } : {}) }),
        }), 'Check the API key on the Browser Use dashboard.');
        const id = String(j.id ?? '');
        if (!id || typeof j.cdpUrl !== 'string') throw new Error('Browser Use returned no browser.');
        this.sessionId = id;
        this.liveUrl = typeof j.liveUrl === 'string' ? j.liveUrl : undefined;
        return {
          connect: cdp(j.cdpUrl),
          release: async () => { await fetch(`${api}/${encodeURIComponent(id)}`, { method: 'PATCH', headers: auth, body: JSON.stringify({ action: 'stop' }) }).catch(() => {}); },
        };
      }
      case 'cloudbrowser': {
        const { id, endpoint, release } = await allocateCloudbrowser(s.apiKey);
        this.sessionId = id;
        // The owner sees the real desktop in Cloudbrowser’s authenticated
        // Console. Do not create or embed an extra share link.
        return { connect: cdp(endpoint), release };
      }
      case 'playwright': {
        const endpoint = await playwrightEndpoint();
        let b: Browser | undefined;
        return {
          connect: async () => (b = await chromium.connect(endpoint, { timeout: 30_000 })),
          release: async () => { await b?.close().catch(() => {}); }, // ends this browser; the container stays for other tasks
        };
      }
      case 'browseruse-local': {
        const srv = await browserUseServer();
        const j = await this.json('browseruse-local', await fetch(`${srv.api}/browsers`, { method: 'POST', body: JSON.stringify(this.viewport ?? {}), signal: timeout }));
        const id = String(j.id ?? '');
        if (!id || !j.port) throw new Error('The local Browser Use server returned no browser.');
        this.sessionId = id;
        this.agentUrl = `${srv.api}/browsers/${id}/run`;
        return {
          connect: cdp(`http://127.0.0.1:${srv.hostPort(Number(j.port))}`),
          release: async () => { await fetch(`${srv.api}/browsers/${id}`, { method: 'DELETE' }).catch(() => {}); },
        };
      }
    }
  }

  /** The session's browser; a lost one (expired, provider restart) is replaced by a fresh one. */
  async get(): Promise<Browser> {
    if (this.browser?.isConnected()) return this.browser;
    const lost = !!this.browser;
    this.connecting ??= (async () => {
      // A disconnected Cloudbrowser session can still be running and billed.
      // Confirm deletion of DeskAuto’s previous allocation before replacing it.
      if (this.spec.provider === 'cloudbrowser' && this.release) await this.end();
      const a = await this.acquire();
      this.release = a.release;
      const b = await a.connect().catch(async (e: Error) => {
        if (this.spec.provider === 'cloudbrowser') {
          try { await this.end(); }
          catch { throw new Error('Could not connect to Cloudbrowser; deletion was not confirmed. Check the Cloudbrowser Console.'); }
          throw new Error('Could not connect to the Cloudbrowser browser. The allocation was released.');
        }
        await this.end();
        throw new Error(`Could not connect to the ${PROVIDER_NAME[this.spec.provider === 'test' ? 'playwright' : this.spec.provider]} browser: ${this.scrub(e.message).split('\n')[0]}`);
      });
      if (lost) this.replaced = true;
      this.browser = b;
      return b;
    })().finally(() => { this.connecting = undefined; });
    return this.connecting;
  }

  /** Playwright's messages carry the request (URL and headers): never pass a key or token on. */
  private scrub(msg: string) {
    const s = this.spec as { token?: string; apiKey?: string };
    let out = msg;
    for (const secret of [s.token, s.apiKey]) if (secret) out = out.split(secret).join('[secret]');
    return out.replace(/(apiKey|token|signingKey)=[^&\s]+/gi, '$1=[secret]');
  }

  async start(): Promise<void> {
    await this.get();
    if (this.spec.provider !== 'cloudflare') return; // the others have no idle timeout while connected
    this.beat = setInterval(() => {
      const b = this.browser;
      if (b?.isConnected()) void b.newBrowserCDPSession().then((c) => c.send('Browser.getVersion').finally(() => c.detach())).catch(() => {});
    }, HEARTBEAT_MS);
    this.beat.unref();
  }

  private async end(): Promise<void> {
    const r = this.release;
    if (r) {
      await r();
      if (this.release === r) this.release = undefined;
    }
  }

  /** End the provider's browser (so it stops using browser time and a concurrency slot), then disconnect. */
  async destroy(): Promise<void> {
    clearInterval(this.beat);
    // A stop can arrive while the provider is creating the browser. Wait for
    // our owned allocation to settle before releasing it.
    if (this.spec.provider === 'cloudbrowser' && this.connecting) await this.connecting.catch(() => {});
    const b = this.browser;
    this.browser = undefined;
    if (this.spec.provider === 'test' && b?.isConnected()) await b.newBrowserCDPSession().then((c) => c.send('Browser.close')).catch(() => {});
    try { await this.end(); }
    finally { await b?.close().catch(() => {}); }
  }
}
