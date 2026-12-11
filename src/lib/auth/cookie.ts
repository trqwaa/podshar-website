/**
 * The session cookie's name, and nothing else.
 *
 * Deliberately its own module with no imports. `proxy.ts` runs before every
 * request and must stay light, so it must not reach into `auth/session.ts` —
 * importing that file would drag the database client into every page load.
 * (Before Next 16 it was `middleware.ts` in the Edge Runtime, where that
 * import broke the build outright.) The proxy only ever needs to know whether
 * the cookie is present; that is all this file gives it.
 */
export const SESSION_COOKIE = 'podshar_session';
