/**
 * Artifacts: visual answers the agent can show in the chat (the `present` tool). A fixed vocabulary of
 * blocks, validated, so the agent composes UI from parts the app knows how to draw; no code, no HTML.
 * Shared by the server (the tool's schema) and the browser (the renderer).
 */
import { z } from 'zod';

const text = (max = 2000) => z.string().max(max);
const url = z.string().url().refine((u) => /^https?:\/\//.test(u), 'http(s) links only');
const cell = z.union([z.string().max(500), z.number(), z.boolean(), z.null()]);

export const Block = z.discriminatedUnion('type', [
  z.object({ type: z.literal('markdown'), text: text(20_000) }),
  z.object({ type: z.literal('stats'), items: z.array(z.object({ label: text(60), value: text(40), hint: text(120).optional() })).min(1).max(8) }),
  z.object({
    type: z.literal('table'), caption: text(200).optional(),
    columns: z.array(text(80)).min(1).max(12), rows: z.array(z.array(cell).max(12)).max(200),
  }),
  z.object({
    type: z.literal('chart'), kind: z.enum(['bar', 'line']), title: text(120).optional(), unit: text(20).optional(),
    labels: z.array(text(40)).min(1).max(60),
    series: z.array(z.object({ name: text(60), values: z.array(z.number()).max(60) })).min(1).max(3),
  }),
  z.object({
    type: z.literal('cards'),
    items: z.array(z.object({
      title: text(160), subtitle: text(160).optional(), body: text(600).optional(), badge: text(40).optional(),
      url: url.optional(), image: url.optional(),
    })).min(1).max(12),
  }),
  z.object({ type: z.literal('checklist'), items: z.array(z.object({ text: text(300), done: z.boolean() })).min(1).max(40) }),
  z.object({ type: z.literal('links'), items: z.array(z.object({ title: text(200), url, note: text(300).optional() })).min(1).max(30) }),
  z.object({ type: z.literal('files'), items: z.array(z.object({ path: text(400), note: text(300).optional() })).min(1).max(40) }),
]);

export const Artifact = z.object({
  title: text(160).describe('A short heading for the artifact'),
  blocks: z.array(Block).min(1).max(12).describe('What to show, top to bottom'),
});

export type ArtifactSpec = z.infer<typeof Artifact>;
export type ArtifactBlock = z.infer<typeof Block>;
