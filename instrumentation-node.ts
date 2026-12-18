// Node-only boot hooks: remove crash leftovers, resume interrupted runs, clean up on shutdown. (The idle reaper starts in lib/sessions.)
import { resumeRuns } from './lib/resume';
import { cleanupOrphans, removeAllSync, shutdownAll } from './lib/sessions';
import { userForKey } from './lib/api-keys';

// The Chrome extension relay (server.mjs) checks its sockets' API keys with this.
(globalThis as { __extUserForKey?: typeof userForKey }).__extUserForKey = userForKey;
// DeskAuto for Mac's "Import configuration" (server/mac-relay.mjs): models, and keys only where allowed on the Mac.
(globalThis as { __macImport?: (userId: string) => Promise<unknown> }).__macImport = async (userId: string) => {
  const [{ listConfigs }, { exportForMac }, { unseal }, { listUsers, isAdmin }] = await Promise.all([import('./lib/providers/configs'), import('./lib/mac-import'), import('./lib/store'), import('./lib/auth')]);
  const user = (await listUsers()).find((u) => u.id === userId);
  const models = (await listConfigs()).map((c) => ({ ...c, allowMac: c.params.allowMac === true }));
  return exportForMac({ models }, (s) => unseal(s) ?? '', { keys: Boolean(user && !user.disabled && isAdmin(user)) });
};

const removed = await cleanupOrphans([]).catch((e: Error) => { console.error('[cua] orphan cleanup failed:', e.message); return 0; });
if (removed) console.log(`[cua] removed ${removed} leftover desktop container(s)`);
// Runs that were going when the app stopped continue on fresh desktops with the same profile and memory.
void resumeRuns().then((ids) => { if (ids.length) console.log(`[cua] resumed ${ids.length} run(s)`); }, (e: Error) => console.error('[cua] resume failed:', e.message));
process.on('exit', removeAllSync); // runs however the process exits, including Next's own SIGTERM handler
for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.once(sig, () => { void shutdownAll().finally(() => process.exit(0)); });
}
