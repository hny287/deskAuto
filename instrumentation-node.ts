// Node-only boot hooks: remove crash leftovers, clean up on shutdown. (The idle reaper starts in lib/sessions.)
import { cleanupOrphans, removeAllSync, shutdownAll } from './lib/sessions';

const removed = await cleanupOrphans([]).catch((e: Error) => { console.error('[cua] orphan cleanup failed:', e.message); return 0; });
if (removed) console.log(`[cua] removed ${removed} leftover desktop container(s)`);
process.on('exit', removeAllSync); // runs however the process exits, including Next's own SIGTERM handler
for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, () => { void shutdownAll().finally(() => process.exit(0)); });
}
