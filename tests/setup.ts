import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { afterAll } from 'vitest';

// Tests use the desk_test database (TEST_DATABASE_URL from .env), each test file in its own schema, dropped afterwards.
if (existsSync('.env')) process.loadEnvFile('.env');
if (!process.env.TEST_DATABASE_URL) throw new Error('Set TEST_DATABASE_URL (a Postgres database for tests) in .env');
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.PG_SCHEMA = `t_${randomBytes(6).toString('hex')}`;
process.env.APP_SECRET = 'x'.repeat(32);
for (const k of ['AGENT_MODEL', 'OBSERVER_MODEL', 'EMBED_MODEL', 'AZURE_OPENAI_ENDPOINT', 'AZURE_OPENAI_API_KEY']) delete process.env[k];

afterAll(async () => {
  const { Pool } = await import('pg');
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  await pool.query(`DROP SCHEMA IF EXISTS "${process.env.PG_SCHEMA}" CASCADE`).catch(() => {});
  await pool.end();
});
