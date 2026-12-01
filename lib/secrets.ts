import { HttpError } from './http';
import { db } from './db';
import { seal, unseal } from './store';

const NAME = /^[A-Za-z][\w.-]{0,63}$/;

/** Named secrets (passwords, tokens) the agent can type without ever seeing them. Sealed at rest. */
export const listSecretNames = async (userId: string) => (await listSecrets(userId)).map((r) => r.name);

/** Names, notes and dates; values never leave the server. */
export async function listSecrets(userId: string) {
  const rows = await (await db()).selectFrom('secrets').select(['name', 'note', 'updated_at', 'last_used_at']).where('user_id', '=', userId).orderBy('name').execute();
  return rows.map((r) => ({ name: r.name, note: r.note, updatedAt: r.updated_at.toISOString(), lastUsedAt: r.last_used_at?.toISOString() ?? null }));
}

export async function putSecret(userId: string, name: string, value: string, note?: string): Promise<void> {
  if (!NAME.test(name)) throw new HttpError(400, 'Secret names use letters, digits, dot, dash or underscore, starting with a letter.');
  if (!value) throw new HttpError(400, 'The secret value is empty.');
  const v = seal(value), updated_at = new Date().toISOString();
  const set = { value: v, updated_at, ...(note !== undefined ? { note } : {}) };
  await (await db()).insertInto('secrets').values({ user_id: userId, name, value: v, note: note ?? '' }).onConflict((oc) => oc.columns(['user_id', 'name']).doUpdateSet(set)).execute();
}

export async function deleteSecret(userId: string, name: string): Promise<void> {
  await (await db()).deleteFrom('secrets').where('user_id', '=', userId).where('name', '=', name).execute();
}

/** The plaintext, for type_secret only. Null when missing or unreadable (APP_SECRET changed). */
export async function readSecret(userId: string, name: string): Promise<string | null> {
  const k = await db();
  const row = await k.selectFrom('secrets').select('value').where('user_id', '=', userId).where('name', '=', name).executeTakeFirst();
  if (!row) return null;
  void k.updateTable('secrets').set({ last_used_at: new Date().toISOString() }).where('user_id', '=', userId).where('name', '=', name).execute().catch(() => {});
  return unseal(row.value);
}

const MIN_REDACT = 4; // shorter values would blank out ordinary text

/** Replace every stored secret value in any JSON-able value with [secret]. */
export function redact<T>(value: T, secrets: string[]): T {
  const vals = secrets.filter((v) => v.length >= MIN_REDACT);
  if (!vals.length) return value;
  const esc = (v: string) => JSON.stringify(v).slice(1, -1); // as it appears inside JSON strings
  let json = JSON.stringify(value);
  let hit = false;
  for (const v of vals) if (json.includes(esc(v))) { json = json.split(esc(v)).join('[secret]'); hit = true; }
  return hit ? (JSON.parse(json) as T) : value;
}

/** All stored secret values (for redaction only). */
export async function secretValues(userId: string | undefined): Promise<string[]> {
  if (!userId) return [];
  const all = await (await db()).selectFrom('secrets').select('value').where('user_id', '=', userId).execute();
  return all.map((r) => unseal(r.value)).filter((v): v is string => !!v);
}

export async function setSecretNote(userId: string, name: string, note: string): Promise<void> {
  const r = await (await db()).updateTable('secrets').set({ note }).where('user_id', '=', userId).where('name', '=', name).executeTakeFirst();
  if (!Number(r.numUpdatedRows)) throw new HttpError(404, `No secret named "${name}".`);
}
