/**
 * The self-hosted Playwright server: one long-running container from Microsoft's Playwright image running
 * `playwright run-server` (https://playwright.dev/docs/docker#remote-connection). Desk starts it the first time a
 * browser task needs it and keeps it for every later task; each task connects and gets its own fresh browser in
 * it, closed with the connection. The port is published on 127.0.0.1 only (the server has no authentication).
 */
import { createConnection } from 'node:net';
import { createRequire } from 'node:module';
import { dockerClient } from './docker';

const NAME = 'desk-playwright';
const PORT = 3000;
// The server's Playwright must match the client's exactly.
const VERSION = (createRequire(import.meta.url)('playwright-core/package.json') as { version: string }).version;
export const PLAYWRIGHT_IMAGE = `mcr.microsoft.com/playwright:v${VERSION}-noble`;

const reachable = (port: number) => new Promise<boolean>((resolve) => {
  const s = createConnection({ host: '127.0.0.1', port }, () => { s.end(); resolve(true); });
  s.on('error', () => resolve(false));
  s.setTimeout(1000, () => { s.destroy(); resolve(false); });
});

let starting: Promise<string> | undefined;

/** The server's endpoint (ws://127.0.0.1:<port>/), starting or creating its container if needed. */
export function playwrightEndpoint(): Promise<string> {
  starting ??= ensure().finally(() => { starting = undefined; });
  return starting;
}

async function ensure(): Promise<string> {
  const docker = dockerClient();
  let info = await docker.getContainer(NAME).inspect().catch(() => null);
  if (info && info.Config.Image !== PLAYWRIGHT_IMAGE) { // Playwright was upgraded: the old server can't serve the new client
    await docker.getContainer(NAME).remove({ force: true }).catch(() => {});
    info = null;
  }
  if (!info) {
    await pull(PLAYWRIGHT_IMAGE);
    // Another caller (a second task, or another process) may create it first: then use theirs.
    await docker.createContainer({
      name: NAME, Image: PLAYWRIGHT_IMAGE, User: 'pwuser', WorkingDir: '/home/pwuser',
      Cmd: ['/bin/sh', '-c', `npx -y playwright@${VERSION} run-server --port ${PORT} --host 0.0.0.0`],
      ExposedPorts: { [`${PORT}/tcp`]: {} },
      Labels: { 'desk.playwright': '1' },
      HostConfig: {
        Init: true, ShmSize: 1024 * 1024 * 1024, RestartPolicy: { Name: 'unless-stopped' },
        PortBindings: { [`${PORT}/tcp`]: [{ HostIp: '127.0.0.1', HostPort: '' }] },
      },
    }).catch((e: { statusCode?: number }) => { if (e.statusCode !== 409) throw e; });
    info = await docker.getContainer(NAME).inspect();
  }
  if (!info.State.Running) {
    await docker.getContainer(NAME).start();
    info = await docker.getContainer(NAME).inspect();
  }
  const port = Number(info.NetworkSettings.Ports?.[`${PORT}/tcp`]?.[0]?.HostPort);
  if (!port) throw new Error('The Playwright server container has no published port.');
  // Ready when the server says so: Docker's port proxy accepts connections before anything listens behind it.
  // The first start fetches the Playwright package inside the container, so allow it time.
  const since = Math.floor(new Date(info.State.StartedAt).getTime() / 1000) - 1;
  for (let i = 0; i < 180; i++) {
    const logs = String(await docker.getContainer(NAME).logs({ stdout: true, stderr: true, since, tail: 50 }).catch(() => ''));
    if (logs.includes('Listening on') && await reachable(port)) return `ws://127.0.0.1:${port}/`;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('The Playwright server did not start within 3 minutes (docker logs desk-playwright).');
}

async function pull(image: string) {
  const docker = dockerClient();
  if (await docker.getImage(image).inspect().then(() => true, () => false)) return;
  const stream = await docker.pull(image);
  await new Promise<void>((resolve, reject) => docker.modem.followProgress(stream, (e: Error | null) => (e ? reject(e) : resolve())));
}

/** For the Integrations page: whether the server is up and how many browsers it is running. */
export async function playwrightStatus(): Promise<{ running: boolean; image: string }> {
  const info = await dockerClient().getContainer(NAME).inspect().catch(() => null);
  return { running: !!info?.State.Running, image: PLAYWRIGHT_IMAGE };
}
