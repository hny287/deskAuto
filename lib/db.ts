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

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS notebooks (session_id TEXT PRIMARY KEY, markdown TEXT NOT NULL, updated_at TEXT NOT NULL)',
];

export function db(): Promise<Client> {
  const url = dbUrl();
  let c = clients.get(url);
  if (!c) {
    c = (async () => {
      const client = createClient({ url });
      for (const s of SCHEMA) await client.execute(s);
      return client;
    })();
    clients.set(url, c);
  }
  return c;
}
