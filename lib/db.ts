/**
 * The app's Postgres database through Kysely. Mastra's memory lives in the same database
 * (lib/storage.ts). DATABASE_URL picks the database; PG_SCHEMA (default public) the schema.
 */
import { Kysely, PostgresDialect, sql, type ColumnType } from 'kysely';
import { Pool } from 'pg';
import { reseal } from './store';
import type { Budgets, SessionEvent, SessionStatus } from './types';

/** jsonb columns: written as JSON text, read back parsed. */
type Json<T> = ColumnType<T, string, string>;
type Stamp = ColumnType<Date, string | undefined, string>;

type Created = ColumnType<Date, string | undefined, never>;
type Json0<T> = ColumnType<T, string | undefined, string>; // jsonb with a default
/** A column with a database default: optional on insert. */
type Def<T> = ColumnType<T, T | undefined, T>;

type NullStr = ColumnType<string | null, string | null | undefined, string | null>;
type NullDate = ColumnType<Date | null, string | null | undefined, string | null>;

export type Role = 'owner' | 'admin' | 'member';

export interface DB {
  users: {
    id: string; email: string; name: string; password_hash: NullStr; role: Role; disabled: Def<boolean>; token_version: Def<number>;
    invite_hash: NullStr; invite_expires: NullDate; last_seen_at: NullDate; created_at: Created; updated_at: Stamp;
  };
  model_configs: {
    id: string; name: string; provider: string; model: string;
    credentials: Json0<Record<string, string>>; params: Json0<Record<string, number>>;
    priority: Def<number>; enabled: Def<boolean>; vision: Def<boolean>; context_window: number; created_at: Created; updated_at: Stamp;
  };
  integrations: {
    id: string; kind: string; name: string; slug: string; enabled: Def<boolean>; config: Json<unknown>; secrets: Def<string>;
    disabled_tools: Json0<string[]>; approval: Json0<Record<string, string>>; created_at: Created; updated_at: Stamp;
  };
  presets: {
    id: string; name: string; is_default: Def<boolean>; instructions: Def<string>;
    roles: Json0<Record<string, string>>; integrations: Json0<string[]>;
    tool_overrides: Json0<Record<string, { enabled?: boolean; requireApproval?: boolean }>>;
    budgets: Json<Budgets | null>; autonomy: ColumnType<string | null, string | null | undefined, string | null>; created_at: Created; updated_at: Stamp;
  };
  templates: { id: string; name: string; body: string; created_at: Created; updated_at: Stamp };
  secrets: { user_id: NullStr; name: string; value: string; note: Def<string>; last_used_at: ColumnType<Date | null, string | null | undefined, string | null>; created_at: Created; updated_at: Stamp };
  api_keys: { id: string; user_id: string; name: string; prefix: string; hash: string; created_at: Created; last_used_at: ColumnType<Date | null, string | null | undefined, string | null> };
  profiles: { user_id: NullStr; name: string; notes: ColumnType<string, string | undefined, string>; created_at: Created; last_used_at: ColumnType<Date | null, string | null | undefined, string | null> };
  sessions: {
    id: string; user_id: NullStr; title: string; profile: string | null; preset_id: string | null; model_config_id: string | null;
    integration_ids: Json<string[] | null>; instructions: string; goal: string | null; status: SessionStatus; steps: number; autonomy: ColumnType<string | null, string | null | undefined, string | null>;
    kind: ColumnType<string, string | undefined, string>; browser_id: ColumnType<string | null, string | null | undefined, string | null>; desktop_id: ColumnType<string | null, string | null | undefined, string | null>;
    created_at: Created; updated_at: Stamp; closed_at: ColumnType<Date | null, string | null | undefined, string | null>;
    skills: Json0<string[]>; // skills attached to the session (lib/skills)
  };
  skills: { id: string; name: string; description: string; body: string; files: Json0<Record<string, string>>; sites: Json0<string[]>; created_by: NullStr; created_at: Created; updated_at: Stamp };
  notebooks: { session_id: string; markdown: string; updated_at: Stamp };
  events: { session_id: string; seq: number; data: Json<SessionEvent> };
  frames: { id: string; session_id: string; user_id: NullStr; created_at: Created; data: Buffer };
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

const now = sql`now()`;

async function migrate(db: Kysely<DB>, schema: string) {
  await db.schema.createSchema(schema).ifNotExists().execute();
  const s = db.schema.withSchema(schema);
  const ts = (t: ReturnType<typeof s.createTable>) => t
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(now))
    .addColumn('updated_at', 'timestamptz', (c) => c.notNull().defaultTo(now));
  await ts(s.createTable('model_configs').ifNotExists()
    .addColumn('id', 'text', (c) => c.primaryKey())
    .addColumn('name', 'text', (c) => c.notNull())
    .addColumn('provider', 'text', (c) => c.notNull())
    .addColumn('model', 'text', (c) => c.notNull())
    .addColumn('credentials', 'jsonb', (c) => c.notNull().defaultTo(sql`'{}'`))
    .addColumn('params', 'jsonb', (c) => c.notNull().defaultTo(sql`'{}'`))
    .addColumn('priority', 'integer', (c) => c.notNull().defaultTo(0))
    .addColumn('enabled', 'boolean', (c) => c.notNull().defaultTo(true))
    .addColumn('vision', 'boolean', (c) => c.notNull().defaultTo(false))
    .addColumn('context_window', 'integer', (c) => c.notNull())).execute();
  await ts(s.createTable('integrations').ifNotExists()
    .addColumn('id', 'text', (c) => c.primaryKey())
    .addColumn('kind', 'text', (c) => c.notNull())
    .addColumn('name', 'text', (c) => c.notNull())
    .addColumn('slug', 'text', (c) => c.notNull().unique())
    .addColumn('enabled', 'boolean', (c) => c.notNull().defaultTo(true))
    .addColumn('config', 'jsonb', (c) => c.notNull())
    .addColumn('secrets', 'text', (c) => c.notNull().defaultTo(''))
    .addColumn('disabled_tools', 'jsonb', (c) => c.notNull().defaultTo(sql`'[]'`))
    .addColumn('approval', 'jsonb', (c) => c.notNull().defaultTo(sql`'{}'`))).execute();
  await ts(s.createTable('presets').ifNotExists()
    .addColumn('id', 'text', (c) => c.primaryKey())
    .addColumn('name', 'text', (c) => c.notNull())
    .addColumn('is_default', 'boolean', (c) => c.notNull().defaultTo(false))
    .addColumn('instructions', 'text', (c) => c.notNull().defaultTo(''))
    .addColumn('roles', 'jsonb', (c) => c.notNull().defaultTo(sql`'{}'`))
    .addColumn('integrations', 'jsonb', (c) => c.notNull().defaultTo(sql`'[]'`))
    .addColumn('tool_overrides', 'jsonb', (c) => c.notNull().defaultTo(sql`'{}'`))
    .addColumn('budgets', 'jsonb')).execute();
  await ts(s.createTable('templates').ifNotExists()
    .addColumn('id', 'text', (c) => c.primaryKey())
    .addColumn('name', 'text', (c) => c.notNull())
    .addColumn('body', 'text', (c) => c.notNull())).execute();
  await ts(s.createTable('secrets').ifNotExists()
    .addColumn('name', 'text', (c) => c.primaryKey())
    .addColumn('value', 'text', (c) => c.notNull())).execute();
  // API keys for the MCP server (/api/mcp): only a SHA-256 of each key is kept.
  await s.createTable('api_keys').ifNotExists()
    .addColumn('id', 'text', (c) => c.primaryKey())
    .addColumn('user_id', 'text', (c) => c.notNull())
    .addColumn('name', 'text', (c) => c.notNull())
    .addColumn('prefix', 'text', (c) => c.notNull())
    .addColumn('hash', 'text', (c) => c.notNull().unique())
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(now))
    .addColumn('last_used_at', 'timestamptz')
    .execute();
  // Team skills (lib/skills): know-how the agent loads when it needs it.
  await s.createTable('skills').ifNotExists()
    .addColumn('id', 'text', (c) => c.primaryKey())
    .addColumn('name', 'text', (c) => c.notNull().unique())
    .addColumn('description', 'text', (c) => c.notNull())
    .addColumn('body', 'text', (c) => c.notNull())
    .addColumn('files', 'jsonb', (c) => c.notNull().defaultTo(sql`'{}'`))
    .addColumn('created_by', 'text')
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(now))
    .addColumn('updated_at', 'timestamptz', (c) => c.notNull().defaultTo(now))
    .execute();
  await s.createTable('profiles').ifNotExists()
    .addColumn('name', 'text', (c) => c.primaryKey())
    .addColumn('notes', 'text', (c) => c.notNull().defaultTo(''))
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(now))
    .addColumn('last_used_at', 'timestamptz')
    .execute();
  await ts(s.createTable('sessions').ifNotExists()
    .addColumn('id', 'text', (c) => c.primaryKey())
    .addColumn('title', 'text', (c) => c.notNull())
    .addColumn('profile', 'text')
    .addColumn('preset_id', 'text')
    .addColumn('model_config_id', 'text')
    .addColumn('integration_ids', 'jsonb')
    .addColumn('instructions', 'text', (c) => c.notNull().defaultTo(''))
    .addColumn('goal', 'text')
    .addColumn('status', 'text', (c) => c.notNull())
    .addColumn('steps', 'integer', (c) => c.notNull().defaultTo(0))
    .addColumn('closed_at', 'timestamptz')).execute();
  await s.createTable('notebooks').ifNotExists()
    .addColumn('session_id', 'text', (c) => c.primaryKey())
    .addColumn('markdown', 'text', (c) => c.notNull())
    .addColumn('updated_at', 'timestamptz', (c) => c.notNull())
    .execute();
  // Step pictures, kept for a session's replay after it ends (lib/frames).
  await s.createTable('frames').ifNotExists()
    .addColumn('id', 'text', (c) => c.primaryKey())
    .addColumn('session_id', 'text', (c) => c.notNull())
    .addColumn('user_id', 'text')
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(now))
    .addColumn('data', 'bytea', (c) => c.notNull())
    .execute();
  await sql.raw(`CREATE INDEX IF NOT EXISTS frames_session ON "${schema}".frames (session_id, created_at)`).execute(db);
  await s.createTable('events').ifNotExists()
    .addColumn('session_id', 'text', (c) => c.notNull())
    .addColumn('seq', 'integer', (c) => c.notNull())
    .addColumn('data', 'jsonb', (c) => c.notNull())
    .addPrimaryKeyConstraint('events_pk', ['session_id', 'seq'])
    .execute();
  await ts(s.createTable('users').ifNotExists()
    .addColumn('id', 'text', (c) => c.primaryKey())
    .addColumn('email', 'text', (c) => c.notNull().unique())
    .addColumn('name', 'text', (c) => c.notNull())
    .addColumn('password_hash', 'text')
    .addColumn('role', 'text', (c) => c.notNull())
    .addColumn('disabled', 'boolean', (c) => c.notNull().defaultTo(false))
    .addColumn('token_version', 'integer', (c) => c.notNull().defaultTo(0))
    .addColumn('invite_hash', 'text')
    .addColumn('invite_expires', 'timestamptz')
    .addColumn('last_seen_at', 'timestamptz')).execute();
  // Columns added after the first Postgres release.
  for (const [table, col] of [
    ['secrets', "note text NOT NULL DEFAULT ''"], ['secrets', 'last_used_at timestamptz'], ['presets', 'autonomy text'], ['sessions', 'autonomy text'],
    ['sessions', 'user_id text'], ['profiles', 'user_id text'], ['secrets', 'user_id text'], ['sessions', "kind text NOT NULL DEFAULT 'desktop'"], ['sessions', 'browser_id text'], ['sessions', 'desktop_id text'], ['sessions', "skills jsonb NOT NULL DEFAULT '[]'"], ['skills', "sites jsonb NOT NULL DEFAULT '[]'"],
  ]) {
    await sql.raw(`ALTER TABLE "${schema}"."${table}" ADD COLUMN IF NOT EXISTS ${col}`).execute(db);
  }
  // Secret names are unique per person, not across the install.
  await sql.raw(`ALTER TABLE "${schema}".secrets DROP CONSTRAINT IF EXISTS secrets_pkey`).execute(db);
  await sql.raw(`CREATE UNIQUE INDEX IF NOT EXISTS secrets_user_name ON "${schema}".secrets (user_id, name)`).execute(db);
  await sql.raw(`CREATE INDEX IF NOT EXISTS sessions_user ON "${schema}".sessions (user_id, closed_at)`).execute(db);
  await importOldLayout(db.withSchema(schema), schema);
  if (process.env.APP_SECRET) await upgradeSealed(db.withSchema(schema));
}

/** Re-seal values the first release sealed (enc:v1:, sha256 key) with the scrypt-derived key. */
export async function upgradeSealed(db: Kysely<DB>): Promise<void> {
  for (const r of await db.selectFrom('secrets').select(['name', 'value']).where('value', 'like', 'enc:v1:%').execute()) {
    const v = reseal(r.value);
    if (v) await db.updateTable('secrets').set({ value: v }).where('name', '=', r.name).execute();
  }
  for (const r of await db.selectFrom('integrations').select(['id', 'secrets']).where('secrets', 'like', 'enc:v1:%').execute()) {
    const v = reseal(r.secrets);
    if (v) await db.updateTable('integrations').set({ secrets: v }).where('id', '=', r.id).execute();
  }
  for (const r of await db.selectFrom('model_configs').select(['id', 'credentials']).execute()) {
    const next = Object.fromEntries(Object.entries(r.credentials).map(([k, v]) => [k, reseal(v) ?? v]));
    if (JSON.stringify(next) !== JSON.stringify(r.credentials)) {
      await db.updateTable('model_configs').set({ credentials: JSON.stringify(next) }).where('id', '=', r.id).execute();
    }
  }
}

/** One time: copy the first release's settings blob and runs table into the tables above, then drop them. */
async function importOldLayout(db: Kysely<DB>, schema: string) {
  const has = async (t: string) => !!(await sql<{ r: string | null }>`select to_regclass(${`"${schema}".${t}`}) as r`.execute(db)).rows[0]?.r;
  await db.transaction().execute(async (tx) => {
    if (await has('settings')) {
      type Old = { models?: Record<string, unknown>[]; integrations?: Record<string, unknown>[]; presets?: Record<string, unknown>[];
        templates?: { id: string; name: string; body: string }[]; secrets?: Record<string, string> };
      const row = (await sql<{ data: Old }>`select data from settings where id = 1`.execute(tx)).rows[0];
      const o = row?.data ?? {};
      const j = (v: unknown) => JSON.stringify(v);
      for (const m of o.models ?? []) await tx.insertInto('model_configs').values({
        id: String(m.id), name: String(m.name), provider: String(m.provider), model: String(m.model),
        credentials: j(m.credentials ?? {}), params: j(m.params ?? {}), priority: Number(m.priority ?? 0),
        enabled: m.enabled !== false, vision: !!m.vision, context_window: Number(m.contextWindow ?? 128_000),
      }).onConflict((oc) => oc.doNothing()).execute();
      for (const x of o.integrations ?? []) await tx.insertInto('integrations').values({
        id: String(x.id), kind: String(x.kind), name: String(x.name), slug: String(x.slug), enabled: x.enabled !== false,
        config: j(x.config), secrets: String(x.secrets ?? ''), disabled_tools: j(x.disabledTools ?? []), approval: j(x.approval ?? {}),
      }).onConflict((oc) => oc.doNothing()).execute();
      for (const p of o.presets ?? []) await tx.insertInto('presets').values({
        id: String(p.id), name: String(p.name ?? 'Preset'), is_default: !!p.isDefault, instructions: String(p.instructions ?? ''),
        roles: j(p.roles ?? {}), integrations: j(p.integrations ?? []), tool_overrides: j(p.toolOverrides ?? {}), budgets: j(p.budgets ?? null),
      }).onConflict((oc) => oc.doNothing()).execute();
      for (const t of o.templates ?? []) await tx.insertInto('templates').values({ id: t.id, name: t.name, body: t.body }).onConflict((oc) => oc.doNothing()).execute();
      for (const [name, value] of Object.entries(o.secrets ?? {})) await tx.insertInto('secrets').values({ name, value }).onConflict((oc) => oc.doNothing()).execute();
      await sql`drop table settings`.execute(tx);
    }
    if (await has('runs')) {
      await sql`insert into sessions (id, title, profile, preset_id, model_config_id, integration_ids, instructions, goal, status, steps, updated_at, closed_at)
        select session_id, title, profile, preset_id, model_config_id, integration_ids, coalesce(instructions, ''), goal, status, steps, updated_at,
          case when status in ('running', 'waiting_for_user') then null else updated_at end
        from runs on conflict do nothing`.execute(tx);
      await sql`drop table runs`.execute(tx);
    }
  });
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
