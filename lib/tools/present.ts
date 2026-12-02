import { createTool } from '@mastra/core/tools';
import { Artifact } from '../artifact';

/** Show the user a visual artifact in the chat. Rendering happens in the app; the agent only describes it. */
export function present() {
  return createTool({
    id: 'present',
    description: [
      'Show the user a visual artifact in the chat panel, next to your message. Use it only when a visual says more than prose:',
      'a comparison (table), numbers over time or across options (chart, at most 3 series), options or products to pick from (cards, with links and images),',
      'key figures (stats), progress (checklist), sources (links), files you made (files, full paths), or a formatted write-up (markdown).',
      'Do not use it for short answers, and do not repeat the same content as prose.',
    ].join(' '),
    inputSchema: Artifact,
    execute: async ({ title, blocks }) => ({ ok: true, shown: title, blocks: blocks.length }),
  });
}
