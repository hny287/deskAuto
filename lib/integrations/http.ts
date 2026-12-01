import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { assertPublicUrl } from './web';

export type HttpConfig = { slug: string; baseUrl: string; methods: string[]; description: string; headers: Record<string, string> };
const BODY_MAX = 20_000;

/** One request tool per HTTP integration, confined to its base URL and allowed methods. Headers are added server-side. */
export function httpTool(c: HttpConfig) {
  const base = new URL(c.baseUrl.endsWith('/') ? c.baseUrl : `${c.baseUrl}/`);
  return createTool({
    id: `http_${c.slug}_request`,
    description: `${c.description}\nCall ${base.href} with a relative path. Allowed methods: ${c.methods.join(', ')}.`,
    inputSchema: z.object({
      method: z.string(),
      path: z.string().describe('relative to the base URL, may include a query string'),
      body: z.unknown().optional().describe('JSON body for POST, PUT or PATCH'),
    }),
    execute: async ({ method, path, body }) => {
      const m = method.toUpperCase();
      if (!c.methods.includes(m)) return { ok: false, error: `${m} is not allowed for this integration (allowed: ${c.methods.join(', ')}).` };
      const url = new URL(path.replace(/^\/+/, ''), base);
      if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return { ok: false, error: `The path must stay under ${base.href}.` };
      try {
        await assertPublicUrl(url.toString());
        const res = await fetch(url, {
          method: m,
          headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...c.headers },
          body: body !== undefined ? JSON.stringify(body) : undefined,
          redirect: 'error',
          signal: AbortSignal.timeout(30_000),
        });
        const text = await res.text();
        return { ok: res.ok, status: res.status, body: text.length > BODY_MAX ? `${text.slice(0, BODY_MAX)}…` : text };
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
    },
  });
}
