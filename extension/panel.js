// The side panel: connect, share this tab, and run / follow / answer / stop a task from the browser.
// Tasks go through DeskAuto's MCP tools (mcp.js), so they show up in the dashboard too.
import { mcpCall } from './mcp.js';
import { shareable } from './tabs.js';

const $ = (id) => document.getElementById(id);
const POLL_MS = 2000; // ponytail: polling while a task runs; push over the extension socket if it ever feels slow
const DONE = new Set(['idle', 'error', 'stopped']);
let state = null;
let task = null; // { id, url }
let poll = null;

const bg = async (m) => {
  const r = await chrome.runtime.sendMessage(m);
  if (!r?.ok) throw new Error(r?.error ?? 'The extension did not answer.');
  return r;
};
const show = (id, on) => { $(id).hidden = !on; };
const fail = (e) => { $('error').textContent = e instanceof Error ? e.message : String(e); show('error', true); };
const clearError = () => show('error', false);
const activeTab = async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
const creds = async () => chrome.storage.local.get(['address', 'key']);
const call = async (tool, args) => { const { address, key } = await creds(); return mcpCall(address, key, tool, args); };

async function render() {
  const s = state;
  const signedIn = s && s.status !== 'signed-out';
  show('signin', !signedIn);
  show('disconnect', signedIn);
  show('tab', signedIn);
  if (s?.error) { $('error').textContent = s.error; show('error', true); } else clearError();
  if (!signedIn) return;
  $('server').textContent = s.status === 'connected' ? `Connected to ${s.address}` : `Reconnecting to ${s.address}…`;
  const tab = await activeTab();
  const here = s.share?.tabId === tab?.id;
  show('sharing', !!s.share);
  $('sharing').textContent = s.share ? `Sharing: ${s.share.title || s.share.url}${here ? '' : ' (another tab)'}` : '';
  show('working', !!s.working && here);
  const can = tab && shareable(tab.url, s.address);
  $('share').disabled = !can || s.status !== 'connected' || here;
  show('share', !here);
  show('stop', !!s.share);
  show('why', !can);
  $('why').textContent = can ? '' : 'This tab cannot be shared: a Chrome page, or DeskAuto itself.';
  show('run', s.status === 'connected' && !!can && !task);
  if (s.status === 'connected' && !$('skill-buttons').childElementCount) void renderSkillButtons();
  show('request', !!s.request);
  $('request-text').textContent = s.request ? `DeskAuto wants to use this tab: ${s.request.title}.` : '';
}

// ---- connect ----
$('connect').onclick = async () => {
  clearError();
  let address;
  try {
    const u = new URL($('address').value.trim());
    if (!/^https?:$/.test(u.protocol)) throw new Error();
    address = u.origin;
  } catch { return fail('Enter the address you open DeskAuto at, e.g. https://desk.example.com'); }
  // Asked for in the click itself (Chrome needs the gesture): lets this panel call your DeskAuto, and nothing else.
  const granted = await chrome.permissions.request({ origins: [`${address}/*`] });
  if (!granted) return fail('Chrome needs permission to reach your DeskAuto.');
  $('connect').disabled = true;
  try { state = (await bg({ type: 'connect', address })); } catch (e) { fail(e); } finally { $('connect').disabled = false; }
  void render();
};
$('disconnect').onclick = async () => { state = await bg({ type: 'disconnect' }).catch(fail) ?? state; stopPolling(); task = null; show('task', false); void render(); };

// ---- share / stop ----
$('share').onclick = async () => { clearError(); try { await bg({ type: 'share', tabId: (await activeTab()).id }); } catch (e) { fail(e); } };
$('stop').onclick = async () => { await bg({ type: 'stop' }).catch(fail); };
$('allow').onclick = () => bg({ type: 'answer-request', allow: true }).catch(fail);
$('deny').onclick = () => bg({ type: 'answer-request', allow: false }).catch(fail);

// ---- run a task here ----
const picked = new Set();
$('go').onclick = async () => {
  const typed = $('goal').value.trim();
  if (!typed) return;
  const goal = [...[...picked].map((n) => `/${n}`), typed].join(' '); // DeskAuto attaches leading /names
  clearError();
  $('go').disabled = true;
  try {
    const { shareId } = await bg({ type: 'share', tabId: (await activeTab()).id });
    const r = await call('start_task', { task: goal, runs_on: 'browser', browser_id: `ext:${shareId}` });
    task = { id: r.session_id, url: r.url };
    $('goal').value = '';
    picked.clear(); void renderSkillButtons();
    $('open').href = r.url;
    show('task', true);
    startPolling();
  } catch (e) { fail(e); } finally { $('go').disabled = false; void render(); }
};

function startPolling() { stopPolling(); void tick(); poll = setInterval(tick, POLL_MS); }
function stopPolling() { clearInterval(poll); poll = null; }

async function tick() {
  if (!task) return;
  try {
    const [s, st] = await Promise.all([call('get_session', { session_id: task.id }), call('get_steps', { session_id: task.id, limit: 8 })]);
    $('task-status').textContent = `${s.title}: ${s.status.replace(/_/g, ' ')}${s.current ? ` · ${s.current}` : ''}`;
    show('task-skills', !!s.skills?.length); // older servers do not report skills
    $('task-skills').textContent = s.skills?.length ? `Skills: ${s.skills.map((n) => `/${n}`).join(' ')}` : '';
    $('steps').replaceChildren(...st.steps.map((x) => {
      const li = document.createElement('li');
      li.textContent = x.said ?? (x.did ? `${x.did} ${x.args ?? ''}` : x.asked ? `Asked: ${x.asked}` : x.error ? `Error: ${x.error}` : x.you ? `You: ${x.you}` : x.status ? `Status: ${x.status}` : `${x.result ?? ''} ${x.summary ?? ''}`);
      return li;
    }));
    renderAsk(s.waiting_for_you?.[0]);
    if (!s.open || (DONE.has(s.status) && !s.waiting_for_you?.length)) { stopPolling(); task = null; void render(); }
  } catch (e) { fail(e); }
}

function renderAsk(w) {
  show('ask', !!w);
  if (!w) return;
  const answer = async (body) => { try { await call('answer', { session_id: task.id, call_id: w.call_id, ...body }); void tick(); } catch (e) { fail(e); } };
  const btn = (label, onClick) => { const b = document.createElement('button'); b.textContent = label; b.onclick = onClick; return b; };
  if (w.kind === 'approval') {
    $('question').textContent = `Allow it to run ${w.wants_to_run}?`;
    $('choices').replaceChildren(btn('Allow', () => answer({ allow: true })), btn('Deny', () => answer({ allow: false })));
    show('free', false);
  } else if (w.needs_secret) { // passwords go to the Vault, from DeskAuto itself, never through here
    $('question').textContent = w.question;
    const a = document.createElement('a'); a.href = task.url; a.target = '_blank'; a.textContent = 'Answer in DeskAuto';
    $('choices').replaceChildren(a);
    show('free', false);
  } else {
    $('question').textContent = w.question;
    $('choices').replaceChildren(...[...(w.choices ?? []), 'Decide yourself'].map((c) => btn(c, () => answer({ answer: c }))));
    show('free', true);
    $('send').onclick = () => { const v = $('reply').value.trim(); if (v) { $('reply').value = ''; void answer({ answer: v }); } };
  }
}

// ---- /name attaches a skill (DeskAuto parses it when the task starts) ----
let skillList = null;
const loadSkills = async () => {
  if (skillList) return skillList;
  try { skillList = (await call('list_skills', {})).skills ?? []; } catch { skillList = []; } // older servers have no list_skills
  return skillList;
};
const SESSION_DEFAULTS = ['computer-use', 'computer-use-e2b', 'browser-use', 'chrome-use']; // always on in this tab, or not for it
async function renderSkillButtons() {
  const list = (await loadSkills()).filter((x) => !SESSION_DEFAULTS.includes(x.name));
  $('skill-buttons').replaceChildren(...list.map((x) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = `/${x.name}`;
    b.title = x.description;
    b.setAttribute('aria-pressed', String(picked.has(x.name)));
    b.onclick = () => { if (picked.has(x.name)) picked.delete(x.name); else picked.add(x.name); b.setAttribute('aria-pressed', String(picked.has(x.name))); };
    return b;
  }));
  show('skill-pick', list.length > 0);
}

$('goal').addEventListener('input', async () => {
  const m = /^(\s*(?:\/[a-z0-9-]+\s+)*)\/([a-z0-9-]*)$/.exec($('goal').value);
  const box = $('skill-suggest');
  if (!m) { box.hidden = true; return; }
  // built-ins for other kinds of sessions are refused anyway; hide the obvious ones
  const shown = (await loadSkills()).filter((s) => s.name.startsWith(m[2]) && !SESSION_DEFAULTS.includes(s.name)).slice(0, 8);
  box.replaceChildren(...shown.map((s) => {
    const b = document.createElement('button');
    b.type = 'button';
    const name = document.createElement('b'); name.textContent = `/${s.name}`;
    const about = document.createElement('small'); about.textContent = s.description;
    b.append(name, about);
    b.onclick = () => { $('goal').value = `${m[1]}/${s.name} `; box.hidden = true; $('goal').focus(); };
    return b;
  }));
  box.hidden = !shown.length;
});

$('task-stop').onclick = async () => { if (task) await call('stop_session', { session_id: task.id }).catch(fail); void tick(); };

// ---- state from the background worker ----
chrome.runtime.onMessage.addListener((m) => { if (m.type === 'state') { state = m.state; void render(); } });
chrome.tabs.onActivated.addListener(() => void render());
chrome.tabs.onUpdated.addListener(() => void render());
$('version').textContent = `DeskAuto for Chrome ${chrome.runtime.getManifest().version}`;
void (async () => {
  const { address } = await creds();
  if (address) $('address').value = address;
  state = await bg({ type: 'state' }).catch(() => null);
  void render();
})();
