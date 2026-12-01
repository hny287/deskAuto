import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient, type Client } from '@libsql/client';

/** The app's own tables live in the same LibSQL file as Mastra's memory. */
export function dbUrl(): string {
  const dir = resolve(process.env.DATA_DIR ?? './data');
  mkdirSync(dir, { recursive: true });
  return `file:${dir}/app.db`;
}

const g = globalThis as typeof globalThis & { __cuaDb?: Map<string, Promise<Client>> };
const clients = (g.__cuaDb ??= new Map());

// WAL lets Mastra's store and ours read and write the same file concurrently; busy_timeout waits instead of failing.
const SCHEMA = [
  'PRAGMA journal_mode = WAL',
  'PRAGMA busy_timeout = 5000',
  'CREATE TABLE IF NOT EXISTS notebooks (session_id TEXT PRIMARY KEY, markdown TEXT NOT NULL, updated_at TEXT NOT NULL)',
  `CREATE TABLE IF NOT EXISTS runs (session_id TEXT PRIMARY KEY, title TEXT NOT NULL, profile TEXT, preset_id TEXT,
     model_config_id TEXT, goal TEXT NOT NULL, status TEXT NOT NULL, steps INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
     integration_ids TEXT, instructions TEXT)`,
  'CREATE TABLE IF NOT EXISTS events (session_id TEXT NOT NULL, seq INTEGER NOT NULL, json TEXT NOT NULL, PRIMARY KEY (session_id, seq))',
];

export function db(): Promise<Client> {
  const url = dbUrl();
  let c = clients.get(url);
  if (!c) {
    c = (async () => {
      const client = createClient({ url });
      for (const s of SCHEMA) await client.execute(s);
      // Columns added after the first release: add them to existing databases.
      for (const col of ['integration_ids TEXT', 'instructions TEXT']) await client.execute(`ALTER TABLE runs ADD COLUMN ${col}`).catch(() => {});
      return client;
    })();
    clients.set(url, c);
  }
  return c;
}
