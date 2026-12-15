/**
 * The DeskAuto Chrome extension signs in with chrome.identity.launchWebAuthFlow: it opens
 * /extension/connect?redirect=<its chromiumapp.org URL>&state=<random>, the person approves, and the page sends
 * the browser back to that redirect with a new API key in the fragment. The redirect must be an extension's own
 * (32 letters a–p), or a key would go to whatever site the link named.
 */
import { createKey } from './api-keys';
import { HttpError } from './http';
import { validExtLink } from './ext-link';

export { EXT_REDIRECT, EXT_STATE } from './ext-link';
const NOT_OURS = 'This sign-in link is not from the DeskAuto extension.';

/** A new "Chrome extension" key for this person, and where to send the browser with it. */
export async function approveExtension(userId: string, redirect: unknown, state: unknown): Promise<string> {
  if (!validExtLink(redirect, state)) throw new HttpError(400, NOT_OURS);
  const { key } = await createKey(userId, 'Chrome extension');
  return `${redirect}#key=${encodeURIComponent(key)}&state=${state}`;
}
