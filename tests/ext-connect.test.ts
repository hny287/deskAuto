import { describe, expect, it } from 'vitest';
import { EXT_REDIRECT } from '@/lib/ext-connect';

const ok = 'https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/';
const state = 'Zx9_k2-abcdefghijklmnop';

describe("the extension's redirect", () => {
  it('accepts a Chrome extension redirect', () => { expect(EXT_REDIRECT.test(ok)).toBe(true); });
  it.each([
    'http://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/',
    'https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/x',
    'https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org.evil.com/',
    'https://evil.com/@abcdefghijklmnopabcdefghijklmnop.chromiumapp.org/',
    'https://ABCDEFGHIJKLMNOPABCDEFGHIJKLMNOP.chromiumapp.org/',
    'https://abcdefghijklmnopqrstuvwxyzabcdef.chromiumapp.org/', // q–z are not extension-id letters
    'https://abcdefghijklmnopabcdefghijklmnop.chromiumapp.org',
  ])('rejects %s', (url) => { expect(EXT_REDIRECT.test(url)).toBe(false); });
});

describe('approving the extension', () => {
  it('issues a "Chrome extension" key and returns it in the fragment', async () => {
    const { db } = await import('@/lib/db');
    const { approveExtension } = await import('@/lib/ext-connect');
    const { listKeys, userForKey } = await import('@/lib/api-keys');
    await (await db()).insertInto('users').values({ id: 'ec1', email: 'ec1@x.io', name: 'Ext', role: 'member', password_hash: 'x' }).execute();
    const location = await approveExtension('ec1', ok, state);
    expect(location.startsWith(`${ok}#key=`)).toBe(true);
    const frag = new URLSearchParams(location.slice(location.indexOf('#') + 1));
    expect(frag.get('state')).toBe(state);
    expect(await userForKey(frag.get('key'))).toMatchObject({ id: 'ec1' });
    expect(await listKeys('ec1')).toMatchObject([{ name: 'Chrome extension' }]);
  });

  it('refuses a bad redirect or state, and issues no key', async () => {
    const { approveExtension } = await import('@/lib/ext-connect');
    const { listKeys } = await import('@/lib/api-keys');
    for (const [r, s] of [['https://evil.com/', state], [ok, 'short'], [ok, 'has space in it here'], [ok, undefined], [undefined, state]]) {
      await expect(approveExtension('ec1', r, s)).rejects.toMatchObject({ status: 400, message: 'This sign-in link is not from the DeskAuto extension.' });
    }
    expect(await listKeys('ec1')).toHaveLength(1);
  });
});
