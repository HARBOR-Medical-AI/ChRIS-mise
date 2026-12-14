/**
 * @file The daemon's settings read from its environment that a host which
 * starts it (porter) hands on: the operator's settings a session keeps as
 * they are, and the door a porter names for raising a session.
 *
 * A setting calypso reads but its starter does not pass on is stripped
 * without a word, so the list a porter passes through is this one, not a
 * copy that a new setting would miss.
 *
 * Key components:
 * - WEB_ROOT_ENV, NO_PTY_ENV, UPLOAD_HELD_ENV, BIND_ENV: the daemon's own settings, by name.
 * - OPERATOR_SETTINGS_ENV: the settings a porter passes through to a session as they are.
 * - ELEVATION_URL_ENV, ELEVATION_USER_ENV: the door a porter names for a session it starts.
 * - ELEVATION_CONFIRM_ENV: the local door tug names instead, raised by a confirmation.
 *
 * Typical usage:
 * ```ts
 * const kept: string[] = Object.keys(process.env).filter((name: string): boolean => OPERATOR_SETTINGS_ENV.includes(name));
 * ```
 *
 * Dependencies: none.
 *
 * @module
 */

/** Where ARGUS is served from, ahead of every bundle the daemon finds. */
export const WEB_ROOT_ENV: string = 'CALYPSO_WEB_ROOT';

/** `1` makes a daemon a machine with no ptys (its terminals fall back). */
export const NO_PTY_ENV: string = 'CALYPSO_NO_PTY';

/** The most bytes of uploads held at once. */
export const UPLOAD_HELD_ENV: string = 'CALYPSO_UPLOAD_HELD';

/** The address a daemon binds; loopback when unset. */
export const BIND_ENV: string = 'CALYPSO_BIND';

/**
 * The daemon's settings that are the operator's to make, which a porter
 * passes through to every session as they are: where ARGUS is served from,
 * no terminals, the upload ceiling. The bind address is not among them: a
 * porter session binds where porter says.
 */
export const OPERATOR_SETTINGS_ENV: readonly string[] = [WEB_ROOT_ENV, NO_PTY_ENV, UPLOAD_HELD_ENV];

/** The CUBE door a porter gives a daemon it starts, where its session is raised. */
export const ELEVATION_URL_ENV: string = 'CALYPSO_ELEVATION_URL';

/** The person, as that door knows them. */
export const ELEVATION_USER_ENV: string = 'CALYPSO_ELEVATION_USER';

/**
 * The local door a host names when the person at the browser is the account the daemon runs as (tug): its value is
 * that account's name, and a surface is raised by a confirmation, with no password, since nothing is left to check.
 */
export const ELEVATION_CONFIRM_ENV: string = 'CALYPSO_ELEVATION_CONFIRM';
