import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DockerDesktopSandbox } from '@/lib/sandbox/docker';
import { browserTools, closeBrowser, desktopCdp } from '@/lib/tools/browser';

type T = { execute: (input: unknown, ctx?: unknown) => Promise<Record<string, unknown>> };

describe.skipIf(!process.env.DOCKER_TESTS)('browser tools on the desktop Chrome', () => {
  const sid = `b${Date.now()}`;
  let sb: DockerDesktopSandbox;
  let tools: Record<string, T>;
  const sensitive: string[] = [];
  beforeAll(async () => {
    sb = new DockerDesktopSandbox({ sessionId: sid });
    await sb.start();
    tools = browserTools({ id: sid, cdp: desktopCdp(sb), onSensitive: async (v) => { sensitive.push(v); } }) as unknown as Record<string, T>;
  }, 120_000);
  afterAll(async () => { await closeBrowser(sid); await sb?.destroy(); }, 60_000);

  it('opens a page, reads refs, fills and clicks by ref', async () => {
    const page = 'data:text/html,<title>Form</title><input aria-label="Email"><button onclick="document.title=\'Clicked\'">Go</button>';
    expect(await tools.browser_open.execute({ url: page })).toMatchObject({ title: 'Form' });
    const read = await tools.browser_read.execute({});
    expect(read.elements).toBe('e1 textbox "Email"\ne2 button "Go"');
    await tools.browser_fill.execute({ ref: 'e1', text: 'ana@example.com' });
    expect((await tools.browser_read.execute({})).elements).toContain('value="ana@example.com"');
    await tools.browser_click.execute({ ref: 'e2' });
    expect((await tools.browser_read.execute({})).title).toBe('Clicked');
  }, 60_000);

  it('refuses to type into a password field and reports the value as sensitive', async () => {
    await tools.browser_open.execute({ url: 'data:text/html,<title>Login</title><input type="password" aria-label="Password">' });
    await tools.browser_read.execute({});
    const r = await tools.browser_fill.execute({ ref: 'e1', text: 'Hunter2-pass!' });
    expect(r).toMatchObject({ ok: false });
    expect(String((r as { error: string }).error)).toContain('type_secret');
    expect(sensitive).toEqual(['Hunter2-pass!']);
    expect((await tools.browser_read.execute({})).elements).not.toContain('Hunter2'); // nothing was typed
  }, 60_000);

  it('a secret sent together with the Submit click arrives whole (actions run in order, the fill is one step)', async () => {
    const { fillSecret } = await import('@/lib/tools/browser');
    const page = `data:text/html,<title>Login</title><input type="password" aria-label="Password"><button onclick="document.title='got:'+document.querySelector('input').value">Sign in</button>`;
    await tools.browser_open.execute({ url: page });
    await tools.browser_read.execute({});
    const secret = 'Aa1@' + 'x'.repeat(60) + '#Zz9!';
    const owner = { id: sid, cdp: desktopCdp(sb) };
    // what the model did: type_secret and the click in the same step
    await Promise.all([fillSecret(owner, secret, 'e1'), tools.browser_click.execute({ ref: 'e2' })]);
    expect((await tools.browser_read.execute({})).title).toBe(`got:${secret}`);
  }, 60_000);

  it('applies the session window size to its pages', async () => {
    const sized = browserTools({ id: `${sid}-vp`, cdp: desktopCdp(sb), viewport: { width: 1280, height: 800 } }) as unknown as Record<string, T>;
    await sized.browser_open.execute({ url: 'data:text/html,<title>Size</title><script>document.title=innerWidth+"x"+innerHeight</script>', newTab: true });
    expect((await sized.browser_read.execute({})).title).toBe('1280x800');
    await closeBrowser(`${sid}-vp`);
  }, 60_000);

  it('acts on the same Chrome window the live view shows', async () => {
    await tools.browser_open.execute({ url: 'data:text/html,<title>Seen on the desktop</title>' });
    const r = await sb.executeCommand!('sh', ['-c', 'DISPLAY=:1 xdotool getactivewindow getwindowname']);
    expect(r.stdout).toContain('Seen on the desktop');
  }, 60_000);

  it('types into a focused field through stdin (secrets never on a command line)', async () => {
    await tools.browser_open.execute({ url: 'data:text/html,<input aria-label="Token" autofocus>' });
    await tools.browser_read.execute({});
    await tools.browser_click.execute({ ref: 'e1' });
    await sb.computer.type('typed via stdin');
    expect((await tools.browser_read.execute({})).elements).toContain('value="typed via stdin"');
  }, 60_000);

  it('lists and switches tabs', async () => {
    await tools.browser_open.execute({ url: 'data:text/html,<title>Second</title>', newTab: true });
    const { tabs } = await tools.browser_tabs.execute({}) as { tabs: { index: number; title: string; active: boolean }[] };
    expect(tabs.find((t) => t.active)?.title).toBe('Second');
    const first = tabs.find((t) => t.title !== 'Second')!;
    const after = await tools.browser_tabs.execute({ switchTo: first.index }) as { tabs: { index: number; active: boolean }[] };
    expect(after.tabs.find((t) => t.active)?.index).toBe(first.index);
  }, 60_000);

  it('relaunches Chrome when it was closed', async () => {
    await sb.executeCommand!('pkill', ['-f', 'google-chrome']);
    await closeBrowser(sid);
    expect(await tools.browser_open.execute({ url: 'data:text/html,<title>Back</title>' })).toMatchObject({ title: 'Back' });
  }, 90_000);
});
