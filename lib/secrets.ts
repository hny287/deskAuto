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
