import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/sandbox/docker', () => ({
  DockerDesktopSandbox: class { containerId = 'c'; constructor(public o: unknown) {} async start() {} async destroy() {} async streamUrl() { return 'http://127.0.0.1:1/vnc.html'; } info() { return { containerId: 'c', novncPort: 1, cdpPort: 2 }; } },
  dockerClient: () => ({}),
}));
vi.mock('@/lib/auth', async (orig) => ({ ...(await orig<typeof import('@/lib/auth')>()), requireUser: async () => ({ id: 'ev1', role: 'member' }) }));

const { createSession, killSession } = await import('@/lib/sessions');
const { GET } = await import('@/app/api/sessions/[id]/events/route.app');
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

/** Read a stream until it ends; fails if it is still open after `ms`. */
async function readToEnd(res: Response, ms: number): Promise<string> {
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let out = '';
  const deadline = Date.now() + ms;
  for (;;) {
    const left = deadline - Date.now();
    if (left <= 0) { void reader.cancel(); throw new Error('the stream is still open'); }
    const r = await Promise.race([reader.read(), new Promise<null>((ok) => setTimeout(() => ok(null), left))]);
    if (r === null) { void reader.cancel(); throw new Error('the stream is still open'); }
    if (r.done) return out;
    out += r.value;
  }
}

describe('the session event stream', () => {
  it('ends when its session closes, so a reopened session is picked up by reconnecting', async () => {
    const s = await createSession({ userId: 'ev1' });
    const res = await GET(new Request('http://x'), ctx(s.id));
    setTimeout(() => void killSession(s.id), 100);
    await expect(readToEnd(res, 5000)).resolves.toContain('"type":"status"');
  });

  it('a closed session sends its stored steps and ends (the client reconnects later)', async () => {
    const s = await createSession({ userId: 'ev1' });
    await killSession(s.id);
    const { flushEvents } = await import('@/lib/persist');
    await flushEvents(s.id).catch(() => {});
    const res = await GET(new Request('http://x'), ctx(s.id));
    const text = await readToEnd(res, 3000);
    expect(text).toMatch(/retry: \d+/);
  });
});
