import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createRouter, REFUSED, TAB_SESSION } from '../extension/router.js';

type Msg = Record<string, unknown>;
let out: Msg[];
let sendToTab: ReturnType<typeof vi.fn>;
let r: ReturnType<typeof createRouter>;
beforeEach(() => {
  out = [];
  sendToTab = vi.fn(async () => ({ ok: 1 }));
  r = createRouter({ targetId: 't1', title: 'Inbox', url: 'https://mail.example/', sendToTab: sendToTab as never, emit: (m: object) => { out.push(m as Msg); } });
});

describe('the shared tab shown as a one-page browser', () => {
  it('answers Browser.getVersion locally', async () => {
    await r.handle({ id: 1, method: 'Browser.getVersion' });
    expect(out).toEqual([{ id: 1, result: expect.objectContaining({ protocolVersion: '1.3', product: expect.stringContaining('Chrome') }) }]);
    expect(sendToTab).not.toHaveBeenCalled();
  });

  it('auto-attach announces the shared tab as the only page', async () => {
    await r.handle({ id: 1, method: 'Target.setAutoAttach', params: { autoAttach: true, flatten: true, waitForDebuggerOnStart: true } });
    expect(out).toContainEqual({
      method: 'Target.attachedToTarget',
      params: { sessionId: TAB_SESSION, waitingForDebugger: false, targetInfo: { targetId: 't1', type: 'page', title: 'Inbox', url: 'https://mail.example/', attached: true, canAccessOpener: false, browserContextId: 'default' } },
    });
    expect(out.at(-1)).toEqual({ id: 1, result: {} });
    expect(sendToTab).not.toHaveBeenCalled();
  });

  it('Target.getTargets, getTargetInfo, setDiscoverTargets and Browser.setDownloadBehavior answer locally', async () => {
    await r.handle({ id: 1, method: 'Target.getTargets' });
    await r.handle({ id: 2, method: 'Target.getTargetInfo' });
    await r.handle({ id: 3, method: 'Target.setDiscoverTargets', params: { discover: true } });
    await r.handle({ id: 4, method: 'Browser.setDownloadBehavior', params: { behavior: 'default' } });
    expect((out.find((m) => m.id === 1)!.result as { targetInfos: Msg[] }).targetInfos).toEqual([expect.objectContaining({ targetId: 't1', type: 'page' })]);
    expect((out.find((m) => m.id === 2)!.result as { targetInfo: Msg }).targetInfo).toMatchObject({ targetId: 't1' });
    expect(out.find((m) => m.id === 3)).toEqual({ id: 3, result: {} });
    expect(out.find((m) => m.id === 4)).toEqual({ id: 4, result: {} });
    expect(sendToTab).not.toHaveBeenCalled();
  });

  it('the refused list covers closing (the browser or the tab), new tabs and new browser contexts', () => {
    expect(REFUSED).toEqual(expect.arrayContaining(['Browser.close', 'Target.closeTarget', 'Target.createTarget', 'Target.createBrowserContext', 'Page.close']));
  });

  it.each(REFUSED)('%s is refused, at browser or tab level', async (method) => {
    await r.handle({ id: 7, method });
    await r.handle({ id: 8, method, sessionId: TAB_SESSION });
    expect(out).toEqual([
      { id: 7, error: { code: -32000, message: 'Not allowed in your Chrome' } },
      { id: 8, sessionId: TAB_SESSION, error: { code: -32000, message: 'Not allowed in your Chrome' } },
    ]);
    expect(sendToTab).not.toHaveBeenCalled();
  });

  it('tab-session commands go to the tab with no child session', async () => {
    await r.handle({ id: 5, method: 'Page.navigate', params: { url: 'https://x' }, sessionId: TAB_SESSION });
    expect(sendToTab).toHaveBeenCalledWith('Page.navigate', { url: 'https://x' }, undefined);
    expect(out).toEqual([{ id: 5, sessionId: TAB_SESSION, result: { ok: 1 } }]);
  });

  it('child-session commands keep their session', async () => {
    await r.handle({ id: 6, method: 'Runtime.enable', sessionId: 'child-1' });
    expect(sendToTab).toHaveBeenCalledWith('Runtime.enable', undefined, 'child-1');
    expect(out).toEqual([{ id: 6, sessionId: 'child-1', result: { ok: 1 } }]);
  });

  it('tab errors come back as CDP errors', async () => {
    sendToTab.mockRejectedValueOnce(new Error('boom'));
    await r.handle({ id: 9, method: 'DOM.getDocument', sessionId: TAB_SESSION });
    expect(out).toEqual([{ id: 9, sessionId: TAB_SESSION, error: { code: -32000, message: 'boom' } }]);
  });

  it('tab events carry the right session', () => {
    r.onTabEvent('Page.loadEventFired', { timestamp: 1 });
    r.onTabEvent('Runtime.consoleAPICalled', { type: 'log' }, 'child-1');
    expect(out).toEqual([
      { method: 'Page.loadEventFired', params: { timestamp: 1 }, sessionId: TAB_SESSION },
      { method: 'Runtime.consoleAPICalled', params: { type: 'log' }, sessionId: 'child-1' },
    ]);
  });

  it('update() changes what getTargetInfo reports', async () => {
    r.update({ title: 'Sent', url: 'https://mail.example/sent' });
    await r.handle({ id: 1, method: 'Target.getTargetInfo' });
    expect((out[0].result as { targetInfo: Msg }).targetInfo).toMatchObject({ title: 'Sent', url: 'https://mail.example/sent' });
  });
});

describe('nothing inside the tab can hang a task', () => {
  it('auto-attach inside the tab never pauses frames and leaves workers alone', async () => {
    await r.handle({ id: 5, sessionId: TAB_SESSION, method: 'Target.setAutoAttach', params: { autoAttach: true, flatten: true, waitForDebuggerOnStart: true } });
    expect(sendToTab).toHaveBeenCalledWith('Target.setAutoAttach', { autoAttach: true, flatten: true, waitForDebuggerOnStart: false, filter: [{ type: 'iframe', exclude: false }] }, undefined);
  });

  it('a command the tab never answers gets an error after 10 seconds', async () => {
    vi.useFakeTimers();
    try {
      sendToTab.mockImplementation(() => new Promise(() => {}));
      const done = r.handle({ id: 6, sessionId: TAB_SESSION, method: 'Runtime.evaluate', params: {} });
      await vi.advanceTimersByTimeAsync(10_000);
      await done;
      expect(out).toEqual([{ id: 6, sessionId: TAB_SESSION, error: { code: -32000, message: expect.stringContaining('did not answer Runtime.evaluate') } }]);
    } finally { vi.useRealTimers(); }
  });
});
