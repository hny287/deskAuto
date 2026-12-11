/**
 * A browser-only session's browser: Cloudflare Browser Run (headless Chrome) over the DevTools protocol.
 * One remote browser per session, kept alive while the session is open, closed when it ends.
 * Docs: https://developers.cloudflare.com/browser-run/cdp/
 */
import { chromium, type Browser } from 'playwright-core';

const KEEP_ALIVE_MS = 600_000; // Browser Run closes a browser after this much inactivity (max 20 min)
const HEARTBEAT_MS = 60_000; // a CDP command this often keeps it alive while the agent waits on the user

export class CloudBrowser {
  private browser?: Browser;
  private connecting?: Promise<Browser>;
  private beat?: NodeJS.Timeout;
  /** set when the remote browser was lost and a fresh one replaced it (open pages and logins are gone) */
  replaced = false;

  /** A Cloudflare account (from a "Cloudflare browser" integration); endpoint is for tests (any CDP browser). */
  constructor(private o: { accountId: string; token: string } | { endpoint: string }) {}

  private endpoint(): { url: string; headers: Record<string, string> } {
    if ('endpoint' in this.o) return { url: this.o.endpoint, headers: {} };
    return {
      url: `wss://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(this.o.accountId)}/browser-run/devtools/browser?keep_alive=${KEEP_ALIVE_MS}`,
      headers: { Authorization: `Bearer ${this.o.token}` },
    };
  }

  /** The session's browser; a lost one (expired, Cloudflare restart) is replaced by a fresh one. */
  async get(): Promise<Browser> {
    if (this.browser?.isConnected()) return this.browser;
    const lost = !!this.browser;
    this.connecting ??= (async () => {
      const { url, headers } = this.endpoint();
      const b = await chromium.connectOverCDP(url, { headers, timeout: 30_000 }).catch((e: Error) => {
        // Playwright's message carries the request, headers included: never pass the token on
        throw new Error(/401|403|auth/i.test(e.message) ? 'Cloudflare refused the API token (it needs "Browser Rendering - Edit" on this account).'
          : /429/.test(e.message) ? 'Cloudflare limit reached (concurrent browsers or daily browser time on this account).'
          : `Could not open a Cloudflare browser: ${e.message.split('\n')[0].replace(/Bearer\s+\S+/g, 'Bearer [secret]')}`);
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
