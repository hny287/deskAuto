/**
 * The Chrome side panel's sign-in: the extension trades its API key for a 12-hour token scoped to the chat
 * (lib/panel-scope.ts). It carries the key's id, so revoking the key ends it at once, and it is only ever accepted
 * as an Authorization: Bearer header, never as the session cookie.
 */
import { signToken } from '../server/token.mjs';

export const PANEL_HOURS = 12;

export async function mintPanelToken(user: { id: string; tokenVersion: number }, keyId: string): Promise<{ token: string; expiresAt: string }> {
  const now = Date.now();
  const token = await signToken({ u: user.id, v: user.tokenVersion, s: 'panel', k: keyId }, process.env.APP_SECRET!, now, PANEL_HOURS * 3600);
  return { token, expiresAt: new Date(now + PANEL_HOURS * 3_600_000).toISOString() };
}
