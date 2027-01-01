/**
 * @file Passwords saved for accounts not made yet.
 *
 * A script makes its accounts long after it starts, once its cluster and
 * ChRIS stand, and nobody may be there to type a password then. `chris user
 * password <name> --on <chris>` asks for it beforehand and keeps it here;
 * the line that makes the account takes it, and it is removed once the
 * account stands. Nothing is served from here: a listing, a status or a log
 * says only that one is saved.
 *
 * Key components:
 * - `SavedPasswords`: the folder of them, readable by its owner alone.
 * - `savedPasswords_beside`: the one beside a foundation's records.
 *
 * Typical usage:
 * ```ts
 * const passwords: SavedPasswords = savedPasswords_beside(clusters.root);
 * passwords.password_save('hub', 'jorge', typed);
 * ```
 *
 * Dependencies: `SecretFolders` (`cluster/state.ts`), which keeps each secret
 * whole and owner-only.
 */
import path from 'node:path';

import { z } from 'zod';

import { SecretFolders } from '../cluster/state.js';
import type { NamedRecord } from '../kept/specStore.js';

/** What a ChRIS's name may be, as a folder of its own here. */
const PLACE_NAME: RegExp = /^[a-z0-9][a-z0-9-]*$/;

/**
 * Passwords waiting for their accounts, one file an account.
 *
 * @example
 * ```ts
 * passwords.password_read('hub', 'jorge'); // null when none is saved
 * ```
 */
export class SavedPasswords extends SecretFolders<NamedRecord> {
  /**
   * @param root - The folder they are kept in; made when the first is saved.
   */
  constructor(root: string) {
    super(root, 'saved password', z.looseObject({ name: z.string() }));
  }

  /**
   * The file one account's is kept in: its name encoded, so no name is a path.
   *
   * @param on - The ChRIS.
   * @param username - The account.
   * @returns The file's name, or null for a name no ChRIS can have.
   */
  private file_derive(on: string, username: string): string | null {
    return PLACE_NAME.test(on) ? `${encodeURIComponent(username)}.password` : null;
  }

  /**
   * Saves one, in place of any saved before.
   *
   * @param on - The ChRIS the account will be on.
   * @param username - The account.
   * @param password - Its password.
   * @throws {Error} When the ChRIS's name is not one.
   *
   * @example
   * ```ts
   * passwords.password_save('hub', 'jorge', typed);
   * ```
   */
  password_save(on: string, username: string, password: string): void {
    const file: string | null = this.file_derive(on, username);
    if (file === null) throw new Error(`${on}: a name is lower-case letters, digits and hyphens`);
    this.secret_write(on, file, password);
  }

  /**
   * Reads one, for the line that makes its account.
   *
   * @param on - The ChRIS.
   * @param username - The account.
   * @returns The password, or null when none is saved.
   *
   * @example
   * ```ts
   * const saved: string | null = passwords.password_read('hub', 'jorge');
   * ```
   */
  password_read(on: string, username: string): string | null {
    const file: string | null = this.file_derive(on, username);
    return file === null ? null : this.secret_read(on, file);
  }

  /**
   * Removes one, once its account stands or its owner no longer wants it.
   *
   * @param on - The ChRIS.
   * @param username - The account.
   *
   * @example
   * ```ts
   * passwords.password_forget('hub', 'jorge');
   * ```
   */
  password_forget(on: string, username: string): void {
    const file: string | null = this.file_derive(on, username);
    if (file !== null) this.file_remove(on, `auth/${file}`);
  }
}

/**
 * The saved passwords beside a foundation's records: `stratus/passwords`
 * next to `stratus/clusters`, outside every folder the home shows.
 *
 * @param foundationRoot - The folder a foundation kind is kept in.
 * @returns The saved passwords.
 *
 * @example
 * ```ts
 * const passwords: SavedPasswords = savedPasswords_beside(clusters.root);
 * ```
 */
export function savedPasswords_beside(foundationRoot: string): SavedPasswords {
  return new SavedPasswords(path.join(path.dirname(foundationRoot), 'passwords'));
}
