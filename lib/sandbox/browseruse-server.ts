/**
 * The local Browser Use server: one long-running container (built from docker/browseruse on first use) that gives
 * each browser session its own headless Chromium, and runs the browser-use agent
 * (https://github.com/browser-use/browser-use) against it on demand. The API and every Chromium's DevTools port are
 * published on 127.0.0.1 only (no authentication). Default Docker network, like the desktops: the agent's own
 * Python runs in this container, never with host networking.
 */
import { join } from 'node:path';
import { dockerClient } from './docker';

// Tests use their own container (BROWSERUSE_CONTAINER), so they never replace the one live tasks are using.
const containerName = () => process.env.BROWSERUSE_CONTAINER || 'desk-browseruse';
// Bump the suffix when docker/browseruse changes: a different tag rebuilds the image and replaces the container.
export const BROWSERUSE_IMAGE = 'deskauto-browseruse:1.0.12-2';
const API = 8000;
// One published DevTools port per browser slot: as many as browser sessions may run at once (MAX_BROWSER_SESSIONS).
const slots = () => Math.min(Math.max(Number(process.env.MAX_BROWSER_SESSIONS) || 30, 1), 500);

export type BrowserUseServer = { api: string; hostPort: (containerPort: number) => number };
let starting: Promise<BrowserUseServer> | undefined;

/** The server, building its image and starting its container if needed. */
export function browserUseServer(): Promise<BrowserUseServer> {
  starting ??= ensure().finally(() => { starting = undefined; });
  return starting;
}

async function ensure(): Promise<BrowserUseServer> {
  const docker = dockerClient();
  let info = await docker.getContainer(containerName()).inspect().catch(() => null);
  if (info && (info.Config.Image !== BROWSERUSE_IMAGE || info.Config.Labels?.['desk.browseruse.slots'] !== String(slots()))) {
    await docker.getContainer(containerName()).remove({ force: true }).catch(() => {});
    info = null;
  }
  if (!info) {
    await build();
    const ports = [API, ...Array.from({ length: slots() }, (_, i) => 9300 + i)].map((p) => `${p}/tcp`);
    // Another caller (a second task, or another process) may create it first: then use theirs.
    await docker.createContainer({
      name: containerName(), Image: BROWSERUSE_IMAGE, Env: [`SLOTS=${slots()}`],
      ExposedPorts: Object.fromEntries(ports.map((p) => [p, {}])),
      Labels: { 'desk.browseruse': '1', 'desk.browseruse.slots': String(slots()) },
      HostConfig: {
        Init: true, ShmSize: 1024 * 1024 * 1024, RestartPolicy: { Name: 'unless-stopped' },
        PortBindings: Object.fromEntries(ports.map((p) => [p, [{ HostIp: '127.0.0.1', HostPort: '' }]])),
      },
    }).catch((e: { statusCode?: number }) => { if (e.statusCode !== 409) throw e; });
    info = await docker.getContainer(containerName()).inspect();
  }
  if (!info.State.Running) {
    await docker.getContainer(containerName()).start();
    info = await docker.getContainer(containerName()).inspect();
  }
  const net = info.NetworkSettings.Ports ?? {};
  const hostPort = (p: number) => {
    const n = Number(net[`${p}/tcp`]?.[0]?.HostPort);
    if (!n) throw new Error(`The Browser Use container has no published port for ${p}.`);
    return n;
  };
  const api = `http://127.0.0.1:${hostPort(API)}`;
  for (let i = 0; i < 60; i++) {
    if (await fetch(`${api}/health`, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => false)) return { api, hostPort };
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('The Browser Use server did not start within a minute (docker logs desk-browseruse).');
}

/** Builds the image from docker/browseruse (Chromium and browser-use; a few minutes the first time). */
async function build() {
  const docker = dockerClient();
  if (await docker.getImage(BROWSERUSE_IMAGE).inspect().then(() => true, () => false)) return;
  const stream = await docker.buildImage({ context: join(process.cwd(), 'docker', 'browseruse'), src: ['Dockerfile', 'server.py', 'run.py'] }, { t: BROWSERUSE_IMAGE });
  await new Promise<void>((resolve, reject) => docker.modem.followProgress(stream, (e: Error | null, out: { error?: string }[]) => {
    const failed = e?.message ?? out?.find((o) => o.error)?.error;
    if (failed) reject(new Error(`Building the Browser Use image failed: ${failed}`)); else resolve();
  }));
}
