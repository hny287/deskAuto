import { closeStale, loadEvents, loadResumable, updateRun } from './persist';
import { startRun } from './runs';
import { createSession, getSession, listSessions, setStatus } from './sessions';

export const RESUME_PROMPT = 'Resume. Read the notebook, take a screenshot, continue.';

/**
 * After a restart: bring back every run that was running or waiting on the user, on a fresh
 * desktop with the same session id (same memory thread and notebook) and the same profile.
 */
export async function resumeRuns(): Promise<string[]> {
  const resumed: string[] = [];
  for (const r of await loadResumable()) {
    if (getSession(r.sessionId)) continue;
    try {
      const s = await createSession(
        { userId: r.userId ?? undefined, title: r.title, profile: r.profile ?? undefined, presetId: r.presetId ?? undefined, modelConfigId: r.modelConfigId ?? undefined,
          integrationIds: r.integrationIds ?? undefined, autonomy: r.autonomy ?? undefined, kind: r.kind, browserId: r.browserId ?? undefined, desktopId: r.desktopId ?? undefined, skills: r.skills ?? undefined },
        { id: r.sessionId, history: await loadEvents(r.sessionId), reason: 'resumed' },
      );
      if (r.instructions) s.instructions = r.instructions;
      await startRun(r.sessionId, `${r.goal ?? ''}\n\n${RESUME_PROMPT}`, { goal: r.goal ?? '' });
      resumed.push(r.sessionId);
    } catch (e) {
      if ((e as { status?: number }).status === 409) continue; // the user started a run meanwhile: that run stands
      const message = (e as Error).message;
      console.error(`[cua] could not resume ${r.sessionId}:`, message);
      const s = getSession(r.sessionId);
      if (s) {
        s.events.push({ type: 'error', message: `Could not resume after the restart: ${message}` });
        setStatus(s, 'error');
      } else {
        await updateRun(r.sessionId, { status: 'error' }).catch(() => {});
      }
    }
  }
  // Desktops don't survive a restart: every other session still marked open is now closed (reopen it from the sidebar).
  await closeStale(listSessions().map((s) => s.id));
  return resumed;
}
