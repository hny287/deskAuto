/** The DeskAuto Chrome extension's sign-in link: its redirect must be an extension's own (32 letters a–p). Browser-safe. */
export const EXT_REDIRECT = /^https:\/\/[a-p]{32}\.chromiumapp\.org\/$/;
export const EXT_STATE = /^[\w-]{16,128}$/;

export const validExtLink = (redirect: unknown, state: unknown): redirect is string =>
  typeof redirect === 'string' && typeof state === 'string' && EXT_REDIRECT.test(redirect) && EXT_STATE.test(state);
