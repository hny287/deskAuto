import { dockerClient } from './sandbox/docker';
import { HttpError } from './http';
import { listSessions } from './sessions';

const PREFIX = 'cua-profile-';
const NAME = /^[\w-]{1,40}$/;

/** Desktop profiles: named Docker volumes mounted at /home/user (logins, files, browser data). */
export async function listProfiles(): Promise<string[]> {
  const { Volumes } = await dockerClient().listVolumes();
  return (Volumes ?? []).map((v) => v.Name).filter((n) => n.startsWith(PREFIX)).map((n) => n.slice(PREFIX.length)).sort();
}

export async function createProfile(name: string): Promise<void> {
  if (!NAME.test(name)) throw new HttpError(400, 'Profile names use letters, digits, dash or underscore (up to 40).');
  await dockerClient().createVolume({ Name: `${PREFIX}${name}`, Labels: { 'cua.profile': name } });
}

export async function deleteProfile(name: string): Promise<void> {
  if (listSessions().some((s) => s.profile === name)) throw new HttpError(409, `A desktop is using "${name}". Close it first.`);
  await dockerClient().getVolume(`${PREFIX}${name}`).remove().catch((e: Error) => { throw new HttpError(404, `Could not delete "${name}": ${e.message}`); });
}
