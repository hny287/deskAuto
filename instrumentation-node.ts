// Node-only boot hooks: remove crash leftovers, resume interrupted runs, clean up on shutdown. (The idle reaper starts in lib/sessions.)
import { resumeRuns } from './lib/resume';
import { cleanupOrphans, removeAllSync, shutdownAll } from './lib/sessions';
import { userForKey } from './lib/api-keys';

// The Chrome extension relay (server.mjs) checks its sockets' API keys with this.
(globalThis as { __extUserForKey?: typeof userForKey }).__extUserForKey = userForKey;

const removed = await cleanupOrphans([]).catch((e: Error) => { console.error('[cua] orphan cleanup failed:', e.message); return 0; });
if (removed) console.log(`[cua] removed ${removed} leftover desktop container(s)`);
// Runs that were going when the app stopped continue on fresh desktops with the same profile and memory.
void resumeRuns().then((ids) => { if (ids.length) console.log(`[cua] resumed ${ids.length} run(s)`); }, (e: Error) => console.error('[cua] resume failed:', e.message));
process.on('exit', removeAllSync); // runs however the process exits, including Next's own SIGTERM handler
for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, () => { void shutdownAll().finally(() => process.exit(0)); });
}
