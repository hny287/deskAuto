/**
 * Shows Playwright one shared tab as if it were a whole browser. Playwright connects at browser level (no
 * sessionId), auto-attaches, and gets the tab as its only page under TAB_SESSION; everything sent to that
 * session (or a child session, e.g. an iframe) goes to the tab through chrome.debugger. No chrome.* here, so the
 * logic is tested on its own (tests/ext-router.test.ts).
 * Same approach as Microsoft's Playwright MCP extension (Apache-2.0); written fresh for DeskAuto.
 */

export const TAB_SESSION = 'deskauto-tab';
/** The agent may not close the browser or a tab, nor open tabs or browser contexts the person did not share. */
export const REFUSED = ['Browser.close', 'Target.closeTarget', 'Target.createTarget', 'Target.createBrowserContext', 'Page.close'];
const NOT_ALLOWED = 'Not allowed in your Chrome';
const ANSWER_MS = 10_000; // a command the tab never answers fails instead of hanging the task

/**
 * @param {{ targetId: string, title: string, url: string, product?: string,
 *   sendToTab: (method: string, params: object | undefined, childSessionId: string | undefined) => Promise<object>,
 *   emit: (msg: object) => void }} o
 */
export function createRouter(o) {
  const tab = { title: o.title, url: o.url };
  const info = () => ({ targetId: o.targetId, type: 'page', title: tab.title, url: tab.url, attached: true, canAccessOpener: false, browserContextId: 'default' });
  const local = {
    'Browser.getVersion': () => ({ protocolVersion: '1.3', product: o.product ?? 'Chrome', revision: '', userAgent: '', jsVersion: '' }),
    'Browser.setDownloadBehavior': () => ({}),
    'Target.setDiscoverTargets': () => ({}),
    'Target.getTargets': () => ({ targetInfos: [info()] }),
    'Target.getTargetInfo': () => ({ targetInfo: info() }),
    'Target.attachToTarget': () => ({ sessionId: TAB_SESSION }),
    'Target.setAutoAttach': () => {
      o.emit({ method: 'Target.attachedToTarget', params: { sessionId: TAB_SESSION, waitingForDebugger: false, targetInfo: info() } });
      return {};
    },
  };

  return {
    /** @param {{ id: number, method: string, params?: object, sessionId?: string }} msg */
    async handle(msg) {
      const { id, method, params, sessionId } = msg;
      const reply = (body) => o.emit({ id, ...(sessionId ? { sessionId } : {}), ...body });
      if (REFUSED.includes(method)) return reply({ error: { code: -32000, message: NOT_ALLOWED } });
      // ponytail: other browser-level calls (Playwright's setup) are acknowledged, not forwarded: the tab has no browser target
      if (!sessionId) return reply({ result: local[method]?.() ?? {} });
      // frames inside the tab: attached, but never paused waiting for us; workers: left alone (the agent never needs them)
      const p = method === 'Target.setAutoAttach' ? { ...params, waitForDebuggerOnStart: false, filter: [{ type: 'iframe', exclude: false }] } : params;
      let timer;
      const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`Your Chrome tab did not answer ${method} within 10 s.`)), ANSWER_MS); });
      try {
        reply({ result: await Promise.race([o.sendToTab(method, p, sessionId === TAB_SESSION ? undefined : sessionId), late]) });
      } catch (e) {
        reply({ error: { code: -32000, message: e instanceof Error ? e.message : String(e) } });
      } finally { clearTimeout(timer); }
    },
    /** An event from the tab (childSessionId: an iframe or worker session). */
    onTabEvent(method, params, childSessionId) {
      o.emit({ method, params, sessionId: childSessionId ?? TAB_SESSION });
    },
    update({ title, url } = {}) {
      if (title !== undefined) tab.title = title;
      if (url !== undefined) tab.url = url;
    },
  };
}
