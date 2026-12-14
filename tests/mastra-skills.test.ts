import { describe, expect, it } from 'vitest';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { Agent } from '@mastra/core/agent';
import { BUILTIN_SKILLS } from '@/lib/skills/builtins';
import { builtinRow, toMastra } from '@/lib/skills';

// What the model actually receives from a Mastra Agent with our skills: the skill tools, and the list of skills.
const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 5, text: 5, reasoning: 0 } };
const finish = (reason: string) => ({ type: 'finish', finishReason: { unified: reason, raw: reason }, usage });

describe('Mastra agent with skills', () => {
  it('offers skill, skill_search and skill_read, lists every skill, and loads a body on request', async () => {
    const seen: { tools: string[]; system: string; toolResult?: string }[] = [];
    let n = 0;
    const model = new MockLanguageModelV4({
      doStream: async (o: { tools?: { name: string }[]; prompt: { role: string; content: unknown }[] }) => {
        const system = o.prompt.filter((m) => m.role === 'system').map((m) => String(m.content)).join('\n');
        const toolMsg = o.prompt.find((m) => m.role === 'tool');
        seen.push({ tools: (o.tools ?? []).map((t) => t.name), system, toolResult: toolMsg ? JSON.stringify(toolMsg.content) : undefined });
        const parts = n++ === 0
          ? [{ type: 'tool-call', toolCallId: 'k1', toolName: 'skill', input: JSON.stringify({ name: 'site-search' }) }, finish('tool-calls')]
          : [{ type: 'text-start', id: 'x' }, { type: 'text-delta', id: 'x', delta: 'ok' }, { type: 'text-end', id: 'x' }, finish('stop')];
        return { stream: simulateReadableStream({ chunks: [{ type: 'stream-start', warnings: [] }, ...parts] as never[] }) };
      },
    } as never);
    const agent = new Agent({ id: 't', name: 't', instructions: 'base rules', model: model as never, skills: BUILTIN_SKILLS.map((s) => toMastra(builtinRow(s))) });
    const out = await agent.stream('find FDE jobs on this site', { maxSteps: 3 });
    await out.consumeStream?.() ?? (await (out as unknown as { text: Promise<string> }).text);
    expect(seen[0].tools).toEqual(expect.arrayContaining(['skill', 'skill_search', 'skill_read']));
    for (const s of BUILTIN_SKILLS) expect(seen[0].system).toContain(s.name);
    expect(seen[1].toolResult).toContain('Use the site');
  }, 30_000);
});
