import { expect, test } from 'vitest';
import { mkdtempSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seal, unseal, readConfig, updateConfig } from '@/lib/store';

test('seal round-trips and hides plaintext', () => {
  process.env.APP_SECRET = 'x'.repeat(32);
  const s = seal('sk-123');
  expect(s.startsWith('enc:v1:')).toBe(true);
  expect(s).not.toContain('sk-123');
  expect(unseal(s)).toBe('sk-123');
});

test('unseal returns null when APP_SECRET changed', () => {
  process.env.APP_SECRET = 'a'.repeat(32);
  const s = seal('v');
  process.env.APP_SECRET = 'b'.repeat(32);
  expect(unseal(s)).toBeNull();
});

test('updateConfig serializes concurrent writers', async () => {
  process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'cua-'));
  await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      updateConfig((c) => ({ ...c, profiles: [...c.profiles, `p${i}`] })),
    ),
  );
  expect((await readConfig()).profiles).toHaveLength(20);
});

test('unseal returns null for unprefixed values', () => {
  process.env.APP_SECRET = 'x'.repeat(32);
  expect(unseal('plain')).toBeNull();
});

test('failed write leaves no tmp file', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cua-'));
  process.env.DATA_DIR = dir;
  // fn runs after the read: make the target a directory so rename (after the tmp write) fails
  await expect(updateConfig((c) => { mkdirSync(join(dir, 'config.json')); return c; })).rejects.toThrow();
  expect(readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([]);
});
