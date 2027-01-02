/**
 * @file `compute add`, `compute remove`: the compute
 * resources themselves, as an administrator registers and removes them.
 *
 * Key components:
 * - computeAdd_run, computeRemove_run.
 *
 * Typical usage:
 * ```ts
 * return computeAdd_run({ name: 'cluster', url: 'http://192.0.2.7:30005/api/v1/' });
 * ```
 *
 * Dependencies: salsa's compute operations; the surface, for pfcon's password.
 *
 * @module
 */
import { computeResources_getAll, type AdminOutcome, type ComputeResource } from '@fnndsc/cumin';
import { errorStack, type Result } from '@fnndsc/fond';
import { envelope_ok, type CommandEnvelope } from '@fnndsc/menu';
import { computeResource_create, computeResource_delete, type ComputeEntry } from '@fnndsc/salsa';
import chalk from 'chalk';

import { repl_question, repl_questionHidden } from '../../core/question.js';
import { surface_get } from '../../core/surface.js';
import { adminFailure_answer, adminRefusal_answer, removal_agreed } from './adminAnswer.js';

/** A compute resource as the line gives it: who signs in to its pfcon may be left to be asked, and the password always is. */
export type ComputeAsked = Omit<ComputeEntry, 'user' | 'password'> & {
  /** The account on its pfcon. */
  readonly user?: string;
};

/**
 * `compute add <name> <url>`: registers a compute resource.
 *
 * @param asked - The resource, as the line gives it.
 * @returns What was registered, or why not.
 *
 * @example
 * ```ts
 * await computeAdd_run({ name: 'cluster', url: 'http://192.0.2.7:30005/api/v1/', user: 'pfcon' });
 * ```
 */
export async function computeAdd_run(asked: ComputeAsked): Promise<CommandEnvelope> {
  if (!surface_get().capabilities.hiddenInput) return adminRefusal_answer('compute add', "this surface cannot ask for pfcon's password without showing it");
  const user: string = asked.user ?? await repl_question(`The account CUBE signs in to ${asked.name}'s pfcon with: `);
  const password: string = await repl_questionHidden(`The password of ${user} on that pfcon: `);
  const made: AdminOutcome = await computeResource_create({ ...asked, user, password });
  if (!made.ok) return adminFailure_answer('compute add', [asked.name, asked.url], made);
  return envelope_ok(`${chalk.green(`Registered the compute resource ${asked.name} (${String(made.fields['id'])}).`)} No plugin runs on it until it is registered there too.\n`);
}

/**
 * `compute remove <compute>`: removes a compute resource, once agreed.
 *
 * @param reference - Its name or id.
 * @returns What was removed, or why not.
 *
 * @example
 * ```ts
 * await computeRemove_run('cluster');
 * ```
 */
export async function computeRemove_run(reference: string): Promise<CommandEnvelope> {
  const listed: Result<ComputeResource[]> = await computeResources_getAll();
  if (!listed.ok) return adminRefusal_answer('compute remove', errorStack.stack_pop()?.message ?? 'the compute resources could not be read');
  const found: ComputeResource | undefined = listed.value.find((resource: ComputeResource): boolean => resource.name === reference || String(resource.id) === reference);
  if (found === undefined) return adminRefusal_answer('compute remove', `no compute resource named '${reference}'`);
  const question: string = `Remove the compute resource ${found.name} (${String(found.id)})? Jobs still running there can no longer be followed, and finished ones no longer say where they ran.`;
  if (!await removal_agreed(question, { compute: found.name })) return envelope_ok(`Kept ${found.name}.\n`);
  const gone: AdminOutcome = await computeResource_delete(found.id);
  return gone.ok ? envelope_ok(`${chalk.green(`Removed the compute resource ${found.name} (${String(found.id)}).`)}\n`) : adminFailure_answer('compute remove', [reference], gone);
}
