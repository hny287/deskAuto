import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, expect, test } from 'vitest';

// The first release kept settings as one JSON row and runs in their own table: both move into the new tables.
const schema = `t_${randomBytes(6).toString('hex')}`;
const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
afterAll(async () => { await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await pool.end(); });

test('imports the old settings blob and runs table, then drops them', async () => {
  await pool.query(`CREATE SCHEMA "${schema}"; SET search_path TO "${schema}";
    CREATE TABLE settings (id integer primary key, data jsonb not null);
    CREATE TABLE runs (session_id text primary key, title text not null, profile text, preset_id text, model_config_id text, goal text not null,
      status text not null, steps integer not null default 0, updated_at timestamptz not null, integration_ids jsonb, instructions text);`);
  const data = {
    models: [{ id: 'm1', name: 'anthropic', provider: 'anthropic', model: 'claude-haiku-5-5', credentials: { apiKey: 'enc:v1:x' }, params: {}, priority: 0, enabled: true, vision: true, contextWindow: 1000 }],
    integrations: [{ id: 'i1', kind: 'search', name: 'Web', slug: 'web', enabled: true, config: { provider: 'tavily' }, secrets: 'enc:v1:y', disabledTools: [], approval: {} }],
    presets: [{ id: 'p1', name: 'Careful', isDefault: true, instructions: 'Go slow', roles: {}, integrations: [], toolOverrides: {} }],
    templates: [{ id: 't1', name: 'T', body: 'Hi {{x}}' }], secrets: { linkedin: 'enc:v1:z' }, profiles: [],
  };
  await pool.query(`INSERT INTO "${schema}".settings VALUES (1, $1)`, [JSON.stringify(data)]);
  await pool.query(`INSERT INTO "${schema}".runs VALUES ('s1', 'Old run', 'Shopper', null, 'm1', 'buy milk', 'idle', 4, now(), null, 'be nice'),
    ('s2', 'Live run', null, null, null, 'go', 'running', 1, now(), null, null)`);

  process.env.PG_SCHEMA = schema;
  const { db } = await import('@/lib/db');
  const k = await db();
  expect(await k.selectFrom('model_configs').select(['id', 'model', 'context_window']).execute()).toEqual([{ id: 'm1', model: 'claude-haiku-5-5', context_window: 1000 }]);
  expect((await k.selectFrom('integrations').select(['slug', 'secrets']).execute())).toEqual([{ slug: 'web', secrets: 'enc:v1:y' }]);
  expect((await k.selectFrom('presets').select(['name', 'is_default', 'instructions']).execute())).toEqual([{ name: 'Careful', is_default: true, instructions: 'Go slow' }]);
  expect((await k.selectFrom('templates').select('body').execute())).toEqual([{ body: 'Hi {{x}}' }]);
  expect((await k.selectFrom('secrets').select(['name', 'value']).execute())).toEqual([{ name: 'linkedin', value: 'enc:v1:z' }]);
  const sessions = await k.selectFrom('sessions').select(['id', 'title', 'profile', 'goal', 'steps', 'instructions', 'closed_at']).orderBy('id').execute();
  expect(sessions.map(({ closed_at, ...r }) => ({ ...r, closed: !!closed_at }))).toEqual([
    { id: 's1', title: 'Old run', profile: 'Shopper', goal: 'buy milk', steps: 4, instructions: 'be nice', closed: true },
    { id: 's2', title: 'Live run', profile: null, goal: 'go', steps: 1, instructions: '', closed: false }, // still resumable
  ]);
  const left = await pool.query(`SELECT to_regclass('"${schema}".settings') s, to_regclass('"${schema}".runs') r`);
  expect(left.rows[0]).toEqual({ s: null, r: null });
});
