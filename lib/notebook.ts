import { db } from './db';

/** The task notebook: goal, done, next and running lists. Never compacted; shown to the model every step. */
export async function readNotebook(sessionId: string): Promise<string> {
  const row = await (await db()).selectFrom('notebooks').select('markdown').where('session_id', '=', sessionId).executeTakeFirst();
  return row?.markdown ?? '';
}

export async function writeNotebook(sessionId: string, markdown: string): Promise<void> {
  const now = new Date().toISOString();
  await (await db()).insertInto('notebooks').values({ session_id: sessionId, markdown, updated_at: now })
    .onConflict((oc) => oc.column('session_id').doUpdateSet({ markdown, updated_at: now })).execute();
}

/** System prompt for one step: the base prompt plus the current notebook. */
export async function instructionsFor(sessionId: string, base: string): Promise<string> {
  const nb = (await readNotebook(sessionId)).trim();
  return `${base}\n\n## Your notebook\n${nb || '(empty — write the goal and your plan with notebook_update before you start)'}`;
}
