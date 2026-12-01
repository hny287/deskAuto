import { HttpError } from './http';
import { readConfig, seal, unseal, updateConfig } from './store';

const NAME = /^[A-Za-z][\w.-]{0,63}$/;

/** Named secrets (passwords, tokens) the agent can type without ever seeing them. Sealed at rest. */
export const listSecretNames = async () => Object.keys((await readConfig()).secrets).sort();

export async function putSecret(name: string, value: string): Promise<void> {
  if (!NAME.test(name)) throw new HttpError(400, 'Secret names use letters, digits, dot, dash or underscore, starting with a letter.');
  if (!value) throw new HttpError(400, 'The secret value is empty.');
  await updateConfig((c) => ({ ...c, secrets: { ...c.secrets, [name]: seal(value) } }));
}

export async function deleteSecret(name: string): Promise<void> {
  await updateConfig((c) => {
    const secrets = { ...c.secrets };
    delete secrets[name];
    return { ...c, secrets };
  });
}

/** The plaintext, for type_secret only. Null when missing or unreadable (APP_SECRET changed). */
export async function readSecret(name: string): Promise<string | null> {
  const sealed = (await readConfig()).secrets[name];
  return sealed ? unseal(sealed) : null;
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
  const all = (await readConfig()).secrets;
  return Object.values(all).map((v) => unseal(v)).filter((v): v is string => !!v);
}
