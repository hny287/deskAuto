import { db } from './db';

/** The task notebook: goal, done, next and running lists. Never compacted; shown to the model every step. */
export async function readNotebook(sessionId: string): Promise<string> {
  const r = await (await db()).execute({ sql: 'SELECT markdown FROM notebooks WHERE session_id = ?', args: [sessionId] });
  return (r.rows[0]?.markdown as string | undefined) ?? '';
}

export async function writeNotebook(sessionId: string, markdown: string): Promise<void> {
  await (await db()).execute({
    sql: 'INSERT INTO notebooks (session_id, markdown, updated_at) VALUES (?, ?, ?) ON CONFLICT(session_id) DO UPDATE SET markdown = excluded.markdown, updated_at = excluded.updated_at',
    args: [sessionId, markdown, new Date().toISOString()],
  });
}

/** System prompt for one step: the base prompt plus the current notebook. */
export async function instructionsFor(sessionId: string, base: string): Promise<string> {
  const nb = (await readNotebook(sessionId)).trim();
  return `${base}\n\n## Your notebook\n${nb || '(empty — write the goal and your plan with notebook_update before you start)'}`;
}
