// The Chrome extension in real Chrome: the agent loop, every browser tool and the recorder, against local test pages built to
// break agents (covered buttons, redrawn lists, a canvas sheet, hidden uploads). A scripted model stands in for the AI, so it
// costs nothing. Prints "ok"/"FAIL" per check and "ALL PASSED" at the end.
//
// Run: start Chrome with the extension (Chrome 126+):
//   google-chrome --headless=new --user-data-dir="$(mktemp -d)" --remote-debugging-port=9333 --enable-unsafe-extension-debugging about:blank
// load extension/ with the DevTools Protocol's Extensions.loadUnpacked (path: the extension folder), then:
//   node scripts/e2e-chrome.mjs <extension id>
// End-to-end: the real extension in headless Chrome 150 (port 9333) ↔ the relay ↔ Playwright.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(`${ROOT}package.json`);
const { chromium } = require('playwright-core');
const { createExtRelay } = await import(`${ROOT}server/ext-relay.mjs`);

const EXT = process.argv[2];
const ok = (cond, msg) => { if (!cond) { console.error('FAIL', msg); process.exit(1); } console.log('ok  ', msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The harness: a tiny page to share, and the relay with one fake key.
const server = createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  if (req.url.startsWith('/long')) return res.end(`<title>Long</title>${Array.from({ length: 150 }, (_, i) => `<p>Job ${i}: engineer role number ${i} in Hyderabad</p>`).join('')}<button onclick="document.title='bottom clicked'">Apply to the last one</button>`);
  if (req.url.startsWith('/flash')) return res.end(`<title>Flash</title><script>window.resizes=0;window.mq=0;addEventListener('resize',()=>resizes++);matchMedia('(min-width: 100px)').addEventListener('change',()=>mq++)</script><button onclick="document.title='clicked'">Go</button>`);
  if (req.url.startsWith('/paste')) return res.end(`<title>Paste</title><script>window.pasted=null</script><div contenteditable aria-label="Sheet" style="width:300px;height:100px;border:1px solid #ccc" onpaste="event.preventDefault();window.pasted={html:event.clipboardData.getData('text/html'),text:event.clipboardData.getData('text/plain'),trusted:event.isTrusted}"></div>`);
  if (req.url.startsWith('/redraw')) return res.end(`<title>Redraw</title><script>window.ev=[]</script><div id=list><button onclick="ev.push('applied')">Apply</button></div><button onclick="document.getElementById('list').innerHTML='<button onclick=&quot;ev.push(\\'applied\\')&quot;>Apply</button>'">Redraw</button>`);
  if (req.url.startsWith('/human')) return res.end(`<title>Human</title><script>window.ev=[];window.moves=0;document.addEventListener('mousemove',()=>moves++);</script><div style="height:300px"></div><input aria-label="Name" onkeydown="ev.push(['k',performance.now()]);if(event.keyCode===46)ev.push(['delete-key'])"><button onclick="ev.push(['click',moves])">Go</button>`);
  if (req.url.startsWith('/tools')) return res.end(`<title>Tools</title><script>window.ev=[]</script>
<button ondblclick="ev.push('dbl')" oncontextmenu="event.preventDefault();ev.push('ctx')">Item</button>
<a href="#" onmouseover="ev.push('hover')">Menu</a>
<div style="position:absolute;top:200px;left:20px;width:400px;height:40px;background:#eee" onmousedown="ev.push('down:'+event.clientX)" onmouseup="ev.push('up:'+event.clientX)"></div>
<label>CV <input type=file onchange="ev.push('file:'+this.files[0].name+':'+this.files[0].size)"></label>
<input type=file style="display:none" aria-label="Resume" onchange="ev.push('hidden:'+this.files[0].name)">
<article><h1>Story</h1><p>The body of the story is here.</p></article><nav>Menu links</nav>
<button style="margin-top:3000px" onclick="ev.push('far')">Far away</button>`);
  if (req.url.startsWith('/shop')) return res.end(`<title>Shop</title><a href="/shop2">Deals</a><form onsubmit="event.preventDefault();location='/done'"><input aria-label="Search products"><select aria-label="Size"><option>Small</option><option>Large</option></select><input type=password aria-label="Password"><button>Go</button></form>`);
  if (req.url.startsWith('/form')) return res.end(`<title>Form</title><form onsubmit="event.preventDefault();document.title='sent:'+this.a.value+'/'+this.b.value"><input name=a aria-label="First name"><input name=b aria-label="Last name"><button>Send</button></form>`);
  if (req.url.startsWith('/covered')) return res.end(`<title>Covered</title><button onclick="document.title='clicked'">Buy</button><div role=dialog aria-label="Cookie banner" style="position:fixed;inset:0;background:#fff8">Accept cookies</div>`);
  if (req.url.startsWith('/sheet')) return res.end(`<title>Sheet</title><canvas id=c width=400 height=200 style="display:block;border:1px solid #ccc" onclick="window.lastClick=[event.clientX,event.clientY];t.focus()"></canvas><textarea id=t style="position:absolute;left:-9999px"></textarea>
<script>window.cells=[['']];let r=0,c=0;t.addEventListener('input',()=>{cells[r][c]=t.value});t.addEventListener('keydown',(e)=>{if(e.key==='Tab'){e.preventDefault();c++;cells[r][c]='';t.value=''}if(e.key==='Enter'){e.preventDefault();r++;c=0;cells[r]=[''];t.value=''}});</script>`);
  res.end(`<title>Jobs</title><form onsubmit="event.preventDefault();document.title='searched:'+this.q.value"><input name=q placeholder="Search jobs"></form><button onclick="const d=document.createElement('div');d.setAttribute('role','dialog');d.setAttribute('aria-label','Apply to Acme');d.textContent='Apply form';document.body.append(d)">Easy Apply</button><a href="/next">Next page</a><div style="height:3000px">long list</div>`);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const relay = createExtRelay({ userForKey: async (k) => (k === 'dka_e2e' ? { id: 'u1' } : null), port, requestMs: 15_000 });
server.on('upgrade', (req, socket, head) => { if (!relay.upgrade(req, socket, head)) socket.destroy(); });
const address = `http://127.0.0.1:${port}`;

// Drive Chrome itself over CDP (the person's side).
const chrome = await chromium.connectOverCDP('http://127.0.0.1:9333');
const ctx = chrome.contexts()[0];
// The key goes into the extension's storage over CDP, then a reload restarts its worker, which connects with it.
// Tiny raw-CDP helpers for the e2e.
async function rawSession(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let n = 0; const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); };
  const send = (method, params = {}) => new Promise((res, rej) => { const id = ++n; waiting.set(id, (m) => (m.error ? rej(new Error(m.error.message)) : res(m.result))); ws.send(JSON.stringify({ id, method, params })); });
  return { send, close: () => ws.close() };
}
async function evalIn(s, fn, arg) {
  const r = await s.send('Runtime.evaluate', { expression: `(${fn})(${JSON.stringify(arg)})`, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval failed');
  return r.result?.value;
}

const v = await (await fetch('http://127.0.0.1:9333/json/version')).json();
const browserCdp = await rawSession(v.webSocketDebuggerUrl);
const findWorker = async () => {
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    const t = (await (await fetch('http://127.0.0.1:9333/json/list')).json()).find((x) => x.type === 'service_worker' && x.url.startsWith(`chrome-extension://${EXT}/`));
    if (t) return t;
  }
  throw new Error('no worker');
};
// (Chrome was just started and the extension loaded, so its worker is running.)
let w0 = await rawSession((await findWorker()).webSocketDebuggerUrl);
await evalIn(w0, `(a) => chrome.storage.local.set({ address: a, key: 'dka_e2e' })`, address); // the worker adopts it and connects
const worker = w0;
const call = (expr, arg) => evalIn(worker, expr, arg);
const msg = async (m) => {
  const d = 'globalThis.deskauto';
  if (m.type === 'state') return call(`() => ${d}.state()`);
  if (m.type === 'share') return call(`async (id) => ({ ok: true, shareId: await ${d}.share(id) })`, m.tabId);
  if (m.type === 'stop') return call(`async () => { await ${d}.stop(); return ${d}.state(); }`);
  if (m.type === 'answer-request') return call(`async (a) => { await ${d}.answerRequest(a); return ${d}.state(); }`, m.allow);
};
for (let i = 0; i < 20 && (await msg({ type: 'state' })).status !== 'connected'; i++) await sleep(250);
ok((await msg({ type: 'state' })).status === 'connected', 'extension connects with its key');

const page = await ctx.newPage();
await page.goto(`http://localhost:${port}/page`);
const tabId = await call(`async (url) => (await chrome.tabs.query({ url: url + "/*" }))[0].id`, `http://localhost:${port}`);



const r = await msg({ type: 'share', tabId });
ok(r.ok && r.shareId, 'shared');

// The "server": answers the extension's model calls with a script, and its tool calls (ask_user) with an answer.
const script = [
  () => ({ tool: 'browser_read', args: {} }),
  (last) => ({ tool: 'browser_fill', args: { ref: /\[(\d+)\] textbox "Search jobs"/.exec(last)[1], text: 'FDE manager', submit: true } }),
  () => ({ tool: 'ask_user', args: { question: 'Apply to all?' } }),
  () => ({ tool: 'browser_read', args: {} }),
  (last) => ({ tool: 'browser_click', args: { ref: /\[(\d+)\] button "Easy Apply"/.exec(last)[1] } }),
  () => ({ tool: 'browser_scroll', args: { direction: 'down' } }),
  () => ({ tool: 'browser_press', args: { key: 'Escape' } }),
  () => ({ text: 'Done.' }),
];
const parts = [], results = {}, models = [];
let ended, step = 0, haloSeen = false;
const cardTexts = new Set(); let ringSeen = false, metaSeen = '';
const usage = { inputTokens: { total: 10 }, outputTokens: { total: 2 } };
relay.onAgent = (shareId, userId, m) => {
  const send = (x) => relay.toShare('u1', shareId, x);
  if (m.type === 'agent-model') {
    models.push(m.options);
    const msgs = m.options.prompt;
    const lastTool = [...msgs].reverse().find((x) => x.role === 'tool');
    const o = lastTool?.content?.[0]?.output; const lastText = typeof o?.value === 'string' ? o.value : JSON.stringify(o ?? '');
    const s = script[step++](lastText);
    const out = s.tool
      ? [{ type: 'stream-start', warnings: [] }, { type: 'tool-call', toolCallId: `c${step}`, toolName: s.tool, input: JSON.stringify(s.args) }, { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_use' }, usage }]
      : [{ type: 'stream-start', warnings: [] }, { type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: s.text }, { type: 'text-end', id: 't' }, { type: 'finish', finishReason: { unified: 'stop', raw: 'end_turn' }, usage }];
    for (const part of out) send({ type: 'agent-model-part', callId: m.callId, part });
    send({ type: 'agent-model-end', callId: m.callId });
  }
  if (m.type === 'agent-tool') send({ type: 'agent-tool-result', callId: m.callId, result: { answer: 'Yes' } });
  if (m.type === 'agent-part') { parts.push(m.part); if (m.part.type === 'tool-result') results[m.part.toolName] = m.part.output; }
  if (m.type === 'agent-end') ended = m;
};
const t0 = Date.now();
ok(relay.toShare('u1', r.shareId, { type: 'agent-run', runId: 'run1', instructions: 'Test.', history: [], text: 'Find FDE jobs',
  tools: { ask_user: { description: 'Ask the user', inputSchema: { type: 'object', properties: { question: { type: 'string' } }, required: ['question'] } } } }), 'run sent to the extension');
for (let i = 0; i < 200 && !ended; i++) {
  await sleep(100);
  const card = await page.evaluate(() => { const r = document.querySelector('deskauto-halo')?.shadowRoot; return r ? { t: r.querySelector('.t')?.textContent ?? '', m: r.querySelector('.m')?.textContent ?? '', ring: !!r.querySelector('.spot.on') } : null; }).catch(() => null);
  if (card) { cardTexts.add(card.t); ringSeen ||= card.ring; if (card.m) metaSeen = card.m; }
  if (process.env.E2E_SHOT && card?.ring && !globalThis.__shot) { globalThis.__shot = 1; await page.screenshot({ path: process.env.E2E_SHOT }).catch(() => {}); } // a picture of the overlay at work, when asked
  if (!haloSeen) haloSeen = await page.evaluate(() => !!document.querySelector('deskauto-halo, [data-deskauto-halo]') || [...document.querySelectorAll('*')].some((e) => e.shadowRoot && /working here/.test(e.shadowRoot.textContent ?? ''))).catch(() => false);
}
console.log('run took', Date.now() - t0, 'ms;', models.length, 'model calls');
if (ended?.error) console.log('agent-end error:', ended.error);
ok(ended && !ended.error, 'the run ends cleanly');
ok(parts.filter((p) => p.type === 'tool-call').map((p) => p.toolName).join() === 'browser_read,browser_fill,ask_user,browser_read,browser_click,browser_scroll,browser_press', 'the agent used each tool in order');
ok(/\[\d+\] button "Easy Apply"/.test(String(results.browser_read?.state ?? '')), 'browser_read shows the page state with ids');
ok(await page.title() === 'searched:FDE manager', 'browser_fill typed into the real field and submitted the form');
ok(JSON.stringify(results.ask_user) === '{"answer":"Yes"}', 'ask_user went to the server and came back');
ok(/-> page changed/.test(results.browser_click?.line ?? '') && /Apply form/.test(results.browser_click?.state ?? ''), `browser_click clicked, said the page changed, and its new state shows the dialog (${results.browser_click?.line})`);
ok(await page.evaluate(() => scrollY) > 0, 'browser_scroll scrolled the page');
ok(parts.some((p) => p.type === 'text-delta' && p.text === 'Done.'), 'the reply streams back');
ok(parts.filter((p) => p.type === 'finish-step').length === 8, 'one finish-step per model call (costs counted on the server)');
ok(ended.messages.length >= 15, `the conversation comes back for the next message (${ended.messages.length} messages)`);
ok(!models.some((o) => 'abortSignal' in o) && models[0].tools?.length >= 8, 'model calls carry the tools, not the abort signal');
ok(/\[state\]/.test(JSON.stringify(models[0].prompt.filter((x) => x.role === 'user'))), 'the first model call already has the page with the request: no step spent reading it');
ok(haloSeen, 'the halo showed on the page while it worked');
console.log('card', JSON.stringify([...cardTexts]), metaSeen, 'ring', ringSeen);
ok([...cardTexts].some((t) => /^Clicking “.+”$/.test(t)) && /^step \d+ · \d+\.\d s$/.test(metaSeen), 'the corner card says the step in words, with its number and time');
ok(ringSeen, 'the spotlight rings the element being clicked');
await sleep(500);
// only this extension's own debugger connection can answer (getTargets' attached also counts the test's Playwright)
const attachedTo = (id) => call(`async (id) => chrome.debugger.sendCommand({ tabId: id }, 'Runtime.evaluate', { expression: '1' }).then(() => true, () => false)`, id);
ok((await msg({ type: 'state' })).working === false, 'when the task ends the working halo and pill go');
ok(await attachedTo(tabId), 'and the debugger stays on the tab: the session stays connected until it is closed');

// stop in the middle: the extension stops at once
step = 0; ended = undefined;
script.splice(0, script.length, () => ({ tool: 'ask_user', args: { question: 'wait' } }));
relay.onAgent = (shareId, userId, m) => {
  const send = (x) => relay.toShare('u1', shareId, x);
  if (m.type === 'agent-model') { for (const part of [{ type: 'tool-call', toolCallId: 'w1', toolName: 'ask_user', input: '{"question":"wait"}' }, { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_use' }, usage }]) send({ type: 'agent-model-part', callId: m.callId, part }); send({ type: 'agent-model-end', callId: m.callId }); }
  if (m.type === 'agent-end') ended = m;
};
relay.toShare('u1', r.shareId, { type: 'agent-run', runId: 'run2', instructions: '', history: [], text: 'x', tools: { ask_user: { description: 'Ask', inputSchema: { type: 'object', properties: { question: { type: 'string' } } } } } });
await sleep(800);
relay.toShare('u1', r.shareId, { type: 'agent-stop', runId: 'run2' });
for (let i = 0; i < 50 && !ended; i++) await sleep(100);
ok(ended && !ended.error, 'Stop ends the run in the extension');
await sleep(500);
ok((await msg({ type: 'state' })).working === false, 'and lets go of the tab');
// tools turned off: by the preset (sent by the server) and in this browser's settings
await call(`() => chrome.storage.local.set({ settings: { browserToolsOff: ['browser_open'] } })`);
let seenTools;
ended = undefined;
relay.onAgent = (shareId, userId, m) => {
  const send = (x) => relay.toShare('u1', shareId, x);
  if (m.type === 'agent-model') { seenTools = m.options.tools.map((t) => t.name); for (const part of [{ type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'ok' }, { type: 'text-end', id: 't' }, { type: 'finish', finishReason: { unified: 'stop', raw: 'end_turn' }, usage }]) send({ type: 'agent-model-part', callId: m.callId, part }); send({ type: 'agent-model-end', callId: m.callId }); }
  if (m.type === 'agent-end') ended = m;
};
relay.toShare('u1', r.shareId, { type: 'agent-run', runId: 'run3', instructions: '', history: [], text: 'x', tools: {}, disabled: ['browser_screenshot'] });
for (let i = 0; i < 50 && !ended; i++) await sleep(100);
ok(seenTools && !seenTools.includes('browser_screenshot') && !seenTools.includes('browser_open') && seenTools.includes('browser_click'), `turned-off tools never reach the model (${seenTools})`);
// pictures for the chat, never for the model; opening a linked page clicks the link with the cursor
ended = undefined;
const parts4 = [], prompts4 = [];
const steps4 = [() => ({ tool: 'browser_read', args: {} }), () => ({ tool: 'browser_open', args: { url: `http://localhost:${port}/next` } }), () => ({ text: 'ok' })];
let k = 0;
await page.goto(`http://localhost:${port}/page`); await sleep(300);
relay.onAgent = (shareId, userId, m) => {
  const send = (x) => relay.toShare('u1', shareId, x);
  if (m.type === 'agent-model') {
    prompts4.push(JSON.stringify(m.options.prompt));
    const s = steps4[k++]();
    const out = s.tool ? [{ type: 'tool-call', toolCallId: `x${k}`, toolName: s.tool, input: JSON.stringify(s.args) }, { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_use' }, usage }]
      : [{ type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: s.text }, { type: 'text-end', id: 't' }, { type: 'finish', finishReason: { unified: 'stop', raw: 'end_turn' }, usage }];
    for (const part of out) send({ type: 'agent-model-part', callId: m.callId, part }); send({ type: 'agent-model-end', callId: m.callId });
  }
  if (m.type === 'agent-part') parts4.push(m.part);
  if (m.type === 'agent-end') ended = m;
};
await call(`() => chrome.storage.local.set({ settings: {} })`);
relay.toShare('u1', r.shareId, { type: 'agent-run', runId: 'run4', instructions: '', history: [], text: 'x', tools: {} });
for (let i = 0; i < 80 && !ended; i++) await sleep(100);
const res4 = parts4.filter((p) => p.type === 'tool-result');
console.log('res4', JSON.stringify(res4.map((p) => ({ n: p.toolName, keys: Object.keys(p.output ?? {}), v: String(p.output?.__view ?? '').length, err: p.error }))), JSON.stringify(parts4.filter((p) => p.type !== 'tool-result').map((p) => p.type + ':' + (p.error ?? p.toolName ?? '')))); ok(res4.length === 2 && res4.every((p) => typeof p.output.__view === 'string' && p.output.__view.length > 1000), 'each step brings a picture of the tab for the chat');
ok(!prompts4.some((p) => p.includes('__view')), 'the pictures never reach the model');
ok(/clicked the link/.test(res4[1].output.line) && /-> navigated to .*\/next/.test(res4[1].output.line), `opening a linked page clicks the link (${res4[1].output.line})`);
// a canvas sheet: click a point, then type with Tab and Enter; and "open" + "read" asked together run in order
ended = undefined;
const parts5 = [];
let k5 = 0;
const steps5 = [
  () => [{ tool: 'browser_open', args: { url: `http://localhost:${port}/sheet` } }, { tool: 'browser_read', args: { only: 'text' } }],
  () => [{ tool: 'browser_screenshot', args: {} }],
  () => [{ tool: 'browser_click_at', args: { x: 50, y: 30 } }],
  () => [{ tool: 'browser_type', args: { text: 'Name\tTitle\nAna\tCISO\n' } }],
  () => [],
];
relay.onAgent = (shareId, userId, m) => {
  const send = (x) => relay.toShare('u1', shareId, x);
  if (m.type === 'agent-model') {
    const calls = steps5[k5++]();
    const out = calls.length ? [...calls.map((c, i) => ({ type: 'tool-call', toolCallId: `y${k5}${i}`, toolName: c.tool, input: JSON.stringify(c.args) })), { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_use' }, usage }]
      : [{ type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'ok' }, { type: 'text-end', id: 't' }, { type: 'finish', finishReason: { unified: 'stop', raw: 'end_turn' }, usage }];
    for (const part of out) send({ type: 'agent-model-part', callId: m.callId, part }); send({ type: 'agent-model-end', callId: m.callId });
  }
  if (m.type === 'agent-part') parts5.push(m.part);
  if (m.type === 'agent-end') ended = m;
};
relay.toShare('u1', r.shareId, { type: 'agent-run', runId: 'run5', instructions: '', history: [], text: 'x', tools: {} });
for (let i = 0; i < 100 && !ended; i++) await sleep(100);
console.log('p5', JSON.stringify(parts5.filter((p) => p.type === 'tool-result' || p.type === 'tool-error').map((p) => [p.toolName, p.error ?? String(p.output?.line ?? p.output?.state ?? '').slice(0, 120)])));
const res5 = Object.fromEntries(parts5.filter((p) => p.type === 'tool-result').map((p) => [p.toolName, p.output]));
ok(!/working here|button "Stop"/.test(res5.browser_read?.state ?? ''), 'our own pill and cursor are not part of the page the agent reads');
ok(/^\[state\] Sheet/.test(res5.browser_read?.state ?? ''), `open and read asked together: the read sees the new page (${String(res5.browser_read?.state).split('\n')[0]})`);
const pic = /The picture is (\d+)×(\d+) pixels/.exec(res5.browser_screenshot?.text ?? '');
const jpeg = Buffer.from(res5.browser_screenshot?.data ?? '', 'base64');
let jw = 0, jh = 0; for (let i = 2; i < jpeg.length - 9; i++) if (jpeg[i] === 0xff && (jpeg[i + 1] === 0xc0 || jpeg[i + 1] === 0xc2)) { jh = jpeg.readUInt16BE(i + 5); jw = jpeg.readUInt16BE(i + 7); break; }
const vw = await page.evaluate(() => innerWidth), vh = await page.evaluate(() => innerHeight);
console.log('picture', pic?.[1], pic?.[2], 'jpeg', jw, jh, 'viewport', vw, vh);
ok(pic && +pic[1] === jw && +pic[2] === jh && jw <= 1280 && jh <= 800, `the screenshot is at most 1280×800 and says its real size (${jw}×${jh} for a ${vw}×${vh} page)`);
const scale = jw / vw;
const lc = await page.evaluate(() => window.lastClick);
ok(lc && Math.abs(lc[0] - 50 / scale) <= 2 && Math.abs(lc[1] - 30 / scale) <= 2, `a click at (50, 30) on the picture lands at (${Math.round(50 / scale)}, ${Math.round(30 / scale)}) on the page (${lc})`);
ok(/^\[ok\] click at/.test(res5.browser_click_at?.line ?? ''), `browser_click_at clicked the canvas (${res5.browser_click_at?.line})`);
const cells = await page.evaluate(() => window.cells);
ok(JSON.stringify(cells.slice(0, 2)) === '[["Name","Title"],["Ana","CISO"]]', `browser_type filled the sheet's cells with Tab and Enter (${JSON.stringify(cells)})`);
// browser_do: a whole form in one step; and a covered button says what covers it
ended = undefined;
const parts6 = [];
let k6 = 0, models6 = 0;
const idIn = (txt, re) => (re.exec(txt) ?? [])[1];
let st6 = '';
const steps6 = [
  () => [{ tool: 'browser_open', args: { url: `http://localhost:${port}/form` } }],
  () => [{ tool: 'browser_do', args: { actions: [{ type: { id: idIn(st6, /\[(\d+)\] textbox "First name"/), text: 'Ana' } }, { type: { id: idIn(st6, /\[(\d+)\] textbox "Last name"/), text: 'Silva' } }, { click: idIn(st6, /\[(\d+)\] button "Send"/) }] } }],
  () => [{ tool: 'browser_open', args: { url: `http://localhost:${port}/covered` } }],
  () => [{ tool: 'browser_click', args: { ref: idIn(st6, /\[(\d+)\] button "Buy"/) } }],
  () => [],
];
relay.onAgent = (shareId, userId, m) => {
  const send = (x) => relay.toShare('u1', shareId, x);
  if (m.type === 'agent-model') {
    models6++;
    const lastTool = [...m.options.prompt].reverse().find((x) => x.role === 'tool');
    st6 = String(lastTool?.content?.[0]?.output?.value ?? '');
    const calls = steps6[k6++]();
    const out = calls.length ? [...calls.map((c, i) => ({ type: 'tool-call', toolCallId: `z${k6}${i}`, toolName: c.tool, input: JSON.stringify(c.args) })), { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_use' }, usage }]
      : [{ type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'ok' }, { type: 'text-end', id: 't' }, { type: 'finish', finishReason: { unified: 'stop', raw: 'end_turn' }, usage }];
    for (const part of out) send({ type: 'agent-model-part', callId: m.callId, part }); send({ type: 'agent-model-end', callId: m.callId });
  }
  if (m.type === 'agent-part') parts6.push(m.part);
  if (m.type === 'agent-end') ended = m;
};
relay.toShare('u1', r.shareId, { type: 'agent-run', runId: 'run6', instructions: '', history: [], text: 'x', tools: {} });
for (let i = 0; i < 100 && !ended; i++) await sleep(100);
const res6 = parts6.filter((p) => p.type === 'tool-result' || p.type === 'tool-error');
const doOut = res6.find((p) => p.toolName === 'browser_do');
console.log('do:', JSON.stringify(doOut?.output?.line ?? doOut?.error));
ok(/sent:Ana\/Silva/.test(String(doOut?.output?.line ?? '') + String(doOut?.output?.state ?? '')) || (await page.title().catch(() => '')) === 'sent:Ana/Silva' || /sent:Ana\/Silva/.test(JSON.stringify(res6)), 'browser_do filled both fields and sent the form in one step');
const cov = res6.find((p) => p.toolName === 'browser_click');
ok(/covered by .*Cookie banner/.test(String(cov?.error ?? cov?.output?.line ?? '')), `a covered button says what covers it (${cov?.error ?? cov?.output?.line})`);
// Chrome lets go of the tab mid-task (as it did on krita.dev): the next step reattaches and works
ended = undefined;
const parts7 = [];
let k7 = 0;
relay.onAgent = async (shareId, userId, m) => {
  const send = (x) => relay.toShare('u1', shareId, x);
  if (m.type === 'agent-model') {
    k7++;
    if (k7 === 2) { await call(`async (id) => { await chrome.debugger.detach({ tabId: id }); return true; }`, tabId); await sleep(300); }
    const out = k7 <= 2 ? [{ type: 'tool-call', toolCallId: `d${k7}`, toolName: 'browser_read', input: '{}' }, { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_use' }, usage }]
      : [{ type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'ok' }, { type: 'text-end', id: 't' }, { type: 'finish', finishReason: { unified: 'stop', raw: 'end_turn' }, usage }];
    for (const part of out) send({ type: 'agent-model-part', callId: m.callId, part }); send({ type: 'agent-model-end', callId: m.callId });
  }
  if (m.type === 'agent-part') parts7.push(m.part);
  if (m.type === 'agent-end') ended = m;
};
relay.toShare('u1', r.shareId, { type: 'agent-run', runId: 'run7', instructions: '', history: [], text: 'x', tools: {} });
for (let i = 0; i < 100 && !ended; i++) await sleep(100);
const reads7 = parts7.filter((p) => p.toolName === 'browser_read' && (p.type === 'tool-result' || p.type === 'tool-error'));
console.log('r7', JSON.stringify(reads7.map((p) => p.type + ':' + String(p.error ?? p.output?.state ?? '').slice(0, 60))));
ok(reads7.length === 2 && reads7.every((p) => p.type === 'tool-result'), 'after Chrome lets go of the tab, the next step reattaches and works');
// recording a recipe: the person's own clicks, typing, choices, keys and pages become steps; never a password
await page.goto(`http://localhost:${port}/shop`); await sleep(500);
await call(`async () => { await globalThis.deskauto.startRecording(); return true; }`);
await sleep(400);
await page.fill('input[aria-label="Search products"]', 'blue mug');
await page.selectOption('select', 'Large');
await page.fill('input[type=password]', 'hunter2');
await page.click('a[href="/shop2"]'); await sleep(800);
await page.goto(`http://localhost:${port}/shop`); await sleep(800);
await page.click('input[aria-label="Search products"]'); await page.keyboard.type('red cup'); await page.keyboard.press('Enter'); await sleep(800);
const pill = await page.evaluate(() => !!document.querySelector('deskauto-rec')).catch(() => false);
const recd = await call(`async () => await globalThis.deskauto.stopRecording()`);
const lines = recd.steps.map((s) => s.kind + ':' + (s.target ?? s.url ?? '') + (s.value !== undefined ? '=' + s.value : '') + (s.key ? '+' + s.key : ''));
console.log('rec', JSON.stringify(lines));
ok(lines.includes('type:textbox "Search products"=blue mug'), 'recording notes what was typed into which field');
ok(lines.includes('select:select "Size"=Large'), 'and the choice in a select');
ok(lines.includes('type:textbox "Password"=(password, not recorded)') && !JSON.stringify(recd).includes('hunter2'), 'a password is never recorded');
ok(lines.includes('click:link "Deals"') && lines.some((l) => /^open:.*\/shop2$/.test(l)), 'clicks and the pages they open');
ok(lines.indexOf('type:textbox "Search products"=red cup') < lines.findIndex((l) => l.startsWith('key:') && l.endsWith('+Enter')) && lines.indexOf('type:textbox "Search products"=red cup') >= 0, 'what was typed comes before the Enter that sent it');
ok(!lines.includes('click:button "Go"'), 'Enter in a form is one step, not also a click on its button');
ok(pill, 'a red Recording pill shows on the page, again after it opened another page');
ok(!(await page.evaluate(() => !!document.querySelector('deskauto-rec'))), 'Stop takes the pill away');
// the small group: right/double click, hover, drag, scroll to, wait, zoom, article text, upload (attached and hidden fields)
await call(`() => { globalThis.deskauto.setFiles([{ name: 'cv.pdf', type: 'application/pdf', data: btoa('%PDF-1.4 my cv') }]); return true; }`);
ended = undefined;
const parts8 = [];
let k8 = 0, st8 = '';
const id8 = (re) => (re.exec(st8) ?? [])[1];
let fileId = '', hiddenId = '';
const steps8 = [
  () => [{ tool: 'browser_open', args: { url: `http://localhost:${port}/tools` } }],
  () => { fileId = id8(/\[(\d+)\] button "CV"|\[(\d+)\] file "CV"/); hiddenId = id8(/\[(\d+)\] file "Resume" \(hidden\)/); return [
    { tool: 'browser_click', args: { ref: id8(/\[(\d+)\] button "Item"/), clicks: 2 } },
    { tool: 'browser_click', args: { ref: id8(/\[(\d+)\] button "Item"/), button: 'right' } },
    { tool: 'browser_hover', args: { ref: id8(/\[(\d+)\] link "Menu"/) } },
    { tool: 'browser_drag', args: { from: { x: 40, y: 220 }, to: { x: 300, y: 220 } } },
    { tool: 'browser_upload', args: { ref: hiddenId, files: ['cv.pdf'] } },
    { tool: 'browser_text', args: {} },
    { tool: 'browser_screenshot', args: { region: { x: 0, y: 0, width: 200, height: 100 } } },
    { tool: 'browser_wait', args: { seconds: 1 } },
    { tool: 'browser_scroll', args: { to: id8(/\[(\d+)\] button "Far away"/) } },
  ]; },
  () => [],
];
relay.onAgent = (shareId, userId, m) => {
  const send = (x) => relay.toShare('u1', shareId, x);
  if (m.type === 'agent-model') {
    const lastTool = [...m.options.prompt].reverse().find((x) => x.role === 'tool');
    st8 = String(lastTool?.content?.[0]?.output?.value ?? '');
    const calls = steps8[k8++]();
    const out = calls.length ? [...calls.map((c, i) => ({ type: 'tool-call', toolCallId: `s${k8}${i}`, toolName: c.tool, input: JSON.stringify(c.args) })), { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_use' }, usage }]
      : [{ type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'ok' }, { type: 'text-end', id: 't' }, { type: 'finish', finishReason: { unified: 'stop', raw: 'end_turn' }, usage }];
    for (const part of out) send({ type: 'agent-model-part', callId: m.callId, part }); send({ type: 'agent-model-end', callId: m.callId });
  }
  if (m.type === 'agent-part') parts8.push(m.part);
  if (m.type === 'agent-end') ended = m;
};
relay.toShare('u1', r.shareId, { type: 'agent-run', runId: 'run8', instructions: '', history: [], text: 'x', tools: {} });
for (let i = 0; i < 150 && !ended; i++) await sleep(100);
const ev8 = await page.evaluate(() => window.ev);
const res8 = Object.fromEntries(parts8.filter((p) => p.type === 'tool-result').map((p) => [p.toolName + (p.toolName === 'browser_click' ? p.output?.line?.includes('right') ? ':r' : ':d' : ''), p.output]));
const errs8 = parts8.filter((p) => p.type === 'tool-error').map((p) => p.toolName + ': ' + p.error);
console.log('ev8', JSON.stringify(ev8), 'errors', JSON.stringify(errs8));
ok(ev8.includes('dbl'), 'a double-click');
ok(ev8.includes('ctx'), 'a right-click');
ok(ev8.includes('hover'), 'hover');
ok(ev8.some((e) => /^down:4\d$/.test(e)) && ev8.some((e) => /^up:3\d\d$/.test(e)), 'a drag from one point to another');
ok(!!hiddenId && ev8.includes('hidden:cv.pdf'), 'a hidden upload field is listed, and the attached file goes into it');
ok(/The body of the story is here/.test(res8.browser_text?.text ?? '') && !/Menu links/.test(res8.browser_text?.text ?? ''), 'browser_text reads the article, not the menus');
const z = Buffer.from(res8.browser_screenshot?.data ?? '', 'base64'); let zw = 0; for (let i = 2; i < z.length - 9; i++) if (z[i] === 0xff && (z[i + 1] === 0xc0 || z[i + 1] === 0xc2)) { zw = z.readUInt16BE(i + 7); break; }
ok(zw > 200, `a close-up is enlarged (${zw} px wide for 200 px of the page)`);
ok(/waited 1 s/.test(res8.browser_wait?.line ?? ''), 'waiting');
ok(/scroll to .*Far away/.test(res8.browser_scroll?.line ?? '') && (await page.evaluate(() => scrollY)) > 1000, 'scrolling an element into view');
// several tabs in the DeskAuto group; human-like mouse and typing
const CLIP = { summary: '2 rows × 2 columns (Name, Message)', tsv: 'Name\tMessage\nAna\t"Hi Ana,\nI lead krita.dev."\nBo\tHello', html: '<table><tr><th>Name</th><th>Message</th></tr><tr><td>Ana</td><td>Hi Ana,<br>I lead krita.dev.</td></tr><tr><td>Bo</td><td>Hello</td></tr></table>' };
const runScript = async (runId, script) => {
  let k = 0, last = '';
  const parts = [];
  let done;
  relay.onAgent = async (shareId, userId, m) => {
    const send = (x) => relay.toShare('u1', shareId, x);
    if (m.type === 'agent-model') {
      const lt = [...m.options.prompt].reverse().find((x) => x.role === 'tool');
      last = String(lt?.content?.[0]?.output?.value ?? '');
      const calls = await (script[k++] ?? (() => []))(last);
      const out = calls.length ? [...calls.map((c, i) => ({ type: 'tool-call', toolCallId: `${runId}${k}${i}`, toolName: c.tool, input: JSON.stringify(c.args) })), { type: 'finish', finishReason: { unified: 'tool-calls', raw: 'tool_use' }, usage }]
        : [{ type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'ok' }, { type: 'text-end', id: 't' }, { type: 'finish', finishReason: { unified: 'stop', raw: 'end_turn' }, usage }];
      for (const part of out) send({ type: 'agent-model-part', callId: m.callId, part }); send({ type: 'agent-model-end', callId: m.callId });
    }
    if (m.type === 'agent-part') parts.push(m.part);
    if (m.type === 'agent-tool' && m.name === 'clipboard_read') send({ type: 'agent-tool-result', callId: m.callId, result: CLIP });
    if (m.type === 'agent-end') done = m;
  };
  relay.toShare('u1', r.shareId, { type: 'agent-run', runId, instructions: '', history: [], text: 'x', tools: {} });
  for (let i = 0; i < 300 && !done; i++) await sleep(100);
  return parts.filter((p) => p.type === 'tool-result' || p.type === 'tool-error');
};
await page.goto(`http://localhost:${port}/form`); await sleep(400);
let newTab = 0;
const t9 = await runScript('run9', [
  () => [{ tool: 'browser_tabs', args: { action: 'open', url: `http://localhost:${port}/tools` } }],
  (last) => { newTab = +(/opened \[tab (\d+)\]/.exec(last) ?? [])[1]; return [{ tool: 'browser_tabs', args: { action: 'list' } }]; },
  () => [{ tool: 'browser_tabs', args: { action: 'close', tab: tabId } }],
  () => [{ tool: 'browser_tabs', args: { action: 'use', tab: tabId } }],
  () => [{ tool: 'browser_tabs', args: { action: 'close', tab: newTab } }],
]);
const lines9 = t9.map((p) => p.type + ':' + String(p.error ?? p.output?.line ?? '').split('\n')[0] + ' || ' + String(p.output?.state ?? '').split('\n')[0]);
console.log('t9', JSON.stringify(lines9));
const t9b = await runScript('run9b', [() => [{ tool: 'browser_tabs', args: { action: 'open', url: `http://localhost:${port}/tools` } }]]);
const tab2 = +(/opened \[tab (\d+)\]/.exec(String(t9b[0]?.output?.line)) ?? [])[1];
const groups = await call(`async (ids) => (await Promise.all(ids.map((id) => chrome.tabs.get(id).then((t) => t.groupId, () => null))))`, [tabId, tab2]);
ok(groups[0] !== -1 && groups[0] === groups[1], `the new tab is in the same DeskAuto group as the shared tab (${groups})`);
for (let i = 0; i < 20 && (await call(`() => globalThis.deskauto.state().working`)); i++) await sleep(100);
ok(!(await call(`() => globalThis.deskauto.state().working`)), 'when the task ends it stops working, and the tab it opened stays open for the person');
ok(await attachedTo(tabId) && await attachedTo(tab2), 'both tabs stay connected between tasks');
relay.toShare('u1', r.shareId, { type: 'detach' }); // what closing the session sends
for (let i = 0; i < 20 && (await attachedTo(tabId)); i++) await sleep(100);
ok(!(await attachedTo(tabId)) && !(await attachedTo(tab2)), 'closing the session lets go of every tab');
await call(`async (id) => { await chrome.tabs.remove(id); return true; }`, tab2);
ok(/opened \[tab \d+\]/.test(lines9[0]) && /\[state\] Tools/.test(lines9[0]), 'browser_tabs opens a page in a new tab, which becomes the tab in use');
ok(/the tab the user shared/.test(String(t9[1]?.output?.line)) && /\* \[tab/.test(String(t9[1]?.output?.line)), 'and lists the group’s tabs, marking the one in use');
ok(/only they close it/.test(lines9[2]), 'it can never close the tab the user shared');
ok(/now using/.test(lines9[3]) && /\[state\] Form/.test(lines9[3]), 'switching back to the shared tab reads that page');
ok(/closed \[tab/.test(lines9[4]) && !(await call(`async (id) => !!(await chrome.tabs.get(id).catch(() => null))`, newTab)), 'and it closes a tab it opened');
console.log('groups', JSON.stringify(groups));
await page.goto(`http://localhost:${port}/human`); await sleep(400);
await call(`() => chrome.storage.local.set({ settings: {} })`);
let t0h = Date.now();
await runScript('run10', [() => [{ tool: 'browser_read', args: {} }], (last) => [{ tool: 'browser_do', args: { actions: [{ type: { id: (/\[(\d+)\] textbox "Name"/.exec(last) ?? [])[1], text: 'Ana Silva' } }, { click: (/\[(\d+)\] button "Go"/.exec(last) ?? [])[1] }] } }]]);
const ev10 = await page.evaluate(() => ({ ev: window.ev, value: document.querySelector('input').value }));
const keys = ev10.ev.filter((e) => e[0] === 'k').slice(1); // the first is the select-all that clears the field
const gaps = keys.slice(1).map((e, i) => e[1] - keys[i][1]);
const click = ev10.ev.find((e) => e[0] === 'click');
console.log('human: keys', keys.length, 'gaps', gaps.map((g) => Math.round(g)).join(','), 'moves before click', click?.[1], 'value', ev10.value, 'ms', Date.now() - t0h);
ok(ev10.value === 'Ana Silva' && keys.length === 9, 'like a person: typed key by key, exactly the text');
ok(gaps.length && Math.min(...gaps) >= 30 && new Set(gaps.map((g) => Math.round(g / 10))).size >= 3, 'with a person’s uneven rhythm');
ok(click && click[1] >= 8, `the mouse travels there with real moves before the click (${click?.[1]} moves)`);
await page.evaluate(() => { window.ev = []; document.querySelector('input').value = ''; });
await call(`() => chrome.storage.local.set({ settings: { human: false } })`);
await runScript('run11', [() => [{ tool: 'browser_read', args: {} }], (last) => [{ tool: 'browser_fill', args: { ref: (/\[(\d+)\] textbox "Name"/.exec(last) ?? [])[1], text: 'Ana Silva' } }]]);
const ev11 = await page.evaluate(() => ({ ev: window.ev, value: document.querySelector('input').value }));
ok(ev11.value === 'Ana Silva' && ev11.ev.filter((e) => e[0] === 'k').length === 2, 'with it off: all at once (the select-all and one key), the same text');
await call(`() => chrome.storage.local.set({ settings: {} })`);
// persistent refs: the site redraws the button after the agent read it; the click still lands on the new one
await page.goto(`http://localhost:${port}/redraw`); await sleep(400);
let applyId = '';
const t12 = await runScript('run12', [
  () => [{ tool: 'browser_read', args: {} }],
  (last) => { applyId = (/\[(\d+)\] button "Apply"/.exec(last) ?? [])[1]; return [{ tool: 'browser_click', args: { ref: (/\[(\d+)\] button "Redraw"/.exec(last) ?? [])[1] } }]; },
  () => [{ tool: 'browser_click', args: { ref: applyId } }],
]);
const r12 = t12.at(-1);
console.log('redraw', JSON.stringify(String(r12?.output?.line ?? r12?.error).split('\n')[0]));
ok((await page.evaluate(() => window.ev)).includes('applied') && /found again/.test(String(r12?.output?.line)), 'a ref the site redrew is found again by what it was, and the click lands');
const timing = t12.filter((p) => p.type === 'tool-result').map((p) => p.output?.__timing).filter(Boolean);
console.log('timing', JSON.stringify(timing.at(-1)));
ok(timing.length === 3 && timing.every((t) => t.total >= 0 && 'look' in t) && 'act' in timing.at(-1) && 'settle' in timing.at(-1), 'each step says where its time went (act, settle, look, picture, total)');
// typing like a person keeps every character: dots, slashes, @, dashes (a period once went in as a Delete key)
await page.goto(`http://localhost:${port}/human`); await sleep(400);
const exact = 'https://www.linkedin.com/in/ana-silva_1/ ana@krita.dev, (x+y)=50% #1!';
await runScript('run13', [() => [{ tool: 'browser_read', args: {} }], (last) => [{ tool: 'browser_fill', args: { ref: (/\[(\d+)\] textbox "Name"/.exec(last) ?? [])[1], text: exact } }]]);
const ev13 = await page.evaluate(() => ({ ev: window.ev, value: document.querySelector('input').value }));
console.log('typed', JSON.stringify(ev13.value));
ok(ev13.value === exact, 'like a person, punctuation and URLs come out exactly');
ok(!ev13.ev.some((e) => e[0] === 'delete-key'), 'and the page never sees a Delete key');
// the clipboard: a real paste of what the agent collected, a table as cells, a multi-line cell kept in its cell
await page.goto(`http://localhost:${port}/paste`); await sleep(400);
const t14 = await runScript('run14', [() => [{ tool: 'browser_read', args: {} }], (last) => [{ tool: 'browser_click', args: { ref: (/\[(\d+)\] textbox "Sheet"/.exec(last) ?? [])[1] } }], () => [{ tool: 'browser_paste', args: {} }]]);
const pasted = await page.evaluate(() => window.pasted);
console.log('paste', JSON.stringify(t14.at(-1)?.output?.line ?? t14.at(-1)?.error), JSON.stringify(pasted)?.slice(0, 200));
ok(pasted?.trusted && /<table>/.test(pasted.html) && pasted.text === CLIP.tsv, 'browser_paste makes a real paste: a table (html) and tab-separated text, multi-line cell quoted');
// a step must not make the page re-lay out (it looked like a refresh on every click)
await page.goto(`http://localhost:${port}/flash`); await sleep(400);
await runScript('run15', [() => [{ tool: 'browser_read', args: {} }], async (last) => { await page.evaluate(() => { window.resizes = 0; }); return [{ tool: 'browser_click', args: { ref: (/\[(\d+)\] button "Go"/.exec(last) ?? [])[1] } }]; }, () => [{ tool: 'browser_screenshot', args: {} }], () => [{ tool: 'browser_read', args: {} }], async () => { globalThis.__flash = await page.evaluate(() => window.resizes); return []; }]);
const flash = { resizes: globalThis.__flash, title: await page.evaluate(() => document.title) }; // counted while the task ran: after the first read, through a click, a screenshot and another read
console.log('flash', JSON.stringify(flash));
ok(flash.title === 'clicked' && flash.resizes === 0, `reading, clicking and the pictures never resize the page (${flash.resizes} resize events)`);
// written-out \\t and \\n mean Tab and Enter; an attached JSON file can be read
await page.goto(`http://localhost:${port}/sheet`); await sleep(400);
await runScript('run16', [() => [{ tool: 'browser_click_at', args: { x: 50, y: 30 } }], () => [{ tool: 'browser_type', args: { text: 'A\\tB\\nC\\tD\\n' } }]]);
const cells16 = await page.evaluate(() => window.cells);
ok(JSON.stringify(cells16.slice(0, 2)) === '[["A","B"],["C","D"]]', `written-out \\t and \\n become cells and rows (${JSON.stringify(cells16)})`);
await call(`() => { globalThis.deskauto.setFiles([{ name: 'dataset.json', type: 'application/json', data: btoa(JSON.stringify({ tests: [{ site: 'a.com', result: 'pass' }] })) }]); return true; }`);
const t17 = await runScript('run17', [() => [{ tool: 'file_read', args: { name: 'dataset.json' } }]]);
ok(/a\.com/.test(String(t17[0]?.output?.text)) && t17[0]?.output?.total > 10, 'file_read reads an attached file');
// the whole page in one read: the bottom button is listed and clickable without scrolling
await page.goto(`http://localhost:${port}/long`); await sleep(400);
const t18 = await runScript('run18', [() => [{ tool: 'browser_read', args: {} }], (last) => [{ tool: 'browser_click', args: { ref: (/\[(\d+)\] button "Apply to the last one"/.exec(last) ?? [])[1] } }]]);
const read18 = String(t18[0]?.output?.state ?? '');
console.log('long read chars', read18.length, 'cut:', /lines cut/.test(read18));
ok(/Job 149/.test(read18) && /Apply to the last one/.test(read18) && !/lines cut/.test(read18), 'one read holds the whole long page');
ok(await page.title() === 'bottom clicked', 'the button far below the screen is clicked without scrolling');
console.log('ALL PASSED');
relay.close(); server.close(); process.exit(0);
