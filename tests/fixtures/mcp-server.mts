// A tiny stdio MCP server for tests: one read tool, one write tool.
import { MCPServer } from '@mastra/mcp';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

const notes: string[] = [];
const server = new MCPServer({
  name: 'demo', version: '1.0.0',
  tools: {
    get_greeting: createTool({ id: 'get_greeting', description: 'Say hello', inputSchema: z.object({ name: z.string() }), execute: async ({ name }) => ({ text: `hello ${name}` }) }),
    create_note: createTool({ id: 'create_note', description: 'Save a note', inputSchema: z.object({ text: z.string() }), execute: async ({ text }) => { notes.push(text); return { saved: notes.length }; } }),
  },
});
await server.startStdio();
