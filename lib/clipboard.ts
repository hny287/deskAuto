/**
 * The agent's clipboard, part of DeskAuto's memory: what it collects while it reads pages (a table: columns and rows,
 * or text), kept per chat on the server, so it never has to carry it in its head or retype it. It pastes it with a
 * real paste (the extension's browser_paste): Google Sheets splits the table into cells itself. Every change is a
 * clipboard event, so the chat and the dashboard show it, and it comes back with the session.
 */
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { HttpError } from './http';
import type { Session } from './sessions';

export type Clip = { columns: string[]; rows: string[][]; text: string };
export const emptyClip = (): Clip => ({ columns: [], rows: [], text: '' });

const MAX_ROWS = 2_000, MAX_COLUMNS = 50, MAX_CELL = 5_000;
const cell = (v: unknown) => String(v ?? '').slice(0, MAX_CELL);

/** Add rows (under columns, set by the first add) or set the text. Rows that do not fit the columns are refused. */
export function addToClip(c: Clip, add: { columns?: string[]; rows?: unknown[][]; text?: string }): Clip {
  let columns = c.columns;
  if (add.columns?.length) {
    const want = add.columns.slice(0, MAX_COLUMNS).map(cell);
    if (columns.length && want.join('\t') !== columns.join('\t')) throw new HttpError(400, `The clipboard's columns are ${columns.join(', ')}: use them, or clear it first.`);
    columns = want;
  }
  const rows = [...c.rows];
  for (const r of add.rows ?? []) {
    if (!Array.isArray(r)) throw new HttpError(400, 'Each row is a list of cells.');
    if (columns.length && r.length > columns.length) throw new HttpError(400, `This row has ${r.length} cells; the clipboard has ${columns.length} columns (${columns.join(', ')}).`);
    const width = columns.length || r.length;
    rows.push(Array.from({ length: width }, (_, i) => cell(r[i])));
  }
  if (rows.length > MAX_ROWS) throw new HttpError(400, `The clipboard holds at most ${MAX_ROWS} rows.`);
  return { columns, rows, text: add.text !== undefined ? cell(add.text).slice(0, 50_000) : c.text };
}

/** Tab-separated, as spreadsheets paste it: a cell with a tab, a newline or a quote is quoted, so it stays one cell. */
export function toTsv(c: Clip): string {
  if (!c.rows.length && !c.columns.length) return c.text;
  const q = (v: string) => (/[\t\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [...(c.columns.length ? [c.columns] : []), ...c.rows].map((r) => r.map(q).join('\t')).join('\n');
}

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** An HTML table (what a rich paste carries; Sheets and Docs keep its cells), or the text. */
export function toHtml(c: Clip): string {
  if (!c.rows.length && !c.columns.length) return esc(c.text).replace(/\n/g, '<br>');
  const row = (r: string[], tag: string) => `<tr>${r.map((v) => `<${tag}>${esc(v).replace(/\n/g, '<br>')}</${tag}>`).join('')}</tr>`;
  return `<table>${c.columns.length ? row(c.columns, 'th') : ''}${c.rows.map((r) => row(r, 'td')).join('')}</table>`;
}

export function clipSummary(c: Clip): string {
  if (!c.rows.length && !c.columns.length) return c.text ? `text, ${c.text.length} characters` : 'empty';
  return `${c.rows.length} ${c.rows.length === 1 ? 'row' : 'rows'} × ${c.columns.length} columns${c.columns.length ? ` (${c.columns.join(', ')})` : ''}`;
}

/** The clipboard tools (they run on the server; Your Chrome's agent calls them back here). */
export function clipboardTools(session: Session) {
  const save = (c: Clip) => {
    session.clipboard = c;
    session.events.push({ type: 'clipboard', columns: c.columns, rows: c.rows, text: c.text });
    return { ok: true, clipboard: clipSummary(c) };
  };
  return {
    clipboard_add: createTool({
      id: 'clipboard_add',
      description: 'Collect what you find into your clipboard instead of keeping it in your head: rows under columns (set the columns with the first add, e.g. ["Name","Title","Company","LinkedIn"]), each cell exactly as the page shows it; or text (a message to paste). Add as you go, a few rows at a time; it is kept for this chat, and you paste it with browser_paste.',
      inputSchema: z.object({
        columns: z.array(z.string()).max(MAX_COLUMNS).optional(),
        rows: z.array(z.array(z.string())).max(200).optional(),
        text: z.string().max(50_000).optional(),
      }),
      execute: async (add) => save(addToClip(session.clipboard ?? emptyClip(), add)),
    }),
    clipboard_read: createTool({
      id: 'clipboard_read',
      description: 'What your clipboard holds now (its rows, or its text).',
      inputSchema: z.object({}),
      execute: async () => {
        const c = session.clipboard ?? emptyClip();
        return { summary: clipSummary(c), columns: c.columns, rows: c.rows.slice(0, 200), text: c.text, tsv: toTsv(c), html: toHtml(c) };
      },
    }),
    clipboard_clear: createTool({
      id: 'clipboard_clear',
      description: 'Empty your clipboard (to start a new list).',
      inputSchema: z.object({}),
      execute: async () => save(emptyClip()),
    }),
  };
}
