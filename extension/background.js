/**
 * DeskAuto for Chrome: the background worker.
 *
 * - Signs in to the person's own DeskAuto (launchWebAuthFlow → /extension/connect → an API key).
 * - Keeps one WebSocket to <address>/ext/connect while signed in (pings every 20 s, reconnects with backoff).
 * - Shares one tab at a time. Only while a task is connected (server says attach/detach) is chrome.debugger attached,
 *   and CDP is relayed through router.js, which shows Playwright that tab as the whole browser.
 * - "Use my Chrome" requests from the dashboard become a notification with Allow / Deny: only the person shares.
 * The side panel (panel.js) reads state from here and calls DeskAuto's MCP tools itself.
 */
import { createRouter } from './router.js';
import { pickRequestTab, shareable } from './tabs.js';
import { BEAT, OVERLAY, OVERLAY_OFF, STATUS } from './overlay.js';
import { RECORDER, RECORDER_OFF } from './recorder.js';
import { createAgentRunner } from './panel/agent.js'; // built from src/agent.ts by `pnpm build`

const PING_MS = 20_000;
const REQUEST_MS = 60_000;

const st = {
  address: '', key: '',
  status: 'signed-out', // signed-out | connecting | connected | reconnecting
  error: '',
  share: null, // { tabId, title, url, shareId? }
  working: false, // a task is attached to the shared tab
  request: null, // { requestId, tabId, title }
  recording: null, // { url, steps: [{ kind, ... }] } while the person records a recipe in the shared tab
};
// Files the person attached in the side panel, for the agent's browser_upload: kept in this browser only, never sent
// to the server. [{ name, type, data (base64) }]
let files = [];
const MAX_FILES = 5, MAX_FILE_BYTES = 10 * 1024 * 1024;
let ws = null;
let pinger = null;
let backoff = 1000;
let retry = null;
let router = null;
let queue = [];
let detaching = false;
let shareWaiters = [];
let inbox = Promise.resolve();
const overlays = new Map(); // tabId → { scriptId, beat } while the halo is shown there
let groupId = null; // the DeskAuto tab group we made for the shared tab // server messages run one at a time: a detach must never overtake the attach before it

const view = () => ({ address: st.address, status: st.status, error: st.error, share: st.share, working: st.working, request: st.request && { requestId: st.request.requestId, title: st.request.title }, recording: st.recording, files: files.map((f) => ({ name: f.name, size: Math.round((f.data.length * 3) / 4) })) });
const publish = () => chrome.runtime.sendMessage({ type: 'state', state: view() }).catch(() => {}); // no panel open is fine
const send = (m) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };

// ---- the tabs of the DeskAuto group: the shared tab, and the ones the agent opened during a task ----

const extra = new Map(); // tabId → { attached } for tabs the agent opened (it may close only these)
let agentTab = null; // the tab the agent works in; null = the shared tab
const inUse = () => (agentTab !== null && extra.has(agentTab) ? agentTab : st.share?.tabId);

async function attachExtra(tabId) {
  const x = extra.get(tabId);
  if (!x || x.attached) return;
  await chrome.debugger.attach({ tabId }, '1.3').catch((e) => { if (!/already attached/i.test(String(e?.message))) throw e; });
  x.attached = true;
  void keepDrawn(tabId).catch(() => {}).then(() => showOverlay(tabId));
}
async function detachExtra(tabId) {
  const x = extra.get(tabId);
  if (!x?.attached) return;
  x.attached = false;
  detaching = true;
  await hideOverlay(tabId);
  await stopDrawing(tabId);
  await chrome.debugger.detach({ tabId }).catch(() => {});
  detaching = false;
}
const tabInfo = async (tabId) => {
  const t = await chrome.tabs.get(tabId);
  return { id: t.id, title: t.title ?? '', url: t.url ?? t.pendingUrl ?? '', inUse: t.id === inUse(), shared: t.id === st.share?.tabId };
};
const groupTabs = {
  async list() {
    const ids = [st.share?.tabId, ...extra.keys()].filter((id) => id !== undefined);
    return (await Promise.all(ids.map((id) => tabInfo(id).catch(() => null)))).filter(Boolean);
  },
  /** A page in a new tab of the group, next to the shared tab, without taking the person's focus. */
  async open(url) {
    if (!st.share) throw new Error('The tab is no longer shared.');
    if (extra.size >= 8) throw new Error('There are already 8 tabs open for this task: close some first.');
    const home = await chrome.tabs.get(st.share.tabId);
    const t = await chrome.tabs.create({ url, active: false, windowId: home.windowId, index: home.index + 1 + extra.size });
    const gid = home.groupId !== -1 ? home.groupId : groupId;
    if (gid !== null && gid !== -1) await chrome.tabs.group({ tabIds: [t.id], groupId: gid }).catch(() => {});
    extra.set(t.id, { attached: false });
    await attachExtra(t.id);
    agentTab = t.id;
    return tabInfo(t.id);
  },
  async use(tabId) {
    if (tabId === st.share?.tabId) { agentTab = null; if (!(await attach())) throw new Error(st.error || 'Could not attach to the shared tab.'); return tabInfo(tabId); }
    if (!extra.has(tabId)) throw new Error(`Tab ${tabId} is not one of this task's tabs: list them.`);
    await attachExtra(tabId);
    agentTab = tabId;
    return tabInfo(tabId);
  },
  async close(tabId) {
    if (tabId === st.share?.tabId) throw new Error('That is the tab the user shared: only they close it.');
    if (!extra.has(tabId)) throw new Error(`Tab ${tabId} is not one this task opened: it can close only those.`);
    await detachExtra(tabId);
    extra.delete(tabId);
    if (agentTab === tabId) agentTab = null;
    await chrome.tabs.remove(tabId).catch(() => {});
  },
};

/** Put the agent's clipboard on the system clipboard (a hidden offscreen page does the copy), for a real paste. */
async function copyToClipboard(html, text) {
  if (!(await chrome.offscreen.hasDocument?.())) {
    await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['CLIPBOARD'], justification: 'Paste what the DeskAuto agent collected' }).catch((e) => { if (!/single offscreen|already/i.test(String(e?.message))) throw e; });
  }
  const r = await chrome.runtime.sendMessage({ type: 'offscreen-copy', html, text });
  if (!r?.ok) throw new Error('Chrome did not let DeskAuto use the clipboard.');
}

// The agent loop for a task in the shared tab (src/agent.ts): it acts on the tab directly through chrome.debugger.
const agent = createAgentRunner({
  send,
  copy: copyToClipboard,
  mac: async () => (await chrome.runtime.getPlatformInfo()).os === 'mac',
  tabs: groupTabs,
  human: async () => (await chrome.storage.local.get('settings')).settings?.human !== false,
  cdp: async (method, params) => {
    if (!st.share) throw new Error('The tab is no longer shared.');
    const tabId = inUse();
    try {
      return await chrome.debugger.sendCommand({ tabId }, method, params);
    } catch (e) {
      // Chrome let go of the tab mid-task (some navigations do): attach again and go on, instead of failing every step after.
      if (!/not attached|Detached while handling/i.test(String(e?.message)) || !st.share) throw e;
      if (extra.has(tabId)) {
        extra.get(tabId).attached = false;
        await attachExtra(tabId);
        return method.startsWith('Input.') ? {} : chrome.debugger.sendCommand({ tabId }, method, params);
      }
      router = null; // whatever Chrome reported or not, it is not attached: attach for real
      if (!(await attach())) {
        throw new Error(`Chrome let go of the tab and will not let DeskAuto back in (${st.error || 'no reason given'}): it may be on a page extensions cannot control, like a PDF or a chrome:// page. Ask the user to go back to a normal page.`);
      }
      // input that was cut off most likely went through (the page then changed): never send it twice
      if (method.startsWith('Input.')) return {};
      return chrome.debugger.sendCommand({ tabId: st.share.tabId }, method, params);
    }
  },
  attach: async () => { if (!(await attach())) throw new Error(st.error || 'DeskAuto could not attach to your tab.'); },
  detach: () => dropDebugger(),
  idle: () => idle(),
  status: (s) => setStatus(s),
  toolsOff: async () => (await chrome.storage.local.get('settings')).settings?.browserToolsOff ?? [],
  files: async () => files,
});

// ---- the socket ----

function connect() {
  clearTimeout(retry);
  if (!st.key || ws) return;
  st.status = st.status === 'connected' ? 'reconnecting' : st.status === 'signed-out' ? 'connecting' : st.status;
  publish();
  const sock = new WebSocket(`${st.address.replace(/^http/, 'ws')}/ext/connect`);
  ws = sock;
  sock.onopen = () => {
    sock.send(JSON.stringify({ type: 'hello', key: st.key, version: chrome.runtime.getManifest().version }));
    pinger = setInterval(() => send({ type: 'ping' }), PING_MS);
  };
  sock.onmessage = (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    // the agent's instructions never wait behind anything: a slow step in attach used to hold up every one of them
    if (m.type === 'cdp') { if (router) void router.handle(m.data); else queue.push(m.data); return; }
    if (typeof m.type === 'string' && m.type.startsWith('agent-')) { agent.onMessage(m); return; } // the agent loop, here in Chrome
    inbox = inbox.then(() => onServer(m)).catch(() => {});
  };
  sock.onclose = (e) => {
    if (ws !== sock) return;
    ws = null;
    clearInterval(pinger);
    agent.stopAll();
    void dropDebugger();
    if (e.code === 4401) { // the key is gone (revoked, or the person disabled): sign in again
      st.status = 'signed-out'; st.error = 'Signed out: connect again.'; st.key = ''; st.share = null;
      void chrome.storage.local.remove('key');
      void chrome.storage.session.remove('share');
      return publish();
    }
    if (!st.key) return publish();
    st.status = 'reconnecting';
    st.error = `Could not reach ${st.address}.${/\/\/(localhost|127\.0\.0\.1)/.test(st.address) ? ' Is DeskAuto running on this computer?' : ''}`;
    publish();
    retry = setTimeout(connect, backoff);
    backoff = Math.min(backoff * 2, 30_000);
  };
}

async function onServer(m) {
  switch (m.type) {
    case 'ready':
      if (m.shareId) {
        if (st.share) st.share.shareId = m.shareId;
        for (const w of shareWaiters.splice(0)) w(m.shareId);
      } else {
        st.status = 'connected'; st.error = ''; backoff = 1000;
        if (st.share) send({ type: 'share', tabId: st.share.tabId, title: st.share.title, url: st.share.url }); // after a reconnect
      }
      return publish();
    case 'error': st.error = m.message; return publish();
    case 'pong': return;
    case 'attach': return attach();
    case 'detach': return dropDebugger();
    case 'cdp': if (router) void router.handle(m.data); else queue.push(m.data); return;
    case 'request-share': return askToShare(m.requestId);
  }
}

// ---- sharing ----

/** Share a tab (from the panel, or after Allow). Resolves with its shareId once the server has it. */
async function share(tabId, requestId) {
  const tab = await chrome.tabs.get(tabId);
  if (!shareable(tab.url, st.address)) throw new Error('This tab cannot be shared (a Chrome page, or DeskAuto itself).');
  if (st.status !== 'connected') throw new Error('Not connected to DeskAuto.');
  if (st.share?.tabId === tabId && st.share.shareId && !requestId) return st.share.shareId;
  if (st.share) await dropDebugger();
  if (st.share && st.share.tabId !== tabId) await ungroupTab(st.share.tabId);
  st.share = { tabId, title: tab.title ?? '', url: tab.url ?? '' };
  void groupTab(tabId);
  void chrome.tabs.update(tabId, { autoDiscardable: false }).catch(() => {}); // Memory Saver must not put a shared tab to sleep
  await chrome.storage.session.set({ share: { tabId } });
  const got = new Promise((res) => shareWaiters.push(res));
  send({ type: 'share', tabId, title: st.share.title, url: st.share.url, ...(requestId ? { requestId } : {}) });
  publish();
  return got;
}

/** The person takes the tab back (Stop, the banner's ×, closing the tab). */
async function unshare() {
  if (!st.share) return;
  await dropDebugger();
  send({ type: 'unshare', reason: 'taken-back' });
  await ungroupTab(st.share.tabId);
  void chrome.tabs.update(st.share.tabId, { autoDiscardable: true }).catch(() => {});
  st.share = null;
  await chrome.storage.session.remove('share');
  publish();
}

// ---- the debugger, only while a task is connected ----

/** Attach the debugger to the shared tab (the halo and pill show). True when attached; else the server is told why. */
async function attach() {
  const s = st.share;
  if (!s) { send({ type: 'detached', reason: 'not shared' }); return false; }
  if (router) { // still attached from the last task: show that it is working again
    if (!st.working) { st.working = true; publish(); void showOverlay(s.tabId).catch(() => {}); }
    return true;
  }
  try {
    // the tab itself, not Chrome's debug target list (which can miss a tab that is still open, e.g. one asleep)
    let tab = await chrome.tabs.get(s.tabId).catch(() => null);
    if (!tab) throw new Error('The tab is gone.');
    if (tab.discarded) { await chrome.tabs.reload(s.tabId).catch(() => {}); tab = await chrome.tabs.get(s.tabId).catch(() => tab); } // asleep: wake it
    const target = (await chrome.debugger.getTargets()).find((t) => t.tabId === s.tabId) ?? { id: `tab-${s.tabId}` };
    await Promise.race([
      chrome.debugger.attach({ tabId: s.tabId }, '1.3'),
      new Promise((_, no) => setTimeout(() => no(new Error('Chrome did not let DeskAuto attach to the tab within 10 s.')), 10_000)),
    ]);
    const product = /Chrome\/[\d.]+/.exec(navigator.userAgent)?.[0] ?? 'Chrome';
    router = createRouter({
      targetId: target.id, title: s.title, url: s.url, product, // the real target id: Playwright uses it as the main frame's
      emit: (data) => send({ type: 'cdp', data }),
      sendToTab: (method, params, sessionId) => chrome.debugger.sendCommand(sessionId ? { tabId: s.tabId, sessionId } : { tabId: s.tabId }, method, params),
    });
    for (const q of queue.splice(0)) void router.handle(q);
    st.working = true;
    publish();
    // extras on the side: if one of them never finishes, the task still runs
    void keepDrawn(s.tabId).catch(() => {}).then(() => showOverlay(s.tabId));
    return true;
  } catch (e) {
    queue = [];
    st.error = e instanceof Error ? e.message : String(e);
    send({ type: 'detached', reason: st.error });
    return false;
  }
}

// ---- the halo and pill on the shared tab, and its tab group ----

const cdp = (tabId, method, params) => chrome.debugger.sendCommand({ tabId }, method, params);

// the current step for the corner card on the page, kept so a newly loaded page shows it with its first heartbeat
let status = null;
function setStatus(s) {
  status = s;
  const tabId = inUse();
  if (tabId !== undefined && overlays.has(tabId)) void cdp(tabId, 'Runtime.evaluate', { expression: STATUS(s) }).catch(() => {});
}

async function showOverlay(tabId) {
  try {
    await cdp(tabId, 'Runtime.addBinding', { name: '__deskautoStop' });
    const { identifier } = await cdp(tabId, 'Page.addScriptToEvaluateOnNewDocument', { source: OVERLAY }); // again after each navigation
    await cdp(tabId, 'Runtime.evaluate', { expression: OVERLAY });
    await cdp(tabId, 'Runtime.evaluate', { expression: BEAT(drawn.has(tabId)) + STATUS(status, false) }); // at once: the first click may come any moment
    const beat = setInterval(() => cdp(tabId, 'Runtime.evaluate', { expression: BEAT(drawn.has(tabId)) + (status ? STATUS(status, false) : '') }).catch(() => {}), 2000);
    overlays.set(tabId, { scriptId: identifier, beat });
  } catch { /* a page that refuses it: the task goes on without the halo */ }
}

/**
 * Chrome stops drawing a tab you are not looking at, and real mouse and keyboard input wait for a drawn frame. While a
 * task runs: the page is told it has focus, and (not on macOS) a tiny screencast (16x16 px, every 30th frame) keeps
 * the tab drawn, so the agent can click and type while you use other tabs. On macOS, or a minimized window, the server
 * falls back to clicking from inside the page.
 */
const drawn = new Set(); // tabs kept drawn by a tiny screencast
async function keepDrawn(tabId) {
  await cdp(tabId, 'Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  drawn.delete(tabId);
  if ((await chrome.runtime.getPlatformInfo()).os === 'mac') return;
  if (await cdp(tabId, 'Page.startScreencast', { format: 'jpeg', quality: 1, maxWidth: 16, maxHeight: 16, everyNthFrame: 30 }).then(() => true, () => false)) drawn.add(tabId);
}
async function stopDrawing(tabId) {
  if (drawn.delete(tabId)) await cdp(tabId, 'Page.stopScreencast', {}).catch(() => {});
  await cdp(tabId, 'Emulation.setFocusEmulationEnabled', { enabled: false }).catch(() => {});
}

async function hideOverlay(tabId) {
  const overlay = overlays.get(tabId);
  if (!overlay) return;
  clearInterval(overlay.beat);
  const { scriptId } = overlay;
  overlays.delete(tabId);
  await cdp(tabId, 'Page.removeScriptToEvaluateOnNewDocument', { identifier: scriptId }).catch(() => {});
  await cdp(tabId, 'Runtime.evaluate', { expression: OVERLAY_OFF }).catch(() => {});
}

/** The shared tab goes into an orange "DeskAuto" group, unless it is already in one of the person's own groups. */
async function groupTab(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab.groupId !== -1 && tab.groupId !== groupId) return;
    groupId = await chrome.tabs.group({ tabIds: [tabId], ...(groupId !== null ? { groupId } : {}) });
    await chrome.tabGroups.update(groupId, { title: 'DeskAuto', color: 'orange' });
  } catch { groupId = null; }
}
async function ungroupTab(tabId) {
  if (groupId === null) return;
  try { const tab = await chrome.tabs.get(tabId); if (tab.groupId === groupId) await chrome.tabs.ungroup(tabId); } catch { /* closed */ }
  groupId = null;
}

/** A task ended: the debugger stays on the tab (and on the tabs it opened) until the session is closed; only the working halo and pill go. */
async function idle() {
  if (!router || !st.share) return;
  st.working = false;
  for (const tabId of [st.share.tabId, ...extra.keys()]) await hideOverlay(tabId).catch(() => {});
  publish();
}

async function dropDebugger() {
  queue = [];
  for (const tabId of extra.keys()) await detachExtra(tabId); // the tabs it opened stay open, in the group, for the person
  agentTab = null;
  if (!router || !st.share) { router = null; st.working = false; return; }
  router = null;
  st.working = false;
  detaching = true;
  await hideOverlay(st.share.tabId);
  await stopDrawing(st.share.tabId);
  await chrome.debugger.detach({ tabId: st.share.tabId }).catch(() => {});
  detaching = false;
  publish();
}

chrome.debugger.onEvent.addListener((source, method, params) => {
  if (source.tabId !== st.share?.tabId && !extra.has(source.tabId)) return;
  if (method === 'Runtime.bindingCalled' && params?.name === '__deskautoStop') { void unshare(); return; } // the pill's Stop: ours, not Playwright's
  if (st.recording) { // recording a recipe: the person's steps, and every page they open
    if (method === 'Runtime.bindingCalled' && params?.name === '__deskautoRec') { try { noteStep(JSON.parse(params.payload)); } catch { /* not ours */ } return; }
    if ((method === 'Page.frameNavigated' && !params?.frame?.parentId) || method === 'Page.navigatedWithinDocument') {
      const url = params?.frame?.url ?? params?.url;
      if (url && /^https?:/.test(url)) noteStep({ kind: 'open', url });
    }
  }
  if (method === 'Page.screencastFrame') { cdp(source.tabId, 'Page.screencastFrameAck', { sessionId: params.sessionId }).catch(() => {}); return; } // keepDrawn's frames: ours
  if (router && source.tabId === st.share?.tabId) router.onTabEvent(method, params, source.sessionId);
});
chrome.debugger.onDetach.addListener((source, reason) => {
  if (detaching) return;
  const x = extra.get(source.tabId);
  if (x) { x.attached = false; const o = overlays.get(source.tabId); if (o) { clearInterval(o.beat); overlays.delete(source.tabId); } drawn.delete(source.tabId); return; } // one it opened: attached again when used
  if (source.tabId !== st.share?.tabId) return;
  router = null; st.working = false; queue = [];
  const o = overlays.get(source.tabId);
  if (o) { clearInterval(o.beat); overlays.delete(source.tabId); } // the halo removes itself without its heartbeat
  drawn.delete(source.tabId);
  if (reason === 'canceled_by_user') void unshare(); // the × on Chrome's "is debugging" banner
  else { send({ type: 'detached', reason }); publish(); } // e.g. the tab went to a chrome:// page
});
chrome.tabs.onRemoved.addListener((tabId) => {
  if (extra.delete(tabId)) { if (agentTab === tabId) agentTab = null; overlays.delete(tabId); drawn.delete(tabId); return; } // the person closed one the agent opened
  if (tabId === st.share?.tabId) { router = null; st.working = false; void unshare(); }
});
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (tabId !== st.share?.tabId || (change.title === undefined && change.url === undefined)) return;
  if (change.title !== undefined) st.share.title = change.title;
  if (change.url !== undefined) st.share.url = change.url;
  router?.update(change);
  send({ type: 'tab', title: st.share.title, url: st.share.url });
  publish();
});

// ---- "Use my Chrome" from the dashboard: only Allow here shares ----

async function askToShare(requestId) {
  // The person clicked "Use my Chrome" in DeskAuto: offer the tab they were on before, never DeskAuto itself.
  const tab = pickRequestTab(await chrome.tabs.query({ lastFocusedWindow: true }), st.address);
  if (!tab || st.request) return send({ type: 'share-answer', requestId, allowed: false });
  st.request = { requestId, tabId: tab.id, title: tab.title || tab.url, timer: setTimeout(() => void answerRequest(false), REQUEST_MS) };
  chrome.notifications.create(requestId, {
    type: 'basic', iconUrl: 'icon.png', title: 'DeskAuto', requireInteraction: true,
    message: `DeskAuto wants to use this tab: ${st.request.title}.`, buttons: [{ title: 'Allow' }, { title: 'Deny' }],
  });
  publish();
}

async function answerRequest(allow) {
  const r = st.request;
  if (!r) return;
  st.request = null;
  clearTimeout(r.timer);
  chrome.notifications.clear(r.requestId);
  send({ type: 'share-answer', requestId: r.requestId, allowed: allow });
  if (allow) await share(r.tabId, r.requestId).catch((e) => { st.error = e.message; });
  publish();
}

chrome.notifications.onButtonClicked.addListener((id, i) => { if (id === st.request?.requestId) void answerRequest(i === 0); });
chrome.notifications.onClosed.addListener((id, byUser) => { if (byUser && id === st.request?.requestId) void answerRequest(false); });

// ---- recording a recipe (the side panel's Record) ----

const MAX_RECORDED = 300;
function noteStep(step) {
  const r = st.recording;
  if (!r || r.steps.length >= MAX_RECORDED) return;
  const last = r.steps.at(-1);
  if (step.kind === 'open' && last?.kind === 'open' && last.url === step.url) return; // the same page announced twice
  r.steps.push(step);
  publish();
}

async function startRecording() {
  const s = st.share;
  if (!s) throw new Error('Share this tab first.');
  if (st.working) throw new Error('DeskAuto is working in this tab: stop the task, then record.');
  const tab = await chrome.tabs.get(s.tabId);
  st.recording = { url: tab.url ?? s.url, steps: [] };
  try {
    await chrome.debugger.attach({ tabId: s.tabId }, '1.3').catch((e) => { if (!/already attached/i.test(String(e?.message))) throw e; });
    await cdp(s.tabId, 'Page.enable', {});
    await cdp(s.tabId, 'Runtime.enable', {}); // so the binding comes back on every page the person opens
    await cdp(s.tabId, 'Runtime.addBinding', { name: '__deskautoRec' });
    const { identifier } = await cdp(s.tabId, 'Page.addScriptToEvaluateOnNewDocument', { source: RECORDER }); // again on every page they open
    st.recording.scriptId = identifier;
    await cdp(s.tabId, 'Runtime.evaluate', { expression: RECORDER });
  } catch (e) {
    st.recording = null;
    publish();
    throw new Error(`Could not record in this tab: ${e instanceof Error ? e.message : String(e)}`);
  }
  publish();
}

/** Stop recording: what was recorded, for the panel to turn into a recipe draft. */
async function stopRecording() {
  const r = st.recording;
  if (!r) return { url: '', steps: [] };
  st.recording = null;
  const tabId = st.share?.tabId;
  if (tabId !== undefined) {
    if (r.scriptId) await cdp(tabId, 'Page.removeScriptToEvaluateOnNewDocument', { identifier: r.scriptId }).catch(() => {});
    await cdp(tabId, 'Runtime.evaluate', { expression: RECORDER_OFF }).catch(() => {});
    if (!router) { detaching = true; await chrome.debugger.detach({ tabId }).catch(() => {}); detaching = false; } // no task holds it
  }
  publish();
  return { url: r.url, steps: r.steps };
}

// ---- signing in ----

async function signIn(address) {
  const state = crypto.getRandomValues(new Uint8Array(24)).reduce((s, b) => s + 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_'[b % 64], '');
  const redirect = chrome.identity.getRedirectURL(); // https://<extension id>.chromiumapp.org/
  const back = await chrome.identity.launchWebAuthFlow({ url: `${address}/extension/connect?redirect=${encodeURIComponent(redirect)}&state=${state}`, interactive: true })
    .catch((e) => {
      // Chrome's own reason, e.g. "The user did not approve access." (the window was closed) or "Authorization page could not be loaded."
      const why = String(e?.message ?? e);
      if (/did not approve|closed/i.test(why)) throw new Error('The sign-in window was closed before you approved. Click Connect again, sign in, then click Approve.');
      throw new Error(`Could not open ${address} (Chrome said: ${why}). Check the address, and that DeskAuto is reachable from this browser.`);
    });
  const frag = new URLSearchParams(new URL(back).hash.slice(1));
  if (frag.get('error')) throw new Error('Cancelled.');
  if (frag.get('state') !== state || !frag.get('key')) throw new Error('DeskAuto did not send a key back.');
  Object.assign(st, { address, key: frag.get('key'), error: '' });
  await chrome.storage.local.set({ address, key: st.key });
  connect();
}

async function signOut() {
  await unshare();
  st.key = ''; st.status = 'signed-out'; st.error = '';
  await chrome.storage.local.remove('key');
  const sock = ws; ws = null; sock?.close(); clearInterval(pinger); clearTimeout(retry);
  publish();
}

// ---- messages from the side panel ----

chrome.runtime.onMessage.addListener((m, _sender, reply) => {
  const run = async () => {
    switch (m.type) {
      case 'state': return view();
      case 'connect': await signIn(m.address); return view();
      case 'disconnect': await signOut(); return view();
      case 'share': return { shareId: await share(m.tabId) };
      case 'stop': await stopRecording(); await unshare(); return view();
      case 'record-start': await startRecording(); return view();
      case 'attach-files': {
        for (const f of m.files ?? []) {
          if (typeof f?.name !== 'string' || typeof f?.data !== 'string') continue;
          if ((f.data.length * 3) / 4 > MAX_FILE_BYTES) throw new Error(`${f.name} is over 10 MB.`);
          files = [...files.filter((x) => x.name !== f.name), { name: f.name, type: String(f.type ?? ''), data: f.data }];
        }
        if (files.length > MAX_FILES) { files = files.slice(-MAX_FILES); }
        publish();
        return view();
      }
      case 'remove-file': files = files.filter((f) => f.name !== m.name); publish(); return view();
      case 'record-stop': return { recorded: await stopRecording() };
      case 'answer-request': await answerRequest(!!m.allow); return view();
    }
  };
  run().then((r) => reply({ ok: true, ...r }), (e) => reply({ ok: false, error: e instanceof Error ? e.message : String(e) }));
  return true; // replies asynchronously
});

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

// Chrome stops an idle worker after about 30 s, and its timers with it: while signed in but not connected (a long
// outage), this alarm wakes it to try again.
chrome.alarms.create('reconnect', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'reconnect' && st.key && !ws) connect(); });

// A key saved by sign-in (or by hand in DevTools) takes effect at once.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.key?.newValue || changes.key.newValue === st.key) return;
  st.key = changes.key.newValue;
  if (changes.address?.newValue) st.address = changes.address.newValue;
  connect();
});

// For DevTools on this worker (and the end-to-end check): the same actions the panel sends. Not reachable from pages.
globalThis.deskauto = { state: view, share, stop: unshare, answerRequest, startRecording, stopRecording, setFiles: (f) => { files = f; publish(); } };

// On start (and after Chrome stops an idle worker): reconnect, and re-share the tab that was shared.
void (async () => {
  const { address = '', key = '' } = await chrome.storage.local.get(['address', 'key']);
  const { share: saved } = await chrome.storage.session.get('share');
  Object.assign(st, { address, key });
  if (saved?.tabId) {
    const tab = await chrome.tabs.get(saved.tabId).catch(() => null);
    if (tab && shareable(tab.url, address)) st.share = { tabId: tab.id, title: tab.title ?? '', url: tab.url ?? '' };
  }
  connect();
})();
