/**
 * Web search and page reading for the agent, ported from memlane packages/agents/src/web.ts.
 * Reading a page is a server-side fetch a model can steer, so every hop (redirects included)
 * must resolve to a public address unless ALLOW_PRIVATE_NETWORK=true.
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export type WebResult = { title: string; url: string; snippet: string };
export type SearchProvider = 'tavily' | 'brave' | 'serper' | 'exa' | 'duckduckgo';

const UA = 'Mozilla/5.0 (compatible; Desk/1.0)';
const TIMEOUT_MS = 12_000;
const allowPrivate = () => process.env.ALLOW_PRIVATE_NETWORK === 'true';

async function getJson(url: string, init: RequestInit): Promise<unknown> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`search provider returned ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

const decode = (s: string) => s
  .replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

async function duckduckgo(query: string, limit: number): Promise<WebResult[]> {
  const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
    headers: { 'user-agent': UA, accept: 'text/html' }, signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`DuckDuckGo returned ${res.status}`);
  const html = await res.text();
  const out: WebResult[] = [];
  for (const b of html.split('class="result results_links').slice(1)) {
    const link = b.match(/class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!link) continue;
    let url = link[1].replace(/&amp;/g, '&');
    const wrapped = url.match(/[?&]uddg=([^&]+)/);
    if (wrapped) url = decodeURIComponent(wrapped[1]);
    if (url.startsWith('//')) url = `https:${url}`;
    if (!/^https?:\/\//.test(url) || /duckduckgo\.com\/y\.js/.test(url)) continue; // skip ads
    const snippet = b.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/)?.[1] ?? '';
    out.push({ title: decode(link[2]), url, snippet: decode(snippet) });
    if (out.length >= limit) break;
  }
  return out;
}

export async function webSearch(query: string, limit: number, o: { provider: SearchProvider; apiKey?: string }): Promise<WebResult[]> {
  const key = o.apiKey ?? '';
  let results: WebResult[];
  switch (o.provider) {
    case 'tavily': {
      const j = await getJson('https://api.tavily.com/search', {
        method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({ query, max_results: limit, search_depth: 'basic' }),
      }) as { results?: { title: string; url: string; content: string }[] };
      results = (j.results ?? []).map((r) => ({ title: r.title, url: r.url, snippet: r.content }));
      break;
    }
    case 'brave': {
      const j = await getJson(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${limit}`, {
        headers: { accept: 'application/json', 'x-subscription-token': key },
      }) as { web?: { results?: { title: string; url: string; description: string }[] } };
      results = (j.web?.results ?? []).map((r) => ({ title: decode(r.title), url: r.url, snippet: decode(r.description ?? '') }));
      break;
    }
    case 'serper': {
      const j = await getJson('https://google.serper.dev/search', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key }, body: JSON.stringify({ q: query, num: limit }),
      }) as { organic?: { title: string; link: string; snippet: string }[] };
      results = (j.organic ?? []).map((r) => ({ title: r.title, url: r.link, snippet: r.snippet ?? '' }));
      break;
    }
    case 'exa': {
      const j = await getJson('https://api.exa.ai/search', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key },
        body: JSON.stringify({ query, numResults: limit, contents: { text: { maxCharacters: 400 } } }),
      }) as { results?: { title: string; url: string; text?: string }[] };
      results = (j.results ?? []).map((r) => ({ title: r.title ?? r.url, url: r.url, snippet: r.text ?? '' }));
      break;
    }
    default:
      results = await duckduckgo(query, limit);
  }
  return results.slice(0, limit);
}

/** Addresses a model must never make this server talk to. */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
      (a === 169 && b === 254) || // link-local, cloud metadata
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith('::ffff:')) return isPrivateAddress(v6.slice(7));
  return v6 === '::' || v6 === '::1' || v6.startsWith('fc') || v6.startsWith('fd') ||
    v6.startsWith('fe8') || v6.startsWith('fe9') || v6.startsWith('fea') || v6.startsWith('feb') || v6.startsWith('ff');
}

export async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error('not a valid URL'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('only http and https addresses are allowed');
  if (url.username || url.password) throw new Error('URLs with credentials are not allowed');
  if (allowPrivate()) return url;
  if (url.port && !['80', '443'].includes(url.port)) throw new Error('only standard web ports are allowed');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (/^(localhost|.*\.local|.*\.internal|metadata\.google\.internal)$/i.test(host)) throw new Error('internal hosts are not allowed');
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) throw new Error('that address is not on the public internet');
  return url;
}

const MAX_BYTES = 3 * 1024 * 1024;

/** Fetch a public page as text. Every redirect hop is re-checked. */
export async function readWebpage(raw: string, maxChars = 20_000): Promise<{ url: string; title: string; text: string; truncated: boolean }> {
  let url = await assertPublicUrl(raw);
  let res: Response | null = null;
  for (let hop = 0; hop < 4; hop++) {
    res = await fetch(url, { redirect: 'manual', headers: { 'user-agent': UA, accept: 'text/html,text/plain,application/json;q=0.9,*/*;q=0.5' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (!next) break;
    url = await assertPublicUrl(new URL(next, url).toString());
  }
  if (!res || !res.ok) throw new Error(`the page returned ${res?.status ?? 'no response'}`);
  const type = (res.headers.get('content-type') ?? '').toLowerCase();
  if (Number(res.headers.get('content-length') ?? 0) > MAX_BYTES) throw new Error('the page is too large to read');
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength > MAX_BYTES) throw new Error('the page is too large to read');
  let title = url.hostname;
  let text: string;
  if (type.includes('html')) {
    const html = buf.toString('utf8');
    title = decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '') || title;
    // ponytail: plain tag stripping, not Markdown conversion; the browser tools read pages properly
    text = html
      .replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
      .replace(/[ \t]+/g, ' ').replace(/\n\s*/g, '\n');
  } else if (type.startsWith('text/') || type.includes('json') || type.includes('xml')) {
    text = buf.toString('utf8');
  } else {
    throw new Error(`can't read ${type || 'this kind of file'}; download it with run_command instead`);
  }
  text = text.replace(/\n{3,}/g, '\n\n').trim();
  const truncated = text.length > maxChars;
  return { url: url.toString(), title, text: truncated ? text.slice(0, maxChars) : text, truncated };
}
