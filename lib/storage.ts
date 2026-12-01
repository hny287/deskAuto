import { PgVector, PostgresStore } from '@mastra/pg';
import { Memory } from '@mastra/memory';
import { dbSchema, dbUrl } from './db';

// Mastra's memory (threads, messages, observations, working memory) and vectors live in the same Postgres database.
const g = globalThis as typeof globalThis & { __cuaStore?: { store?: PostgresStore; vector?: PgVector; memory?: Memory } };
const st = (g.__cuaStore ??= {});

export const storage = () => (st.store ??= new PostgresStore({ id: 'cua', connectionString: dbUrl(), schemaName: dbSchema() }));
export const vector = () => (st.vector ??= new PgVector({ id: 'cua-vectors', connectionString: dbUrl(), schemaName: dbSchema() } as never));

/** Basic thread history; buildMemory (lib/memory.ts) adds Observational Memory and recall. */
export const memory = () => (st.memory ??= new Memory({ storage: storage(), options: { lastMessages: 40 } }));
