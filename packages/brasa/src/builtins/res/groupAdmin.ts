/**
 * @file `group add`, `group remove`: the groups themselves,
 * as an administrator makes and removes them.
 *
 * Key components:
 * - groupAdd_run, groupRemove_run.
 *
 * Typical usage:
 * ```ts
 * return groupAdd_run('readers');
 * ```
 *
 * Dependencies: salsa's group operations.
 *
 * @module
 */
import type { AdminOutcome } from '@fnndsc/cumin';
import { envelope_ok, type CommandEnvelope } from '@fnndsc/menu';
import { CUBE_OWN_GROUPS, group_create, group_delete, groupMembers_getAll, groupReference_resolve, type GroupMember, type GroupMembershipResult, type GroupReferenceResult } from '@fnndsc/salsa';
import chalk from 'chalk';

import { adminFailure_answer, adminRefusal_answer, removal_agreed } from './adminAnswer.js';

/**
 * `group add <name>`: makes a group, with nobody in it.
 *
 * @param name - Its name.
 * @returns What was made, or why not.
 *
 * @example
 * ```ts
 * await groupAdd_run('readers');
 * ```
 */
export async function groupAdd_run(name: string): Promise<CommandEnvelope> {
  const made: AdminOutcome = await group_create(name);
  if (!made.ok) return adminFailure_answer('group add', [name], made);
  return envelope_ok(`${chalk.green(`Made the group ${name} (${String(made.fields['id'])}).`)} It has nobody in it: group adduser ${name} <user…>\n`);
}

/**
 * How many are in a group, in words for the question before its removal.
 *
 * @param id - The group.
 * @returns `Its 3 members keep their account`, without the count when they could not be read.
 */
async function members_say(id: number): Promise<string> {
  const members: GroupMembershipResult<GroupMember[]> = await groupMembers_getAll(id);
  if (!members.ok) return 'Its members keep their account';
  const count: number = members.value.length;
  if (count === 0) return 'It has no members';
  return count === 1 ? 'Its 1 member keeps their account' : `Its ${String(count)} members keep their account`;
}

/**
 * `group remove <group>`: removes a group, once agreed.
 *
 * @param reference - Its name or id.
 * @returns What was removed, or why not.
 *
 * @example
 * ```ts
 * await groupRemove_run('readers');
 * ```
 */
export async function groupRemove_run(reference: string): Promise<CommandEnvelope> {
  const found: GroupReferenceResult = await groupReference_resolve(reference);
  if (!found.ok) return adminRefusal_answer('group remove', found.error);
  const { id, name } = found.value;
  if (CUBE_OWN_GROUPS.includes(name)) return adminRefusal_answer('group remove', `CUBE puts every new account in ${name} and cannot make one without it; nothing was removed`);
  const question: string = `Remove the group ${name} (${String(id)})? ${await members_say(id)}. What was shared with the group is no longer shared.`;
  if (!await removal_agreed(question, { group: name })) return envelope_ok(`Kept ${name}.\n`);
  const gone: AdminOutcome = await group_delete(id);
  return gone.ok ? envelope_ok(`${chalk.green(`Removed the group ${name} (${String(id)}).`)}\n`) : adminFailure_answer('group remove', [reference], gone);
}
