import { expect, test } from 'vitest';
import { mkdtempSync } from 'node:fs';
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
