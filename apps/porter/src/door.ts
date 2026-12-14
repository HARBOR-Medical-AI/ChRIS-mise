/**
 * @file The door's cookie.
 *
 * The cookie names the session the browser was let into, signed so the
 * browser cannot name another. HttpOnly, so a script in the page cannot read
 * it; SameSite=Lax, so a link from elsewhere carries it but a form from
 * elsewhere does not; Secure when the page came over TLS.
 *
 * @module
 */

/** The cookie the door sets. */
export const DOOR_COOKIE: string = 'porter_session';

/** The cookie tug sets: its own name, so a porter and a tug on one machine's loopback never overwrite each other's (a browser keeps cookies by host, not by port). */
export const TUG_COOKIE: string = 'tug_session';

/** The cookie's attributes for one deployment. */
export interface DoorCookieOptions {
  /** Every path of the door. */
  path: string;
  /** Never read by a script in the page. */
  httpOnly: true;
  /** Lax at a porter; Strict at a tug. */
  sameSite: 'lax' | 'strict';
  /** Whether the page came over TLS. */
  secure: boolean;
  /** Signed with the door's key. */
  signed: true;
  /** How long it lives, in seconds. */
  maxAge: number;
}

/**
 * The attributes the door's cookie is set with.
 *
 * @param hours - How long the browser stays let in.
 * @param secure - Whether the page came over TLS.
 * @param sameSite - `lax` for a porter (a link from elsewhere carries it); `strict` for tug, whose page is opened only from this machine.
 * @returns The cookie options.
 *
 * @example
 * ```ts
 * doorCookie_options(24, false, 'strict'); // { path: '/', httpOnly: true, sameSite: 'strict', … }
 * ```
 */
export function doorCookie_options(hours: number, secure: boolean, sameSite: 'lax' | 'strict' = 'lax'): DoorCookieOptions {
  return { path: '/', httpOnly: true, sameSite, secure, signed: true, maxAge: Math.round(hours * 3600) };
}
