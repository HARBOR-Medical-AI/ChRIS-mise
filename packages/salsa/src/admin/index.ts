/**
 * @file What an administrator does to a CUBE: its accounts, its groups, and
 * the compute resources its jobs run on.
 *
 * Each operation is one call, or two where CUBE wants more than was asked
 * (a new password goes with the email the account already has), and answers
 * with what became of it: the caller says it.
 *
 * Key components:
 * - group_create, group_delete.
 * - computeResource_create, computeResource_delete.
 * - account_list, account_find, account_create, account_credentialsSet.
 * - accountCreation_isOpen: whether this CUBE makes accounts for anyone who asks.
 *
 * Typical usage:
 * ```ts
 * const made: AdminOutcome = await group_create('readers');
 * ```
 *
 * Dependencies: cumin's `adminCall_send`; the groups operations beside this.
 *
 * @module
 */
import { adminCall_send, type AdminOutcome } from '@fnndsc/cumin';

import { groupMembers_getAll, groupReference_resolve, type GroupMember, type GroupMembershipResult, type GroupReferenceResult } from '../groups/index.js';
import { groupMembershipRevision_advance } from '../groups/membershipRevision.js';

export type { AdminOutcome };

/** The groups CUBE puts every new account in, and cannot make an account without. */
export const CUBE_OWN_GROUPS: ReadonlyArray<string> = ['all_users', 'pacs_users'];

/** The group that stands in for a list of accounts, which CUBE has not got. */
const EVERYONE_GROUP: string = 'all_users';

/**
 * Makes a group.
 *
 * @param name - Its name.
 * @returns What became of it.
 *
 * @example
 * ```ts
 * await group_create('readers');
 * ```
 */
export async function group_create(name: string): Promise<AdminOutcome> {
  const made: AdminOutcome = await adminCall_send({ root: 'api', path: 'groups/', method: 'POST', fields: { name } });
  if (made.ok) groupMembershipRevision_advance();
  return made;
}

/**
 * Removes a group; its members' accounts stay.
 *
 * @param id - The group's id.
 * @returns What became of it.
 *
 * @example
 * ```ts
 * await group_delete(7);
 * ```
 */
export async function group_delete(id: number): Promise<AdminOutcome> {
  const gone: AdminOutcome = await adminCall_send({ root: 'api', path: `groups/${String(id)}/`, method: 'DELETE' });
  if (gone.ok) groupMembershipRevision_advance();
  return gone;
}

/**
 * A compute resource to register.
 *
 * @example
 * ```ts
 * const entry: ComputeEntry = { name: 'cluster', url: 'http://192.0.2.7:30005/api/v1/', user: 'pfcon', password };
 * ```
 */
export interface ComputeEntry {
  /** The name jobs are sent to it by. */
  readonly name: string;
  /** Its pfcon's API address. */
  readonly url: string;
  /** The account CUBE signs in to that pfcon with. */
  readonly user: string;
  /** That account's password. */
  readonly password: string;
  /** What it is, in words. */
  readonly description?: string;
  /** The longest a job may run there, in seconds. */
  readonly maxSeconds?: number;
}

/**
 * Registers a compute resource. CUBE signs in to its pfcon first, and
 * refuses with the reason when it cannot.
 *
 * @param entry - The resource.
 * @returns What became of it.
 *
 * @example
 * ```ts
 * await computeResource_create({ name: 'cluster', url, user: 'pfcon', password });
 * ```
 */
export async function computeResource_create(entry: ComputeEntry): Promise<AdminOutcome> {
  // CUBE adds `auth-token/` to the address as it is given, so it has to end in a slash.
  const url: string = entry.url.endsWith('/') ? entry.url : `${entry.url}/`;
  const fields: Record<string, string | number> = Object.fromEntries([
    ['name', entry.name],
    ['compute_url', url],
    ['compute_user', entry.user],
    ['compute_password', entry.password],
    ...(entry.description === undefined ? [] : [['description', entry.description]]),
    ...(entry.maxSeconds === undefined ? [] : [['max_job_exec_seconds', entry.maxSeconds]]),
  ]) as Record<string, string | number>;
  return adminCall_send({ root: 'admin', path: 'computeresources/', method: 'POST', fields });
}

/**
 * Removes a compute resource. CUBE refuses while a plugin runs nowhere else.
 *
 * @param id - Its id.
 * @returns What became of it.
 *
 * @example
 * ```ts
 * await computeResource_delete(3);
 * ```
 */
export async function computeResource_delete(id: number): Promise<AdminOutcome> {
  return adminCall_send({ root: 'admin', path: `computeresources/${String(id)}/`, method: 'DELETE' });
}

/**
 * The accounts that are in `all_users`, which CUBE puts every account it
 * makes in: CUBE lists accounts nowhere else, so one taken out of that group,
 * or made before it, is not among them.
 *
 * @returns The accounts, or why they could not be read.
 *
 * @example
 * ```ts
 * const listed = await account_list();
 * ```
 */
export async function account_list(): Promise<GroupMembershipResult<GroupMember[]>> {
  const group: GroupReferenceResult = await groupReference_resolve(EVERYONE_GROUP);
  return group.ok ? groupMembers_getAll(group.value.id) : { ok: false, error: group.error };
}

/**
 * One account, by its id or its name. A name is looked up among the members
 * of `all_users`; an id is read directly.
 *
 * @param reference - The id or the name.
 * @returns The account's fields, or why there are none (status 404 for a name not found).
 *
 * @example
 * ```ts
 * const found: AdminOutcome = await account_find('jack.bivowac');
 * ```
 */
export async function account_find(reference: string): Promise<AdminOutcome> {
  if (/^\d+$/.test(reference)) return adminCall_send({ root: 'api', path: `users/${reference}/`, method: 'GET' });
  const listed: GroupMembershipResult<GroupMember[]> = await account_list();
  if (!listed.ok) return { ok: false, status: null, reason: listed.error };
  const named: GroupMember | undefined = listed.value.find((member: GroupMember): boolean => member.username === reference);
  if (named === undefined) {
    return { ok: false, status: 404, reason: `No account named '${reference}' in ${EVERYONE_GROUP}, the only list of accounts CUBE gives. One outside it can be named by its id.` };
  }
  return adminCall_send({ root: 'api', path: `users/${String(named.id)}/`, method: 'GET' });
}

/**
 * Whether this CUBE makes an account for anyone who asks: it offers the
 * fields of a new account only then.
 *
 * @returns True or false, or why it could not be asked.
 *
 * @example
 * ```ts
 * if (await accountCreation_isOpen() === false) return;
 * ```
 */
export async function accountCreation_isOpen(): Promise<boolean | { /** Why it could not be asked. */ readonly reason: string }> {
  const answer: AdminOutcome = await adminCall_send({ root: 'api', path: 'users/', method: 'GET' });
  if (!answer.ok) return { reason: answer.reason };
  const document = JSON.parse(answer.text) as { /** The collection. */ collection?: { /** A new item's fields. */ template?: unknown } };
  return document.collection?.template !== undefined;
}

/**
 * Makes an account.
 *
 * @param username - Its name, 4 to 32 characters.
 * @param email - Its email address.
 * @param password - Its password, 8 characters or more.
 * @returns What became of it.
 *
 * @example
 * ```ts
 * await account_create('jack.bivowac', 'jack@example.org', password);
 * ```
 */
export async function account_create(username: string, email: string, password: string): Promise<AdminOutcome> {
  const made: AdminOutcome = await adminCall_send({ root: 'api', path: 'users/', method: 'POST', fields: { username, email, password } });
  if (made.ok) groupMembershipRevision_advance();
  return made;
}

/**
 * Sets an account's email and password: CUBE takes the two together, and
 * only from the account itself or the one named `chris`.
 *
 * @param id - The account's id.
 * @param email - Its email address.
 * @param password - Its password.
 * @returns What became of it.
 *
 * @example
 * ```ts
 * await account_credentialsSet(9, 'jack@example.org', password);
 * ```
 */
export async function account_credentialsSet(id: number, email: string, password: string): Promise<AdminOutcome> {
  return adminCall_send({ root: 'api', path: `users/${String(id)}/`, method: 'PUT', fields: { email, password } });
}
