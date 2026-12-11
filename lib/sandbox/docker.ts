import { randomBytes, randomUUID } from 'node:crypto';
import type { ChildProcess } from 'node:child_process';
import Docker from 'dockerode';
import {
  MastraSandbox, ProcessHandle, SandboxProcessManager,
  type ProcessInfo, type ProviderStatus, type SandboxComputer, type SpawnProcessOptions,
} from '@mastra/core/workspace';
import { dockerExec, dockerSpawn } from './exec';
import { dragArgs, pressArgs, scrollArgs, typeArgs } from './xdo';

const HOME = '/home/user';
const PROC = `${HOME}/.agent/proc`;
const KEEP = 10 * 1024; // command output kept per stream
const tail = (s: string) => (s.length > KEEP ? s.slice(-KEEP) : s);
const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

export type DockerSandboxOptions = { sessionId: string; profile?: string; width?: number; height?: number };

/** The real screen. */
export const SCREEN = { width: 1920, height: 1080 };
/**
 * What the model sees: screenshots scaled to 1280 wide (models downsize anything larger, which would put their
 * clicks in the wrong place), and every coordinate it gives scaled back up to the real screen.
 */
export function modelView(screen = SCREEN) {
  const scale = Math.max(1, screen.width / 1280);
  return {
    width: Math.round(screen.width / scale), height: Math.round(screen.height / scale), scale,
    up: (v: number) => Math.round(v * scale),
    down: (v: number) => Math.round(v / scale),
  };
}
export type SandboxPorts = { containerId: string; novncPort: number; cdpPort: number };

let docker: Docker | undefined;
export const dockerClient = () => (docker ??= new Docker());
const client = dockerClient;

class DockerProcessHandle extends ProcessHandle {
  readonly pid: string;
  exitCode: number | undefined = undefined;
  private done: ReturnType<ProcessHandle['wait']>;

  constructor(private sb: DockerDesktopSandbox, private child: ChildProcess, pid: string, options: SpawnProcessOptions) {
    super(options);
    this.pid = pid;
    const started = Date.now();
    let timedOut = false;
    const timer = options.timeout ? setTimeout(() => { timedOut = true; void this.kill(); }, options.timeout) : undefined;
    child.stdin?.on('error', () => {}); // EPIPE when the process is gone: sendStdin's callback reports it; unhandled, it crashes the server
    child.stdout?.setEncoding('utf8').on('data', (d: string) => this.emitStdout(d));
    child.stderr?.setEncoding('utf8').on('data', (d: string) => this.emitStderr(d));
    this.done = new Promise((resolve) => {
      child.on('close', (code) => {
        clearTimeout(timer);
        this.exitCode = timedOut ? 124 : code ?? 137;
        resolve({
          success: this.exitCode === 0, exitCode: this.exitCode,
          stdout: tail(this.stdout), stderr: tail(this.stderr),
          executionTimeMs: Date.now() - started, timedOut,
        });
      });
    });
  }

  /** Shell that records its pid in the container so kill() can reach the real process. */
  static wrap(pid: string, command: string): string[] {
    return ['bash', '-c', `mkdir -p ${PROC}; echo $$ > ${PROC}/${pid}.pid; exec bash -lc ${q(command)}`];
  }

  async wait() { return this.done; }

  async kill(): Promise<boolean> {
    if (this.exitCode !== undefined) return false;
    // ponytail: kills the shell and its direct children; deeper trees survive until the container goes
    await dockerExec(this.sb.containerId, ['bash', '-c', `p=$(cat ${PROC}/${this.pid}.pid) && pkill -9 -P $p; kill -9 $p`]);
    this.child.kill('SIGKILL');
    return true;
  }

  async closeStdin() {
    this.child.stdin?.end();
  }

  async sendStdin(data: string) {
    if (!this.child.stdin) throw new Error(`process ${this.pid} has no stdin`);
    await new Promise<void>((res, rej) => this.child.stdin!.write(data, (e) => (e ? rej(e) : res())));
  }
}

/**
 * The agent may not install software or drive a browser of its own: it gets the browser tools for that.
 * ponytail: a pattern list, enough against a model that is told the rule; not a sandbox against a hostile one.
 */
const FORBIDDEN = new RegExp([
  String.raw`\b(pip[\d.]*|pipx|conda|mamba|micromamba|gem|cargo|apt|apt-get|aptitude|dpkg|snap|flatpak|brew)\s+(\S+\s+)*?(install|add)\b`,
  String.raw`\b(npm|pnpm|yarn|bun)\s+(i|install|add|ci)\b`, String.raw`\b(npx|pnpx|bunx|uvx|easy_install|ensurepip|get-pip)\b`,
  String.raw`\buv\s+(pip|add|tool|sync|venv)\b`, String.raw`\bpython[\d.]*\s+-m\s+(pip|venv|playwright)\b`, String.raw`\bvirtualenv\b`,
  String.raw`--break-system-packages`, String.raw`\|\s*(sudo\s+)?(ba|z|da)?sh\b`,
  String.raw`\b(playwright|selenium|puppeteer|chromedriver|geckodriver|webdriver|pyppeteer|undetected)`,
  String.raw`--headless`, String.raw`remote-debugging`, String.raw`:922[12]\b`,
].join('|'), 'i');
export const BLOCKED = 'Blocked: you may not install software (pip, npm, apt, ...) or run a browser of your own (Playwright, Selenium, headless Chrome, the debugging port). Use the browser_* tools for web pages, one page at a time.';
export const forbidden = (command: string) => FORBIDDEN.test(command);

class DockerProcessManager extends SandboxProcessManager<DockerDesktopSandbox> {
  /** Every agent command (foreground and background) comes through here. */
  async spawn(command: string, options: SpawnProcessOptions = {}): Promise<ProcessHandle> {
    if (forbidden(command)) throw new Error(BLOCKED);
    return this.spawnTrusted(command, options);
  }

  /** For our own commands (relaunching Chrome, saving outputs): not checked. */
  async spawnTrusted(command: string, options: SpawnProcessOptions = {}): Promise<ProcessHandle> {
    const sb = this.sandbox;
    const pid = randomUUID().slice(0, 8);
    const child = dockerSpawn(sb.containerId, DockerProcessHandle.wrap(pid, command), {
      cwd: options.cwd ?? sb.workingDirectory ?? HOME,
      env: { ...this.env, ...options.env },
    });
    const handle = new DockerProcessHandle(sb, child, pid, options);
    handle.command = command;
    this._tracked.set(pid, handle);
    return handle;
  }

  async list(): Promise<ProcessInfo[]> {
    return [...this._tracked.values()].map((h) => ({ pid: h.pid, command: h.command, running: h.exitCode === undefined, exitCode: h.exitCode }));
  }
}

/** One Ubuntu desktop container per session, driven by Mastra through xdotool, scrot and docker exec. */
export class DockerDesktopSandbox extends MastraSandbox {
  readonly id: string;
  readonly name = 'DockerDesktopSandbox';
  readonly provider = 'docker';
  status: ProviderStatus = 'pending';
  readonly computer: SandboxComputer;
  readonly trusted: DockerProcessManager;
  containerId = '';
  private ports?: SandboxPorts;
  private vncPassword = randomBytes(6).toString('hex');

  constructor(private o: DockerSandboxOptions) {
    super({ name: 'DockerDesktopSandbox', workingDirectory: HOME, processes: new DockerProcessManager() });
    this.trusted = this.processes as DockerProcessManager;
    this.id = `docker-${o.sessionId}`;
    const x = (...args: string[]) => this.xdo(args);
    const v = modelView({ width: o.width ?? SCREEN.width, height: o.height ?? SCREEN.height });
    const at = (cx: number, cy: number) => [String(v.up(cx)), String(v.up(cy))];
    this.computer = {
      screenshot: async () => {
        const resize = v.scale > 1 ? ` && convert /tmp/s.png -resize ${v.width}x${v.height}! png:-` : ' && cat /tmp/s.png';
        const r = await this.run(['bash', '-c', `scrot -o -p /tmp/s.png${resize}`]);
        // an empty image is rejected by the provider and stays in history; throwing makes Mastra send text instead
        if (r.exitCode !== 0 || !r.stdout.length) throw new Error(`screenshot failed: ${r.stderr.trim()}`);
        return { data: new Uint8Array(r.stdout), mediaType: 'image/png' as const };
      },
      leftClick: (cx, cy) => x('mousemove', ...at(cx, cy), 'click', '1'),
      rightClick: (cx, cy) => x('mousemove', ...at(cx, cy), 'click', '3'),
      doubleClick: (cx, cy) => x('mousemove', ...at(cx, cy), 'click', '--repeat', '2', '1'),
      moveMouse: (cx, cy) => x('mousemove', ...at(cx, cy)),
      drag: (from, to) => x(...dragArgs({ x: v.up(from.x), y: v.up(from.y) }, { x: v.up(to.x), y: v.up(to.y) })),
      scroll: (dir, amount) => x(...scrollArgs(dir, amount)),
      type: (text) => this.typeViaStdin(text),
      press: (key) => x(...pressArgs(key)),
      // The model works in the scaled view: its size, and the cursor in its coordinates.
      getScreenSize: async () => ({ width: v.width, height: v.height }),
      getCursorPosition: async () => {
        const m = /x:(\d+) y:(\d+)/.exec(await this.xdoOut(['getmouselocation']));
        return { x: v.down(Number(m?.[1] ?? 0)), y: v.down(Number(m?.[2] ?? 0)) };
      },
      streamUrl: () => this.streamUrl(),
    };
  }

  async start(): Promise<void> {
    const { sessionId, profile, width = SCREEN.width, height = SCREEN.height } = this.o;
    const c = await client().createContainer({
      Image: process.env.DESKTOP_IMAGE ?? 'cua-desktop:latest',
      name: `cua-${sessionId}`,
      Env: [`VNC_PASSWORD=${this.vncPassword}`, `WIDTH=${width}`, `HEIGHT=${height}`],
      Labels: { 'cua.session': sessionId },
      ExposedPorts: { '6080/tcp': {}, '9222/tcp': {} },
      HostConfig: {
        SecurityOpt: ['no-new-privileges'],
        CapDrop: ['ALL'],
        // A full Ubuntu desktop with Chrome uses about 1 GB; apps like LibreOffice need headroom.
        Memory: (Number(process.env.DESKTOP_MEMORY_MB) || 3072) * 1024 * 1024,
        NanoCpus: (Number(process.env.DESKTOP_CPUS) || 2) * 1e9,
        PidsLimit: 512,
        ShmSize: 1024 * 1024 * 1024,
        PortBindings: { '6080/tcp': [{ HostIp: '127.0.0.1', HostPort: '' }], '9222/tcp': [{ HostIp: '127.0.0.1', HostPort: '' }] },
        Mounts: profile ? [{ Type: 'volume', Source: `cua-profile-${profile}`, Target: HOME }] : [],
      },
    });
    this.containerId = c.id;
    await c.start();
    const net = (await c.inspect()).NetworkSettings.Ports;
    const port = (p: string) => Number(net[p]?.[0]?.HostPort ?? 0);
    this.ports = { containerId: c.id, novncPort: port('6080/tcp'), cdpPort: port('9222/tcp') };
    await this.waitForDisplay();
  }

  async stop(): Promise<void> {
    if (this.containerId) await client().getContainer(this.containerId).stop({ t: 2 }).catch(() => {});
  }

  async destroy(): Promise<void> {
    if (this.containerId) await client().getContainer(this.containerId).remove({ force: true }).catch(() => {});
  }

  /** noVNC viewer URL on 127.0.0.1; view-only unless the user is taking over. */
  async streamUrl(viewOnly = true): Promise<string> {
    const url = `http://127.0.0.1:${this.info().novncPort}/vnc.html?autoconnect=1&resize=scale&password=${this.vncPassword}`;
    return viewOnly ? `${url}&view_only=1` : url;
  }

  info(): SandboxPorts {
    if (!this.ports) throw new Error('sandbox not started');
    return this.ports;
  }

  static async removeProfile(profile: string): Promise<void> {
    await client().getVolume(`cua-profile-${profile}`).remove();
  }

  private run(argv: string[]) {
    return dockerExec(this.containerId, argv, { env: { DISPLAY: ':1' } });
  }

  /** Text goes through stdin so secrets never show in a process list or Docker's exec events. */
  private typeViaStdin(text: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = dockerSpawn(this.containerId, ['xdotool', ...typeArgs()], { env: { DISPLAY: ':1' } });
      let err = '';
      child.stderr?.on('data', (d) => { err += d; });
      child.on('error', reject);
      child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`xdotool type failed: ${err.trim()}`))));
      child.stdin?.end(text);
    });
  }

  private async xdo(args: string[]): Promise<void> {
    const r = await this.run(['xdotool', ...args]);
    if (r.exitCode !== 0) throw new Error(`xdotool ${args[0]} failed: ${r.stderr.trim()}`);
  }

  private async xdoOut(args: string[]): Promise<string> {
    const r = await this.run(['xdotool', ...args]);
    if (r.exitCode !== 0) throw new Error(`xdotool ${args[0]} failed: ${r.stderr.trim()}`);
    return r.stdout.toString('utf8').trim();
  }

  /** Ready = display answers xdotool, and noVNC and Chrome DevTools answer on their published ports. */
  private async waitForDisplay(): Promise<void> {
    const ok = (url: string) => fetch(url, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok, () => false);
    const { novncPort, cdpPort } = this.info();
    for (let i = 0; i < 300; i++) {
      if ((await this.run(['xdotool', 'getdisplaygeometry'])).exitCode === 0
        && await ok(`http://127.0.0.1:${novncPort}/vnc.html`)
        && await ok(`http://127.0.0.1:${cdpPort}/json/version`)) return;
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error('desktop did not become ready within 60 s (display, noVNC or Chrome)');
  }
}
