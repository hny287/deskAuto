import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Workspace, createWorkspaceTools, supportsComputer } from '@mastra/core/workspace';
import { DockerDesktopSandbox } from '@/lib/sandbox/docker';

describe.skipIf(!process.env.DOCKER_TESTS)('DockerDesktopSandbox', () => {
  let sb: DockerDesktopSandbox;
  beforeAll(async () => {
    sb = new DockerDesktopSandbox({ sessionId: `t${Date.now()}` });
    await sb.start();
  }, 120_000);
  afterAll(async () => { await sb?.destroy(); }, 60_000);

  it('is reachable as soon as start() resolves: noVNC page and Chrome DevTools answer', async () => {
    const fresh = new DockerDesktopSandbox({ sessionId: `r${Date.now()}` });
    await fresh.start();
    try {
      const vnc = await fetch((await fresh.streamUrl()).split('?')[0]);
      expect(vnc.status).toBe(200);
      const cdp = await fetch(`http://127.0.0.1:${fresh.info().cdpPort}/json/version`);
      expect(cdp.status).toBe(200);
    } finally { await fresh.destroy(); }
  }, 120_000);

  it('exposes the computer capability: a 1280x720 view of the 1920x1080 screen', async () => {
    expect(supportsComputer(sb)).toBe(true);
    const shot = await sb.computer.screenshot();
    expect(Array.from(shot.data.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(await sb.computer.getScreenSize()).toEqual({ width: 1280, height: 720 });
    const png = Buffer.from(shot.data);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1280, 720]); // the image the model sees
  });

  it('puts the model’s coordinates on the right real pixels', async () => {
    await sb.computer.moveMouse(640, 360);
    const r = await sb.executeCommand!('sh', ['-c', 'DISPLAY=:1 xdotool getmouselocation']);
    expect(r.stdout).toMatch(/^x:960 y:540 /);
  });

  it('moves the mouse and reports the cursor position', async () => {
    await sb.computer.moveMouse(100, 200);
    expect(await sb.computer.getCursorPosition()).toEqual({ x: 100, y: 200 });
  });

  it('runs shell commands as the desktop user in /home/user', async () => {
    const r = await sb.executeCommand!('echo', ['hi']);
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toBe('hi\n');
    const who = await sb.executeCommand!('sh', ['-c', 'whoami; pwd']);
    expect(who.stdout).toBe('user\n/home/user\n');
  });

  it('runs background processes and reads their output', async () => {
    const h = await sb.processes!.spawn('sleep 1; echo done');
    expect(h.exitCode).toBeUndefined();
    const r = await h.wait();
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toBe('done\n');
  });

  it('kills a running background process', async () => {
    const h = await sb.processes!.spawn('sleep 30');
    expect(await h.kill()).toBe(true);
    const r = await h.wait();
    expect(r.exitCode).not.toBe(0);
  }, 20_000);

  it('gives a view-only noVNC URL on 127.0.0.1 unless taking over', async () => {
    expect(await sb.streamUrl()).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/vnc\.html\?autoconnect=1&resize=scale&password=\w+&view_only=1$/);
    expect(await sb.streamUrl(false)).not.toContain('view_only');
    expect(sb.info().cdpPort).toBeGreaterThan(0);
  });

  it('makes Mastra register the computer and shell tools (runtime proof)', async () => {
    const ws = new Workspace({ sandbox: sb });
    const names = Object.keys(await createWorkspaceTools(ws));
    expect(names).toContain('mastra_workspace_computer_click');
    expect(names).toContain('mastra_workspace_execute_command');
  });
});

describe.skipIf(!process.env.DOCKER_TESTS)('profiles', () => {
  it('persist /home/user across sandboxes on the same profile', async () => {
    const profile = `t${Date.now()}`;
    const a = new DockerDesktopSandbox({ sessionId: `a${Date.now()}`, profile });
    await a.start();
    await a.executeCommand!('sh', ['-c', 'echo kept > /home/user/x']);
    await a.destroy();
    const b = new DockerDesktopSandbox({ sessionId: `b${Date.now()}`, profile });
    await b.start();
    const r = await b.executeCommand!('cat', ['/home/user/x']);
    await b.destroy();
    await DockerDesktopSandbox.removeProfile(profile);
    expect(r.stdout).toBe('kept\n');
  }, 180_000);
});
