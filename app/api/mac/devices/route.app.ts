import { route } from '@/lib/http';
import { requireUser } from '@/lib/auth';

export const runtime = 'nodejs';

type Relay = { devices(userId: string): { device: string; version: string; state: { locked: boolean } | null; seen: number }[] };

/** Your Macs that are linked and online now (server/mac-relay.mjs). */
export const GET = route(async () => {
  const relay = (globalThis as { __mac?: Relay }).__mac;
  return Response.json(relay ? relay.devices((await requireUser()).id) : []);
});
