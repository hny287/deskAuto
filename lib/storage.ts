import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { LibSQLStore, LibSQLVector } from '@mastra/libsql';
import { Memory } from '@mastra/memory';

const url = () => {
  const dir = resolve(process.env.DATA_DIR ?? './data');
  mkdirSync(dir, { recursive: true });
  return `file:${dir}/app.db`;
};

const g = globalThis as typeof globalThis & { __cuaStore?: { store?: LibSQLStore; vector?: LibSQLVector; memory?: Memory } };
const st = (g.__cuaStore ??= {});

export const storage = () => (st.store ??= new LibSQLStore({ id: 'cua', url: url() }));
export const vector = () => (st.vector ??= new LibSQLVector({ id: 'cua-vectors', url: url() }));

/** Basic thread history; the memory task swaps in Observational Memory and recall. */
export const memory = () => (st.memory ??= new Memory({ storage: storage(), options: { lastMessages: 40 } }));
