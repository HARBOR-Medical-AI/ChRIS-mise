/**
 * @file Whether the session may administer this CUBE.
 * @module
 */
import { localAccount_adminAccessEnsure as cumin_localAccount_adminAccessEnsure, type Result } from '@fnndsc/cumin';

/**
 * Verifies that the current identity may use local-account administration.
 *
 * @returns Success when the active CUBE identity has account-admin access.
 */
export async function localAccount_adminAccessEnsure(): Promise<Result<void>> {
  return await cumin_localAccount_adminAccessEnsure();
}
