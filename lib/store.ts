import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';

/**
 * The vault: values (API keys, passwords, integration secrets) are sealed with AES-256-GCM under a key
 * derived from APP_SECRET with scrypt (memory-hard: 128 MB per guess), so a stolen database plus a guessable
 * APP_SECRET is still expensive to crack. Format enc:v2: base64(salt 16 | iv 12 | tag 16 | ciphertext).
 * enc:v1: (first release: key = sha256) still opens; the database re-seals those on start (lib/db.ts).
 */
const V1 = 'enc:v1:';
const V2 = 'enc:v2:';
const SCRYPT = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };

const secret = () => {
  const s = process.env.APP_SECRET;
  if (!s || s.length < 16) throw new Error('APP_SECRET (>=16 chars) must be set to store secrets');
  return s;
};

// ponytail: one salt per process, keys cached per (secret, salt): scrypt runs once per salt, not per value.
const processSalt = randomBytes(16);
const keys = new Map<string, Buffer>();
function keyFor(salt: Buffer): Buffer {
  const id = `${createHash('sha256').update(secret()).digest('hex')}:${salt.toString('hex')}`;
  let k = keys.get(id);
  if (!k) keys.set(id, (k = scryptSync(secret(), salt, 32, SCRYPT)));
  return k;
}
const keyV1 = () => createHash('sha256').update(`cua/${secret()}`).digest();

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', keyFor(processSalt), iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return V2 + Buffer.concat([processSalt, iv, c.getAuthTag(), body]).toString('base64');
}

export function unseal(sealed: string): string | null {
  try {
    if (sealed.startsWith(V2)) {
      const raw = Buffer.from(sealed.slice(V2.length), 'base64');
      return open(keyFor(raw.subarray(0, 16)), raw.subarray(16));
    }
    if (sealed.startsWith(V1)) return open(keyV1(), Buffer.from(sealed.slice(V1.length), 'base64'));
    return null;
  } catch {
    return null; // APP_SECRET changed: unrecoverable, treated as unset
  }
}

function open(key: Buffer, raw: Buffer): string {
  const d = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
}

/** A first-release value, re-sealed with the scrypt key; null when it is not v1 or will not open. */
export function reseal(sealed: string): string | null {
  if (!sealed.startsWith(V1)) return null;
  const plain = unseal(sealed);
  return plain === null ? null : seal(plain);
}
