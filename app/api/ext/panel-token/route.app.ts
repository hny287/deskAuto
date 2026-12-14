import { keyOwner } from '@/lib/api-keys';
import { mintPanelToken } from '@/lib/panel-auth';
import { HttpError, route } from '@/lib/http';

export const runtime = 'nodejs';

/** The Chrome extension trades its API key for a 12-hour token scoped to the side panel's chat (never the key itself). */
export const POST = route(async (req: Request) => {
  const key = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  const owner = await keyOwner(key);
  if (!owner) throw new HttpError(401, 'That key is not valid any more: connect again in the extension.');
  const { token, expiresAt } = await mintPanelToken({ id: owner.user.id, tokenVersion: owner.tokenVersion }, owner.keyId);
  return Response.json({ token, expiresAt, user: { name: owner.user.name } }, { headers: { 'cache-control': 'no-store' } });
});
