/**
 * @file `chris user password`: a password saved for an account before the
 * account is made, and what the lines that make one do with it.
 *
 * Key components:
 * - `chrisUserPassword_run`: the verb; asks hidden and twice, or removes the one saved (`--forget`).
 * - `savedPassword_find`, `savedPassword_forget`: what `chris user add` and a VM's first deploy take and then remove.
 * - `password_wrong`: what is wrong with a password, for every line that takes one.
 *
 * Typical usage:
 * ```ts
 * const envelope: CommandEnvelope = await chrisUserPassword_run(context, 'jorge', options, false);
 * ```
 *
 * Dependencies: `chris/savedPasswords.ts`, which keeps them owner-only on this host.
 */
import { repl_questionHidden } from '@fnndsc/brasa/core';
import { envelope_ok, USER_NAME, type CommandEnvelope } from '@fnndsc/menu';

import type { ChrisCommandContext } from './chris.js';
import { refusal_make } from './chrisUserTarget.js';
import { tierRefusal_get } from '../tier.js';

/**
 * Why a password cannot be an account's, by its length.
 *
 * @param password - The password.
 * @returns The reason, or null when it fits.
 *
 * @example
 * ```ts
 * password_wrong('short'); // 'shorter than eight characters'
 * ```
 */
export function password_wrong(password: string): string | null {
  if (password.length < 8) return 'shorter than eight characters';
  return password.length > 100 ? 'longer than a hundred characters' : null;
}

/**
 * The password saved beforehand for an account, under the name its line
 * gives the ChRIS or the ChRIS's own.
 *
 * @param context - The session.
 * @param name - The ChRIS's name.
 * @param on - `--on`, when given: a cluster's name may stand for its ChRIS.
 * @param username - The account.
 * @returns The password, or null.
 *
 * @example
 * ```ts
 * const saved: string | null = savedPassword_find(context, 'hub', undefined, 'jorge');
 * ```
 */
export function savedPassword_find(context: ChrisCommandContext, name: string, on: string | undefined, username: string): string | null {
  return context.passwords?.password_read(on ?? name, username) ?? context.passwords?.password_read(name, username) ?? null;
}

/**
 * Removes an account's saved password: the account stands, and holds its own.
 *
 * @param context - The session.
 * @param name - The ChRIS's name.
 * @param on - `--on`, when given.
 * @param username - The account.
 *
 * @example
 * ```ts
 * savedPassword_forget(context, 'hub', undefined, 'jorge');
 * ```
 */
export function savedPassword_forget(context: ChrisCommandContext, name: string, on: string | undefined, username: string): void {
  for (const place of new Set([name, on ?? name])) context.passwords?.password_forget(place, username);
}

/**
 * `chris user password <name> --on <chris>`: asks, hidden and twice, for the
 * password an account will be made with, and saves it on this host until the
 * line that makes the account takes it. The ChRIS need not stand yet. With
 * `--forget`, removes the one saved and asks nothing.
 *
 * @param context - The session.
 * @param username - The account; `chris` for a VM's admin.
 * @param options - Its options given, by flag.
 * @param forget - `--forget`.
 * @returns The envelope; the password is in no part of it.
 *
 * @example
 * ```ts
 * const envelope: CommandEnvelope = await chrisUserPassword_run(context, 'jorge', new Map([['--on', 'hub']]), false);
 * ```
 */
export async function chrisUserPassword_run(context: ChrisCommandContext, username: string, options: ReadonlyMap<string, string>, forget: boolean): Promise<CommandEnvelope> {
  const verb = 'chris user password' as const;
  const on: string | undefined = options.get('--on');
  const other: string | undefined = [...options.keys()].find((word: string): boolean => word !== '--on');
  if (other !== undefined) return refusal_make(verb, `${other}: it takes --on alone`).envelope;
  if (!USER_NAME.test(username)) return refusal_make(verb, `${username}: a user name is 4 to 32 letters, digits or . @ + - _, not beginning with - or @`).envelope;
  if (on === undefined) return refusal_make(verb, `say which ChRIS the account will be on: --on <name>`).envelope;
  if (context.passwords === undefined) return refusal_make(verb, 'this session keeps no passwords').envelope;
  const refused: CommandEnvelope | null = tierRefusal_get(verb);
  if (refused !== null) return refused;
  if (forget) {
    context.passwords.password_forget(on, username);
    return envelope_ok(`${on}: no password is saved for ${username}; it is asked when the account is made\n`);
  }
  const typed: string = (await repl_questionHidden(`${username}'s password on ${on}, saved until the account is made (empty: change nothing):`)).trim();
  if (typed === '') return envelope_ok(`${on}: nothing changed for ${username}\n`);
  const wrong: string | null = password_wrong(typed);
  if (wrong !== null) return refusal_make(verb, `the password is ${wrong}`).envelope;
  const again: string = (await repl_questionHidden(`${username}'s password, again:`)).trim();
  if (again !== typed) return refusal_make(verb, 'the two passwords do not match; nothing saved').envelope;
  try {
    context.passwords.password_save(on, username, typed);
  } catch (error: unknown) {
    return refusal_make(verb, error instanceof Error ? error.message : String(error)).envelope;
  }
  return envelope_ok(`${on}: ${username}'s password is saved on this host until the account is made, then removed\n`);
}
