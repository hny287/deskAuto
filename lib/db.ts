/**
 * The app's Postgres database through Kysely. Mastra's memory lives in the same database
 * (lib/storage.ts). DATABASE_URL picks the database; PG_SCHEMA (default public) the schema.
 */
import { Kysely, PostgresDialect, type ColumnType } from 'kysely';
import { Pool } from 'pg';
import type { SessionEvent, SessionStatus } from './types';

/** jsonb columns: written as JSON text, read back parsed. */
type Json<T> = ColumnType<T, string, string>;
type Stamp = ColumnType<Date, string | undefined, string>;

export interface DB {
  settings: { id: number; data: Json<unknown> };
  notebooks: { session_id: string; markdown: string; updated_at: Stamp };
  runs: {
    session_id: string; title: string; profile: string | null; preset_id: string | null; model_config_id: string | null;
    goal: string; status: SessionStatus; steps: number; updated_at: Stamp;
    integration_ids: Json<string[] | null>; instructions: string | null;
  };
  events: { session_id: string; seq: number; data: Json<SessionEvent> };
}

export const dbUrl = () => {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set (e.g. postgres://desk:…@127.0.0.1:5432/desk).');
  return url;
};

export const dbSchema = () => {
  const s = process.env.PG_SCHEMA || 'public';
  if (!/^\w{1,63}$/.test(s)) throw new Error('PG_SCHEMA must be a plain identifier.');
  return s;
};

async function migrate(db: Kysely<DB>, schema: string) {
  await db.schema.createSchema(schema).ifNotExists().execute();
  const s = db.schema.withSchema(schema);
  await s.createTable('settings').ifNotExists()
    .addColumn('id', 'integer', (c) => c.primaryKey())
    .addColumn('data', 'jsonb', (c) => c.notNull())
    .execute();
  await s.createTable('notebooks').ifNotExists()
    .addColumn('session_id', 'text', (c) => c.primaryKey())
    .addColumn('markdown', 'text', (c) => c.notNull())
    .addColumn('updated_at', 'timestamptz', (c) => c.notNull())
    .execute();
  await s.createTable('runs').ifNotExists()
    .addColumn('session_id', 'text', (c) => c.primaryKey())
    .addColumn('title', 'text', (c) => c.notNull())
    .addColumn('profile', 'text')
    .addColumn('preset_id', 'text')
    .addColumn('model_config_id', 'text')
    .addColumn('goal', 'text', (c) => c.notNull())
    .addColumn('status', 'text', (c) => c.notNull())
    .addColumn('steps', 'integer', (c) => c.notNull().defaultTo(0))
    .addColumn('updated_at', 'timestamptz', (c) => c.notNull())
    .addColumn('integration_ids', 'jsonb')
    .addColumn('instructions', 'text')
    .execute();
  await s.createTable('events').ifNotExists()
    .addColumn('session_id', 'text', (c) => c.notNull())
    .addColumn('seq', 'integer', (c) => c.notNull())
    .addColumn('data', 'jsonb', (c) => c.notNull())
    .addPrimaryKeyConstraint('events_pk', ['session_id', 'seq'])
    .execute();
}

const g = globalThis as typeof globalThis & { __cuaDb?: Map<string, Promise<Kysely<DB>>> };
const dbs = (g.__cuaDb ??= new Map());

/** The database, with its tables created on first use. */
export function db(): Promise<Kysely<DB>> {
  const url = dbUrl();
  const schema = dbSchema();
  const key = `${url}#${schema}`;
  let p = dbs.get(key);
  if (!p) {
    p = (async () => {
      const pool = new Pool({ connectionString: url, max: 10 });
      pool.on('connect', (c) => { void c.query(`SET search_path TO "${schema}", public`); });
      const k = new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
      await migrate(k, schema);
      return k.withSchema(schema);
    })();
    dbs.set(key, p);
    p.catch(() => dbs.delete(key));
  }
  return p;
}
