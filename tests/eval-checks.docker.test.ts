import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DockerDesktopSandbox } from '@/lib/sandbox/docker';
import { browserTools, closeBrowser, desktopCdp } from '@/lib/tools/browser';
import type { EvalTask } from '@/scripts/eval-lib';

const tasks = Object.fromEntries((JSON.parse(readFileSync('eval/tasks.json', 'utf8')) as EvalTask[]).map((t) => [t.id, t]));
// the harness's own commands are trusted, as in scripts/eval.mts
const sh = async (sb: DockerDesktopSandbox, cmd: string) => (await sb.trusted.spawnTrusted(cmd)).wait();

describe.skipIf(!process.env.DOCKER_TESTS)('eval checks pass only when the task is really done', () => {
  const sid = `evalchk${Date.now()}`;
  let sb: DockerDesktopSandbox;
  beforeAll(async () => { sb = new DockerDesktopSandbox({ sessionId: sid }); await sb.start(); }, 120_000);
  afterAll(async () => { await closeBrowser(sid); await sb?.destroy(); }, 60_000);

  it('terminal-file', async () => {
    expect((await sh(sb, tasks['terminal-file'].check)).exitCode).not.toBe(0);
    await sh(sb, "mkdir -p /home/user/eval && echo 'hello from the agent' > /home/user/eval/hello.txt");
    expect((await sh(sb, tasks['terminal-file'].check)).exitCode).toBe(0);
  });

  it('browser-title', async () => {
    await sh(sb, tasks['browser-title'].setup!);
    expect((await sh(sb, tasks['browser-title'].check)).exitCode).not.toBe(0);
    await sh(sb, "sed -n 's:.*<title>\\(.*\\)</title>.*:\\1:p' /home/user/eval/page.html > /home/user/eval/title.txt");
    expect((await sh(sb, tasks['browser-title'].check)).exitCode).toBe(0);
  });

  it('web-form (done through the browser tools)', async () => {
    await sh(sb, tasks['web-form'].setup!);
    expect((await sh(sb, tasks['web-form'].check)).exitCode).not.toBe(0);
    type T = { execute: (i: unknown, c?: unknown) => Promise<Record<string, unknown>> };
    const tools = browserTools({ id: sid, cdp: desktopCdp(sb) }) as unknown as Record<string, T>;
    await tools.browser_open.execute({ url: 'file:///home/user/eval/form.html' });
    const read = await tools.browser_read.execute({});
    expect(read.elements).toContain('textbox "Full name"');
    await tools.browser_fill.execute({ ref: 'e1', text: 'Ada Lovelace' });
    await tools.browser_click.execute({ ref: 'e2' });
    expect((await sh(sb, tasks['web-form'].check)).exitCode).toBe(0);
  }, 60_000);

  it('desktop-terminal', async () => {
    expect((await sh(sb, tasks['desktop-terminal'].check)).exitCode).not.toBe(0);
    await sh(sb, 'date > /home/user/eval/desktop.txt');
    expect((await sh(sb, tasks['desktop-terminal'].check)).exitCode).toBe(0);
  });

  it('soak', async () => {
    expect((await sh(sb, tasks.soak.check)).exitCode).not.toBe(0);
    await sh(sb, 'seq 1 120 > /home/user/eval/soak.txt');
    expect((await sh(sb, tasks.soak.check)).exitCode).toBe(0);
  });
});
