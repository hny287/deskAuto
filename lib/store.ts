import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { db } from './db';
import type { AppConfig } from './types';

const PREFIX = 'enc:v1:';

const key = () => {
  const secret = process.env.APP_SECRET;
  if (!secret || secret.length < 16) throw new Error('APP_SECRET (>=16 chars) must be set to store secrets');
  return createHash('sha256').update(`cua/${secret}`).digest();
};

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return PREFIX + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}

export function unseal(sealed: string): string | null {
  if (!sealed.startsWith(PREFIX)) return null;
  try {
    const raw = Buffer.from(sealed.slice(PREFIX.length), 'base64');
    const d = createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return null; // APP_SECRET changed: unrecoverable, treated as unset
  }
}

const empty = (): AppConfig => ({ models: [], integrations: [], presets: [], templates: [], secrets: {}, profiles: [] });

/** All settings (models, integrations, presets, templates, sealed secrets) are one jsonb row in Postgres. */
export async function readConfig(): Promise<AppConfig> {
  const row = await (await db()).selectFrom('settings').select('data').where('id', '=', 1).executeTakeFirst();
  return { ...empty(), ...(row?.data as Partial<AppConfig> | undefined) };
}

// ponytail: one in-process queue plus a row lock; enough for a single app process
let chain: Promise<unknown> = Promise.resolve();

/** Read-modify-write in one transaction with the row locked, so concurrent updates never lose each other. */
export function updateConfig(fn: (c: AppConfig) => AppConfig): Promise<AppConfig> {
  const run = async () => (await db()).transaction().execute(async (tx) => {
    await tx.insertInto('settings').values({ id: 1, data: JSON.stringify(empty()) }).onConflict((oc) => oc.column('id').doNothing()).execute();
    const row = await tx.selectFrom('settings').select('data').where('id', '=', 1).forUpdate().executeTakeFirstOrThrow();
    const next = fn({ ...empty(), ...(row.data as Partial<AppConfig>) });
    await tx.updateTable('settings').set({ data: JSON.stringify(next) }).where('id', '=', 1).execute();
    return next;
  });
  const p = chain.then(run, run);
  chain = p.catch(() => {});
  return p;
}
