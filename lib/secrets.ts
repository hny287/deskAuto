import { HttpError } from './http';
import { db } from './db';
import { seal, unseal } from './store';

const NAME = /^[A-Za-z][\w.-]{0,63}$/;

/** Named secrets (passwords, tokens) the agent can type without ever seeing them. Sealed at rest. */
export const listSecretNames = async () => (await (await db()).selectFrom('secrets').select('name').orderBy('name').execute()).map((r) => r.name);

export async function putSecret(name: string, value: string): Promise<void> {
  if (!NAME.test(name)) throw new HttpError(400, 'Secret names use letters, digits, dot, dash or underscore, starting with a letter.');
  if (!value) throw new HttpError(400, 'The secret value is empty.');
  const v = seal(value), updated_at = new Date().toISOString();
  await (await db()).insertInto('secrets').values({ name, value: v }).onConflict((oc) => oc.column('name').doUpdateSet({ value: v, updated_at })).execute();
}

export async function deleteSecret(name: string): Promise<void> {
  await (await db()).deleteFrom('secrets').where('name', '=', name).execute();
}

/** The plaintext, for type_secret only. Null when missing or unreadable (APP_SECRET changed). */
export async function readSecret(name: string): Promise<string | null> {
  const row = await (await db()).selectFrom('secrets').select('value').where('name', '=', name).executeTakeFirst();
  return row ? unseal(row.value) : null;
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
export async function secretValues(): Promise<string[]> {
  const all = await (await db()).selectFrom('secrets').select('value').execute();
  return all.map((r) => unseal(r.value)).filter((v): v is string => !!v);
}
