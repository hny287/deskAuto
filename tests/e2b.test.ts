import { describe, expect, it, vi } from 'vitest';

const sbx = {
  sandboxId: 'sb-1', screenshot: vi.fn(async () => new Uint8Array([137, 80])), leftClick: vi.fn(), doubleClick: vi.fn(), rightClick: vi.fn(),
  moveMouse: vi.fn(), drag: vi.fn(), scroll: vi.fn(), write: vi.fn(), press: vi.fn(), getScreenSize: vi.fn(async () => ({ width: 1280, height: 720 })),
  getCursorPosition: vi.fn(async () => ({ x: 1, y: 2 })), setTimeout: vi.fn(async () => {}), kill: vi.fn(async () => {}),
  stream: { start: vi.fn(async () => {}), getUrl: vi.fn(({ viewOnly }: { viewOnly: boolean }) => `https://6080-sb-1.e2b.app/vnc.html?view_only=${viewOnly}`) },
  commands: { run: vi.fn(async (cmd: string) => ({ exitCode: 0, stdout: `ran: ${cmd}`, stderr: '' })) },
  files: { write: vi.fn(async () => {}) },
};
const create = vi.fn(async () => sbx);
vi.mock('@e2b/desktop', () => ({ Sandbox: { create: (...a: unknown[]) => create(...(a as [])) } }));
const { E2BDesktopSandbox, e2bKeys } = await import('@/lib/sandbox/e2b');

describe('E2B desktop', () => {
  it('maps key names to E2B', () => {
    expect(e2bKeys('Return')).toBe('enter');
    expect(e2bKeys('ctrl+shift+t')).toEqual(['ctrl', 'shift', 't']);
    expect(e2bKeys('Control+L')).toEqual(['ctrl', 'l']);
  });

  it('starts at 1280x720 with the key, streams view-only, and drives the screen and shell', async () => {
    const d = new E2BDesktopSandbox({ sessionId: 's1', apiKey: 'e2b-secret' });
    expect(() => d.info()).toThrow('sandbox not started');
    await d.start();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'e2b-secret', resolution: [1280, 720] }));
    expect(await d.streamUrl()).toContain('view_only=true');
    await d.computer.leftClick(10, 20);
    await d.computer.press('ctrl+c');
    await d.computer.type('hello');
    expect(sbx.leftClick).toHaveBeenCalledWith(10, 20);
    expect(sbx.press).toHaveBeenCalledWith(['ctrl', 'c']);
    expect(sbx.write).toHaveBeenCalledWith('hello');
    await expect(d.computer.scroll('left' as never, 2)).rejects.toThrow('up or down');
    const r = await d.executeCommand!('ls', ['-la', "it's here"]);
    expect(sbx.commands.run).toHaveBeenCalledWith(`ls '-la' 'it'\\''s here'`, expect.anything());
    expect(r).toMatchObject({ success: true, exitCode: 0 });
    await d.destroy();
    expect(sbx.kill).toHaveBeenCalled();
  });
});
