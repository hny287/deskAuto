// The side panel shell: connect, share this tab, answer "Use my Chrome" requests. The chat itself is a page served by
// the person's DeskAuto (/ext/panel) in an iframe, so it updates with DeskAuto; the shell signs it in with a scoped
// panel token (never the extension's key), handed over in the URL fragment and renewed by postMessage.
import { shareable } from './tabs.js';

const $ = (id) => document.getElementById(id);
let state = null;
let chatFor = null; // the shareId the iframe shows

const bg = async (m) => {
  const r = await chrome.runtime.sendMessage(m);
  if (!r?.ok) throw new Error(r?.error ?? 'The extension did not answer.');
  return r;
};
const show = (id, on) => { $(id).hidden = !on; };
const fail = (e) => { $('error').textContent = e instanceof Error ? e.message : String(e); show('error', true); };
const activeTab = async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0];

/** A 12-hour token for the chat page, from the extension's key. */
async function panelToken() {
  const { address, key } = await chrome.storage.local.get(['address', 'key']);
  const r = await fetch(`${address}/api/ext/panel-token`, { method: 'POST', headers: { Authorization: `Bearer ${key}` } });
  if (!r.ok) throw new Error(r.status === 401 ? 'Connect again: DeskAuto no longer knows this extension.' : `DeskAuto answered ${r.status}.`);
  return r.json(); // { token, expiresAt, user: { name } }
}

function emptyText(text) { $('empty').textContent = text; show('empty', !!text); show('chat', false); }

/** Show the chat for this share (reloads only when the share changes). */
async function openChat(shareId) {
  if (chatFor === shareId) return;
  chatFor = shareId;
  const { address } = state;
  try {
    const probe = await fetch(`${address}/ext/panel`, { method: 'HEAD' });
    if (probe.status === 404) { emptyText('Update DeskAuto to use the chat.'); return; }
    const t = await panelToken();
    const frag = new URLSearchParams({ t: t.token, n: t.user?.name ?? '', x: t.expiresAt });
    $('chat').src = `${address}/ext/panel?share=${encodeURIComponent(shareId)}#${frag}`;
    show('chat', true); show('empty', false);
  } catch (e) { chatFor = null; emptyText(e instanceof Error ? e.message : String(e)); }
}
function closeChat(text) {
  chatFor = null;
  $('chat').removeAttribute('src');
  emptyText(text);
}

// The chat asks for a new token when its own is about to expire or was refused.
window.addEventListener('message', async (e) => {
  if (e.source !== $('chat').contentWindow || e.data?.type !== 'deskauto-token-request' || !state?.address) return;
  const origin = new URL(state.address).origin;
  try {
    const t = await panelToken();
    $('chat').contentWindow.postMessage({ type: 'deskauto-token', token: t.token, name: t.user?.name, expiresAt: t.expiresAt }, origin);
  } catch { $('chat').contentWindow.postMessage({ type: 'deskauto-token' }, origin); }
});

async function render() {
  const s = state;
  const signedIn = s && s.status !== 'signed-out';
  show('signin', !signedIn);
  show('disconnect', signedIn);
  show('tab', signedIn);
  if (s?.error) fail(s.error); else show('error', false);
  if (!signedIn) { closeChat(''); $('server').textContent = ''; return; }
  const host = new URL(s.address).host;
  $('server').textContent = s.status === 'connected' ? host : `Reconnecting to ${host}…`;
  const tab = await activeTab();
  const here = s.share?.tabId === tab?.id;
  const can = tab && shareable(tab.url, s.address);
  show('sharing', !!s.share);
  $('sharing').textContent = s.share ? `Sharing: ${s.share.title || s.share.url}${here ? '' : ' (another tab)'}` : '';
  show('working', !!s.working);
  $('share').textContent = s.share && !here ? 'Use this tab instead' : 'Let DeskAuto use this tab';
  $('share').disabled = !can || s.status !== 'connected';
  show('share', !here);
  show('stop', !!s.share);
  show('why', !can && !here);
  $('why').textContent = 'This tab cannot be shared: a Chrome page, or DeskAuto itself.';
  show('request', !!s.request);
  $('request-text').textContent = s.request ? `DeskAuto wants to use this tab: ${s.request.title}.` : '';
  if (s.share?.shareId && s.status === 'connected') void openChat(s.share.shareId);
  else if (!s.share) closeChat('Share a tab, then ask DeskAuto to do something in it. It starts from the page you are on.');
}

$('connect').onclick = async () => {
  show('error', false);
  let address;
  try {
    const u = new URL($('address').value.trim());
    if (!/^https?:$/.test(u.protocol)) throw new Error();
    address = u.origin;
  } catch { return fail('Enter the address you open DeskAuto at, e.g. https://desk.example.com'); }
  // Asked for in the click itself (Chrome needs the gesture): lets this panel reach your DeskAuto, and nothing else.
  if (!(await chrome.permissions.request({ origins: [`${address}/*`] }))) return fail('Chrome needs permission to reach your DeskAuto.');
  $('connect').disabled = true;
  try { state = await bg({ type: 'connect', address }); } catch (e) { fail(e); } finally { $('connect').disabled = false; }
  void render();
};
$('disconnect').onclick = async () => { state = await bg({ type: 'disconnect' }).catch(fail) ?? state; void render(); };
$('share').onclick = async () => { try { await bg({ type: 'share', tabId: (await activeTab()).id }); } catch (e) { fail(e); } };
$('stop').onclick = () => bg({ type: 'stop' }).catch(fail);
$('allow').onclick = () => bg({ type: 'answer-request', allow: true }).catch(fail);
$('deny').onclick = () => bg({ type: 'answer-request', allow: false }).catch(fail);

chrome.runtime.onMessage.addListener((m) => { if (m.type === 'state') { state = m.state; void render(); } });
chrome.tabs.onActivated.addListener(() => void render());
chrome.tabs.onUpdated.addListener(() => void render());
$('version').textContent = `DeskAuto for Chrome ${chrome.runtime.getManifest().version}`;
void (async () => {
  const { address } = await chrome.storage.local.get('address');
  if (address) $('address').value = address;
  state = await bg({ type: 'state' }).catch(() => null);
  void render();
})();
