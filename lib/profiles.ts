import { db } from './db';
import { dockerClient } from './sandbox/docker';
import { HttpError } from './http';
import { listSessions } from './sessions';

const PREFIX = 'cua-profile-';
const NAME = /^[\w-]{1,40}$/;

/**
 * Desktop profiles. The list is the database's profiles table; each profile's files (logins,
 * browser data) live in a Docker volume mounted at /home/user, created on first use.
 */
export type Profile = { name: string; notes: string; createdAt: string; lastUsedAt: string | null };

// Profiles made before the table existed are Docker volumes only: add them once per process.
let imported: Promise<void> | undefined;
const importVolumes = () => (imported ??= (async () => {
  const { Volumes } = await dockerClient().listVolumes();
  const names = (Volumes ?? []).map((v) => v.Name).filter((n) => n.startsWith(PREFIX)).map((n) => n.slice(PREFIX.length)).filter((n) => NAME.test(n));
  if (names.length) await (await db()).insertInto('profiles').values(names.map((name) => ({ name }))).onConflict((oc) => oc.column('name').doNothing()).execute();
})().catch((e) => { imported = undefined; throw e; }));

export async function listProfiles(userId: string): Promise<Profile[]> {
  await importVolumes();
  const rows = await (await db()).selectFrom('profiles').selectAll().where('user_id', '=', userId).orderBy('name').execute();
  return rows.map((r) => ({ name: r.name, notes: r.notes, createdAt: r.created_at.toISOString(), lastUsedAt: r.last_used_at?.toISOString() ?? null }));
}

// ponytail: names are unique across the install (each names one Docker volume); per-person namespaces if teams collide
export async function createProfile(userId: string, name: string, notes = ''): Promise<void> {
  if (!NAME.test(name)) throw new HttpError(400, 'Profile names use letters, digits, dash or underscore (up to 40).');
  await (await db()).insertInto('profiles').values({ user_id: userId, name, notes }).execute()
    .catch((e: { code?: string }) => { throw e.code === '23505' ? new HttpError(409, `The name "${name}" is taken. Pick another.`) : e; });
  await dockerClient().createVolume({ Name: `${PREFIX}${name}`, Labels: { 'cua.profile': name } });
}

/** A desktop is starting on this profile: make sure it is listed and note when it was used. */
export async function touchProfile(userId: string | undefined, name: string): Promise<void> {
  if (!NAME.test(name)) throw new HttpError(400, 'Profile names use letters, digits, dash or underscore (up to 40).');
  const k = await db();
  const owner = await k.selectFrom('profiles').select('user_id').where('name', '=', name).executeTakeFirst();
  if (owner && owner.user_id && owner.user_id !== userId) throw new HttpError(409, `The profile name "${name}" belongs to someone else. Pick another.`);
  const now = new Date().toISOString();
  await k.insertInto('profiles').values({ user_id: userId ?? null, name, last_used_at: now })
    .onConflict((oc) => oc.column('name').doUpdateSet({ last_used_at: now })).execute();
}

export async function setProfileNotes(userId: string, name: string, notes: string): Promise<void> {
  const r = await (await db()).updateTable('profiles').set({ notes }).where('user_id', '=', userId).where('name', '=', name).executeTakeFirst();
  if (!Number(r.numUpdatedRows)) throw new HttpError(404, `No profile named "${name}".`);
}

export const ownsProfile = async (userId: string, name: string) =>
  !!(await (await db()).selectFrom('profiles').select('name').where('user_id', '=', userId).where('name', '=', name).executeTakeFirst());

export async function deleteProfile(userId: string, name: string): Promise<void> {
  if (!(await ownsProfile(userId, name))) throw new HttpError(404, `No profile named "${name}".`);
  if (listSessions().some((s) => s.profile === name)) throw new HttpError(409, `A desktop is using "${name}". Close it first.`);
  await dockerClient().getVolume(`${PREFIX}${name}`).remove().catch((e: { statusCode?: number; message: string }) => {
    if (e.statusCode !== 404) throw new HttpError(409, `Could not delete "${name}": ${e.message}`); // already gone is fine
  });
  await (await db()).deleteFrom('profiles').where('user_id', '=', userId).where('name', '=', name).execute();
  // ponytail: the profile's long-term memory stays until forgotten on the Memory page
}
