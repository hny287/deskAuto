/**
 * The side panel talks to DeskAuto through its existing MCP tools (lib/mcp/tools.ts at /api/mcp, Streamable HTTP,
 * stateless): start_task, get_session, get_steps, answer, stop_session. The extension's API key is the auth.
 */

let n = 0;

/**
 * Call one MCP tool and return its result (structuredContent, else the JSON in its text content).
 * @param {string} address e.g. https://desk.example.com
 * @param {string} key the extension's dka_… key
 * @param {string} tool
 * @param {object} args
 * @param {typeof fetch} [fetchFn]
 */
export async function mcpCall(address, key, tool, args, fetchFn = fetch) {
  const r = await fetchFn(`${address}/api/mcp`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name: tool, arguments: args } }),
  });
  const body = await r.text();
  if (!r.ok) throw new Error(`DeskAuto answered ${r.status}: ${body.slice(0, 200)}`);
  // An SSE reply carries the JSON-RPC message on its last data: line.
  const json = (r.headers.get('content-type') ?? '').includes('text/event-stream')
    ? body.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).at(-1) ?? ''
    : body;
  const msg = JSON.parse(json);
  if (msg.error) throw new Error(msg.error.message ?? 'DeskAuto refused the call.');
  const res = msg.result ?? {};
  const text = res.content?.find((c) => c.type === 'text')?.text;
  if (res.isError) throw new Error(text ?? 'The call failed.');
  if (res.structuredContent) return res.structuredContent;
  try { return text ? JSON.parse(text) : {}; } catch { return { text }; }
}
