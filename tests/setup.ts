import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Every test file gets its own data directory, so parallel workers never share app.db or config.json.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'cua-test-'));
process.env.APP_SECRET ??= 'x'.repeat(32);
