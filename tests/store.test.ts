import { expect, test } from 'vitest';
import { seal, unseal } from '@/lib/store';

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

test('unseal returns null for unprefixed values', () => {
  process.env.APP_SECRET = 'x'.repeat(32);
  expect(unseal('plain')).toBeNull();
});

