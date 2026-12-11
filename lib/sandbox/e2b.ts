/**
 * A desktop on E2B (https://e2b.dev/docs/sandbox/desktop) instead of a local Docker container: E2B's desktop
 * template (Ubuntu 22.04, XFCE) driven through @e2b/desktop. It offers what the agent's screen and shell tools
 * need (Mastra's SandboxComputer + executeCommand) and a noVNC live view.
 *
 * ponytail: runs at 1280×720, the size the model works in, so no screenshot scaling is needed (the Docker desktop
 * scales 1920×1080 with ImageMagick inside its own image). No browser_* tools here: E2B's default template has no
 * Chrome with a debugging port; the agent browses through the screen.
 */
import { Sandbox } from '@e2b/desktop';
import { MastraSandbox, type ProviderStatus, type SandboxComputer } from '@mastra/core/workspace';

const HOME = '/home/user';
export const E2B_SCREEN = { width: 1280, height: 720 };
const LIFETIME_MS = 60 * 60_000; // E2B ends a sandbox after its timeout; it is extended while the session is open
const EXTEND_EVERY_MS = 20 * 60_000;

/** Mastra's key names (e.g. "ctrl+shift+t", "Return") → E2B's press() argument. */
export function e2bKeys(key: string): string | string[] {
  const parts = key.split('+').map((k) => k.trim().toLowerCase()).filter(Boolean)
    .map((k) => ({ return: 'enter', control: 'ctrl', esc: 'escape', super: 'super', cmd: 'super', meta: 'super', pagedown: 'page_down', pageup: 'page_up' } as Record<string, string>)[k] ?? k);
  return parts.length === 1 ? parts[0] : parts;
}

export class E2BDesktopSandbox extends MastraSandbox {
  readonly id: string;
  readonly name = 'E2BDesktopSandbox';
  readonly provider = 'e2b';
  status: ProviderStatus = 'pending';
  readonly computer: SandboxComputer;
  private sbx?: Sandbox;
  private extend?: NodeJS.Timeout;

  constructor(private o: { sessionId: string; apiKey: string }) {
    super({ name: 'E2BDesktopSandbox', workingDirectory: HOME });
    this.id = `e2b-${o.sessionId}`;
    const d = () => { if (!this.sbx) throw new Error('sandbox not started'); return this.sbx; };
    this.computer = {
      screenshot: async () => ({ data: await d().screenshot(), mediaType: 'image/png' as const }),
      leftClick: (x, y) => d().leftClick(x, y),
      rightClick: (x, y) => d().rightClick(x, y),
      doubleClick: (x, y) => d().doubleClick(x, y),
      moveMouse: (x, y) => d().moveMouse(x, y),
      drag: (from, to) => d().drag([from.x, from.y], [to.x, to.y]),
      scroll: async (dir, amount) => {
        if (dir !== 'up' && dir !== 'down') throw new Error('This desktop scrolls up or down only.');
        await d().scroll(dir, amount ?? 3);
      },
      type: (text) => d().write(text),
      press: (key) => d().press(e2bKeys(Array.isArray(key) ? key.join('+') : key)),
      getScreenSize: async () => d().getScreenSize(),
      getCursorPosition: async () => d().getCursorPosition(),
      streamUrl: () => this.streamUrl(),
    } as SandboxComputer;
  }

  async start(): Promise<void> {
    this.sbx = await Sandbox.create({ apiKey: this.o.apiKey, resolution: [E2B_SCREEN.width, E2B_SCREEN.height], dpi: 96, timeoutMs: LIFETIME_MS });
    await this.sbx.stream.start();
    this.extend = setInterval(() => { void this.sbx?.setTimeout(LIFETIME_MS).catch(() => {}); }, EXTEND_EVERY_MS);
    this.extend.unref();
    this.status = 'running';
  }

  async stop(): Promise<void> { await this.destroy(); }

  async destroy(): Promise<void> {
    clearInterval(this.extend);
    const s = this.sbx;
    this.sbx = undefined;
    this.status = 'stopped';
    await s?.kill().catch(() => {});
  }

  /** E2B's own noVNC stream (https, on E2B's domain): view-only unless the user takes over. */
  async streamUrl(viewOnly = true): Promise<string> {
    if (!this.sbx) throw new Error('sandbox not started');
    return this.sbx.stream.getUrl({ viewOnly, resize: 'scale' });
  }

  /** Like the Docker desktop's info(): throws until started (the session list relies on that). */
  info(): { sandboxId: string } {
    if (!this.sbx) throw new Error('sandbox not started');
    return { sandboxId: this.sbx.sandboxId };
  }

  async executeCommand(command: string, args: string[] = [], options: { timeout?: number; cwd?: string } = {}) {
    if (!this.sbx) throw new Error('sandbox not started');
    const q = (a: string) => `'${a.replace(/'/g, `'\\''`)}'`;
    const line = args.length ? `${command} ${args.map(q).join(' ')}` : command;
    const started = Date.now();
    const r = await this.sbx.commands.run(line, { cwd: options.cwd ?? HOME, timeoutMs: options.timeout ?? 600_000 })
      .catch((e: { exitCode?: number; stdout?: string; stderr?: string; message?: string }) => ({ exitCode: e.exitCode ?? 1, stdout: e.stdout ?? '', stderr: e.stderr ?? e.message ?? '' }));
    return { success: r.exitCode === 0, exitCode: r.exitCode, stdout: r.stdout, stderr: r.stderr, executionTimeMs: Date.now() - started };
  }

  /** For big tool outputs offloaded to files (the Docker desktop writes through stdin instead). */
  async writeFile(path: string, text: string): Promise<void> {
    if (!this.sbx) throw new Error('sandbox not started');
    await this.sbx.files.write(path, text);
  }
}
