import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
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
const file = () => join(process.env.DATA_DIR ?? './data', 'config.json');

export async function readConfig(): Promise<AppConfig> {
  try {
    return { ...empty(), ...JSON.parse(await readFile(file(), 'utf8')) };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return empty();
    throw e;
  }
}

// ponytail: single in-process chain; fine for one server process, not multi-process.
let chain: Promise<unknown> = Promise.resolve();

export function updateConfig(fn: (c: AppConfig) => AppConfig): Promise<AppConfig> {
  const run = async () => {
    const next = fn(await readConfig());
    const f = file();
    await mkdir(dirname(f), { recursive: true });
    const tmp = `${f}.${process.pid}.tmp`;
    try {
      await writeFile(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
      await rename(tmp, f);
    } catch (e) {
      await rm(tmp, { force: true }).catch(() => {});
      throw e;
    }
    return next;
  };
  const p = chain.then(run, run);
  chain = p.catch(() => {});
  return p;
}
