/**
 * DeskAuto's MCP server (Streamable HTTP) for other platforms: Claude, Cursor, other agents. Mastra's MCPServer
 * needs Node's request and response, which App Router handlers don't give, so this one endpoint is a Pages API
 * route. Auth: "Authorization: Bearer dka_…" (an API key from Account → Connect over MCP); the tools then act
 * as that key's owner.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { MCPServer } from '@mastra/mcp';
import { userForKey } from '@/lib/api-keys';
import { deskTools, MCP_INSTRUCTIONS } from '@/lib/mcp/tools';

export const config = { api: { bodyParser: false } }; // the MCP server reads the raw body itself

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const key = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
  const user = await userForKey(key);
  if (!user) {
    res.setHeader('WWW-Authenticate', 'Bearer realm="DeskAuto"');
    res.status(401).json({ error: 'Send Authorization: Bearer <API key>. Create one on DeskAuto under Account → Connect over MCP.' });
    return;
  }
  const proto = String(req.headers['x-forwarded-proto'] ?? 'http').split(',')[0];
  const base = process.env.PUBLIC_URL?.replace(/\/$/, '') || `${proto}://${req.headers.host}`;
  const server = new MCPServer({
    id: 'deskauto', name: 'DeskAuto', version: '1.0.0', instructions: MCP_INSTRUCTIONS,
    description: 'Run AI agents on their own desktops or browsers: start tasks, watch them, answer their questions.',
    tools: deskTools(user, base), legacy: 'stateless',
  });
  try {
    await server.startHTTP({ url: new URL(req.url ?? '/api/mcp', base), httpPath: '/api/mcp', req, res });
  } catch (e) {
    if (!res.headersSent) res.status(500).json({ error: (e as Error).message });
  }
}
