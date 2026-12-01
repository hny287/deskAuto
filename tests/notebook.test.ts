import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'cua-nb-'));
const { readNotebook, writeNotebook, instructionsFor } = await import('@/lib/notebook');

describe('notebook', () => {
  it('starts empty and stores per session', async () => {
    expect(await readNotebook('s1')).toBe('');
    await writeNotebook('s1', '# Goal\n20 leads');
    expect(await readNotebook('s1')).toBe('# Goal\n20 leads');
    expect(await readNotebook('s2')).toBe('');
  });
  it('is part of the system prompt on every step, however long the run', async () => {
    await writeNotebook('s3', '# Done\nAcme, Globex');
    const prompt = await instructionsFor('s3', 'BASE');
    expect(prompt.startsWith('BASE')).toBe(true);
    expect(prompt).toContain('Acme, Globex');
  });
});
