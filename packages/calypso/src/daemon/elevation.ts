/**
 * @file The door a session can be raised at (docs/stratus.adoc, D14). A
 * stratus session enters as READ; the first line that would act outside the
 * host asks the person's password once, the daemon checks it at the CUBE
 * door porter logged them in by, and that surface is MANAGE from then on.
 * The host that started the daemon names the door in the environment; a
 * daemon started without one cannot be raised, and says so.
 *
 * A host whose person is the account the daemon runs as (tug, the local
 * door: docs/tug.adoc) names a confirmation door instead. Nothing is left
 * to check that the wire's token has not already checked, so the surface
 * is raised by the person's own YES, which it sends as the confirmation
 * word; anything else is refused.
 *
 * @module
 */

import { ELEVATION_CONFIRM_ENV, ELEVATION_URL_ENV, ELEVATION_USER_ENV } from './settings.js';

/** How a door raises a surface: by the person's password, or by their confirmation. */
export type ElevationBy = 'password' | 'confirm';

/** The word a confirmation door takes: what a surface sends once its person has pressed YES. */
export const ELEVATION_CONFIRM_WORD: string = 'yes';

/** The door: whose password, and how it is checked. */
export interface ElevationDoor {
  /** The person, as the door knows them. */
  readonly user: string;
  /** How it raises a surface; a password when unsaid. */
  readonly by?: ElevationBy;
  /** Checks a password (or, at a confirmation door, the confirmation word); true when it is theirs. */
  readonly verify: (password: string) => Promise<boolean>;
}


/**
 * Checks a password at a CUBE: `auth-token/` answers 200 with a token for
 * the right one, which is dropped unread; anything else is a refusal.
 *
 * @param cubeUrl - The CUBE's API root (`https://cube.example.org/api/v1/`).
 * @param username - The person.
 * @param password - What they typed.
 * @param fetcher - The fetch to use (a test's stand-in).
 * @returns True when the CUBE minted a token for it.
 */
export async function cubePassword_check(cubeUrl: string, username: string, password: string, fetcher: typeof fetch = fetch): Promise<boolean> {
  const url: string = `${cubeUrl.endsWith('/') ? cubeUrl : `${cubeUrl}/`}auth-token/`;
  try {
    const response: Response = await fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * The confirmation door: the local account's, raised by its person's YES.
 *
 * @param user - The account the daemon runs as.
 * @returns The door; it takes the confirmation word and nothing else.
 *
 * @example
 * ```ts
 * await confirmDoor_make('me').verify('yes'); // true
 * ```
 */
export function confirmDoor_make(user: string): ElevationDoor {
  const answer_check = (answer: string): Promise<boolean> => Promise.resolve(answer === ELEVATION_CONFIRM_WORD);
  return { user, by: 'confirm', verify: answer_check };
}

/**
 * The door from the environment, when the host named one: a CUBE's, checked by password, ahead of a local one,
 * raised by confirmation.
 *
 * @param env - The environment.
 * @param fetcher - The fetch to use.
 * @returns The door, or null when none was named.
 *
 * @example
 * ```ts
 * elevation_read({ CALYPSO_ELEVATION_CONFIRM: 'me' })?.by; // 'confirm'
 * ```
 */
export function elevation_read(env: NodeJS.ProcessEnv, fetcher: typeof fetch = fetch): ElevationDoor | null {
  const url: string | undefined = env[ELEVATION_URL_ENV];
  const user: string | undefined = env[ELEVATION_USER_ENV];
  if (url !== undefined && url !== '' && user !== undefined && user !== '') {
    const password_check = (password: string): Promise<boolean> => cubePassword_check(url, user, password, fetcher);
    return { user, by: 'password', verify: password_check };
  }
  const local: string | undefined = env[ELEVATION_CONFIRM_ENV];
  return local === undefined || local === '' ? null : confirmDoor_make(local);
}
