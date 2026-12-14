import { beforeEach, describe, expect, it, vi } from 'vitest';

// Route handlers as the app calls them, with the signed-in person swapped per test.
const who = { current: { id: 'api-ana', role: 'member', email: 'ana@x.io', name: 'Ana' } };
vi.mock('@/lib/auth', async (orig) => ({ ...(await orig<typeof import('@/lib/auth')>()), requireUser: async () => who.current }));
vi.mock('@/lib/sandbox/docker', () => ({
  DockerDesktopSandbox: class { containerId = 'c'; constructor(public o: unknown) {} async start() {} async destroy() {} async streamUrl() { return 'http://127.0.0.1:1/vnc.html'; } info() { return { containerId: 'c', novncPort: 1, cdpPort: 2 }; } },
  dockerClient: () => ({}),
}));

const skills = await import('@/app/api/skills/route.app');
const oneSkill = await import('@/app/api/skills/[id]/route.app');
const sessions = await import('@/app/api/sessions/route.app');
const oneSession = await import('@/app/api/sessions/[id]/route.app');
const { killSession, listSessions } = await import('@/lib/sessions');

const req = (method: string, body?: unknown) => new Request('http://x/api', { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const ana = { id: 'api-ana', role: 'member', email: 'ana@x.io', name: 'Ana' };
const bo = { id: 'api-bo', role: 'member', email: 'bo@x.io', name: 'Bo' };

beforeEach(async () => { who.current = ana; for (const s of listSessions()) await killSession(s.id); });

describe('/api/skills', () => {
  it('lists built-ins and team skills; creates, edits and deletes with the right person', async () => {
    const created = await skills.POST(req('POST', { name: 'api-linkedin', description: 'Use on LinkedIn.', body: 'Use Jobs.' }));
    expect(created.status).toBe(201);
    const s = await created.json() as { id: string };
    const list = await (await skills.GET()).json() as { name: string; builtin: boolean }[];
    expect(list.find((x) => x.name === 'sign-in')).toMatchObject({ builtin: true });
    expect(list.find((x) => x.name === 'api-linkedin')).toMatchObject({ builtin: false });
    who.current = bo;
    expect((await oneSkill.PATCH(req('PATCH', { name: 'api-linkedin', description: 'x', body: 'y' }), ctx(s.id))).status).toBe(403);
    expect((await oneSkill.DELETE(req('DELETE'), ctx(s.id))).status).toBe(403);
    expect((await oneSkill.DELETE(req('DELETE'), ctx('builtin:sign-in'))).status).toBe(400);
    who.current = ana;
    expect((await oneSkill.PATCH(req('PATCH', { name: 'api-linkedin', description: 'Use on LinkedIn jobs.', body: 'Use Jobs, Remote.' }), ctx(s.id))).status).toBe(200);
    expect((await oneSkill.DELETE(req('DELETE'), ctx(s.id))).status).toBe(204);
  });
});

describe('skills on sessions', () => {
  it('a new session takes skills, checked before anything starts', async () => {
    const bad = await sessions.POST(req('POST', { skills: ['chrome-use'] }));
    expect(bad.status).toBe(400);
    expect((await bad.json() as { error: string }).error).toBe('chrome-use is for your own Chrome.');
    expect(listSessions()).toHaveLength(0);
    expect((await sessions.POST(req('POST', { skills: ['no-such-skill'] }))).status).toBe(400);
    const ok = await sessions.POST(req('POST', { skills: ['site-search'] }));
    expect(ok.status).toBe(201);
    expect(await ok.json()).toMatchObject({ skills: ['site-search'], defaultSkill: 'computer-use' });
  });

  it('PATCH replaces the attached skills', async () => {
    const s = await (await sessions.POST(req('POST', { skills: ['site-search', 'sign-in'] }))).json() as { id: string };
    const r = await oneSession.PATCH(req('PATCH', { skills: ['sign-in'] }), ctx(s.id));
    expect(await r.json()).toMatchObject({ skills: ['sign-in'] });
    expect((await oneSession.PATCH(req('PATCH', { skills: ['browser-use'] }), ctx(s.id))).status).toBe(400);
    // a skill deleted meanwhile must not block removing the others: unknown names are dropped
    const r2 = await oneSession.PATCH(req('PATCH', { skills: ['sign-in', 'deleted-meanwhile'] }), ctx(s.id));
    expect(r2.status).toBe(200);
    expect(await r2.json()).toMatchObject({ skills: ['sign-in'] });
  });
});

describe('MCP', () => {
  it('list_skills lists them; start_task refuses a misfit skill before creating a session', async () => {
    const { deskTools } = await import('@/lib/mcp/tools');
    const tools = deskTools(ana as never, 'http://x');
    const listed = await tools.list_skills.execute!({} as never, {} as never) as { skills: { name: string; builtin: boolean }[] };
    expect(listed.skills.map((s) => s.name)).toEqual(expect.arrayContaining(['site-search', 'chrome-use']));
    await expect(tools.start_task.execute!({ task: '/computer-use do it', runs_on: 'browser', browser_id: 'ext:none' } as never, {} as never)).rejects.toMatchObject({ status: 400 });
    expect(listSessions()).toHaveLength(0);
  });

  it('get_session reports the skills in force: the session type’s own, then the attached ones', async () => {
    const { deskTools } = await import('@/lib/mcp/tools');
    const created = await (await sessions.POST(req('POST', { skills: ['site-search'] }))).json() as { id: string };
    const got = await deskTools(ana as never, 'http://x').get_session.execute!({ session_id: created.id } as never, {} as never) as { skills: string[] };
    expect(got.skills).toEqual(['computer-use', 'site-search']);
  });

  it('reopening a closed session keeps its skills', async () => {
    const reopen = await import('@/app/api/sessions/[id]/reopen/route.app');
    const created = await (await sessions.POST(req('POST', { skills: ['site-search'] }))).json() as { id: string };
    await oneSession.DELETE(req('DELETE'), ctx(created.id));
    const back = await reopen.POST(req('POST'), ctx(created.id));
    expect(await back.json()).toMatchObject({ skills: ['site-search'], browserId: null });
  });
});
