/**
 * A browser-only session's browser: Cloudflare Browser Run (headless Chrome) over the DevTools protocol.
 * One remote browser per session, kept alive while the session is open, closed when it ends.
 * Docs: https://developers.cloudflare.com/browser-run/cdp/
 */
import { chromium, type Browser } from 'playwright-core';

const KEEP_ALIVE_MS = 600_000; // Browser Run closes a browser after this much inactivity (max 20 min)
const HEARTBEAT_MS = 60_000; // a CDP command this often keeps it alive while the agent waits on the user

/** Whether browser-only runs are configured (CF_ACCOUNT_ID + CF_API_TOKEN with "Browser Rendering - Edit"). */
export const cloudBrowserReady = () => !!(process.env.CF_ACCOUNT_ID && process.env.CF_API_TOKEN);

export class CloudBrowser {
  private browser?: Browser;
  private connecting?: Promise<Browser>;
  private beat?: NodeJS.Timeout;
  /** set when the remote browser was lost and a fresh one replaced it (open pages and logins are gone) */
  replaced = false;

  /** endpoint/headers are for tests; by default Cloudflare's acquire endpoint with the API token. */
  constructor(private o: { endpoint?: string; headers?: Record<string, string> } = {}) {}

  private endpoint() {
    if (this.o.endpoint) return { url: this.o.endpoint, headers: this.o.headers ?? {} };
    const { CF_ACCOUNT_ID: account, CF_API_TOKEN: token } = process.env;
    if (!account || !token) throw new Error('Browser runs are not set up: CF_ACCOUNT_ID and CF_API_TOKEN are missing.');
    return {
      url: `wss://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/browser-run/devtools/browser?keep_alive=${KEEP_ALIVE_MS}`,
      headers: { Authorization: `Bearer ${token}` },
    };
  }

  /** The session's browser; a lost one (expired, Cloudflare restart) is replaced by a fresh one. */
  async get(): Promise<Browser> {
    if (this.browser?.isConnected()) return this.browser;
    const lost = !!this.browser;
    this.connecting ??= (async () => {
      const { url, headers } = this.endpoint();
      const b = await chromium.connectOverCDP(url, { headers, timeout: 30_000 });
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

  /** Ends the remote browser itself (disconnecting alone would leave it running until keep_alive runs out). */
  async destroy(): Promise<void> {
    clearInterval(this.beat);
    const b = this.browser;
    this.browser = undefined;
    if (!b?.isConnected()) return;
    await b.newBrowserCDPSession().then((c) => c.send('Browser.close')).catch(() => {});
    await b.close().catch(() => {});
  }
}
