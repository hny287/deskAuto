import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const start = (env: Record<string, string>) =>
  spawnSync('node', ['server.mjs'], { env: { ...process.env, PORT: '0', APP_PASSWORD: '', ...env }, encoding: 'utf8', timeout: 20_000 });

describe('server.mjs exposure guard', () => {
  it('refuses to listen beyond localhost without APP_PASSWORD', () => {
    const r = start({ HOST: '0.0.0.0' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('APP_PASSWORD');
  });
});

describe('server.mjs settings from .env', () => {
  it('reads APP_PASSWORD from .env, so a public HOST with the password in .env is allowed past the guard', async () => {
    const { mkdtempSync, writeFileSync, copyFileSync, symlinkSync } = await import('node:fs');
    const { join } = await import('node:path');
    const dir = mkdtempSync(join((await import('node:os')).tmpdir(), 'srv-'));
    copyFileSync('server.mjs', join(dir, 'server.mjs'));
    symlinkSync(join(process.cwd(), 'server'), join(dir, 'server'));
    symlinkSync(join(process.cwd(), 'node_modules'), join(dir, 'node_modules'));
    writeFileSync(join(dir, '.env'), 'APP_PASSWORD=from-dotenv\n');
    const env: Record<string, string | undefined> = { ...process.env, PORT: '0', HOST: '0.0.0.0' };
    delete env.APP_PASSWORD;
    const r = spawnSync('node', ['server.mjs'], { cwd: dir, env, encoding: 'utf8', timeout: 8_000 });
    expect(r.stderr).not.toContain('Refusing to listen'); // got past the guard (Next itself then fails: no build in the temp dir)
  });
});
