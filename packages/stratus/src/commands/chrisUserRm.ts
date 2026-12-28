/**
 * @file `chris user rm <name> [--on <target>] [--force]`: an account deleted
 * from a ChRIS this stratus deployed, on a VM or on a cluster (docs/stratus.adoc,
 * D16). CUBE's API deletes no account, so the account is deleted in CUBE's
 * container with CUBE's own user model (`chris/userRm.ts`). What CUBE holds
 * is read there first, read-only, and listed: what Django's delete would take
 * with the account. Then the operator is asked, unless `--force`; `--force`
 * skips only the question. The admin `chris`, a superuser, staff, a member of
 * CUBE's admin group and an account CUBE does not hold are refused, with or
 * without `--force`. It acts outside this host, so it needs MANAGE.
 *
 * Key components:
 * - chrisUserRm_run: the line.
 * - ChrisUserRmContext: what it reads of `chris`'s context.
 *
 * Typical usage:
 * ```ts
 * if (args.operands.action === 'rm') return await chrisUserRm_run(context, name, options, args.options.force);
 * ```
 *
 * Dependencies: the VMs' and the ChRIS's stores, the core's runner and
 * questions, and the job in `chris/userRm.ts`.
 */
import { repl_confirm, sink_dataLine } from '@fnndsc/brasa/core';
import { envelope_ok, LINE_DECLINED_MODEL_KIND, STRATUS_PROMPT_PURPOSES, USER_NAME, type CommandEnvelope } from '@fnndsc/menu';
import chalk from 'chalk';

import { job_runFollowed } from './build.js';
import { refusal_make as verbRefusal_make, userTarget_resolve, type Refused, type UserTarget, type UserTargetContext } from './chrisUserTarget.js';
import { chrisUserRmRun_make, CUBE_ADMIN, userDeleted_words, userHeld_lines, userRmRefusal_find, type UserHeld, type UserRmAnswer, type UserRmResult } from '../chris/userRm.js';
import { USER_JOBS } from '../chris/users.js';
import { tierRefusal_get } from '../tier.js';

/** What `chris user rm` reads of `chris`'s context. */
export type ChrisUserRmContext = UserTargetContext;

/** CUBE's answer, as a job handed it back. */
interface CubeAnswered {
  /** The answer. */
  readonly answer: UserRmAnswer;
}

/**
 * A refusal in `chris user rm`'s words.
 *
 * @param why - Why.
 * @returns The refusal.
 */
function refusal_make(why: string): Refused {
  return verbRefusal_make('chris user rm', why);
}

/**
 * Checks the line before CUBE is asked anything: the name, the admin, the
 * options, the ChRIS, and the session's tier.
 *
 * @param context - The session.
 * @param username - The account.
 * @param options - The options given, by flag.
 * @returns The target, or the refusal.
 */
function userRm_check(context: ChrisUserRmContext, username: string, options: ReadonlyMap<string, string>): UserTarget | Refused {
  if (!USER_NAME.test(username)) return refusal_make(`${username}: a user name is 4 to 32 letters, digits or . @ + - _, not beginning with - or @`);
  if (username === CUBE_ADMIN) return refusal_make(`${CUBE_ADMIN} is the admin; stratus deletes no admin account`);
  const stray: string | undefined = [...options.keys()].find((flag: string): boolean => flag !== '--on');
  if (stray !== undefined) return refusal_make(`${stray}: unknown option (--on, --force)`);
  const target = userTarget_resolve(context, 'chris user rm', options.get('--on'));
  if ('envelope' in target) return target;
  const refused: CommandEnvelope | null = tierRefusal_get('chris user rm');
  if (refused !== null) return { envelope: refused };
  return target;
}

/**
 * Runs the program in CUBE's container, as a job, and hands back its answer.
 *
 * @param target - The ChRIS.
 * @param username - The account.
 * @param mode - Read what it holds, or delete it.
 * @returns CUBE's answer, or why there is none.
 */
async function cube_ask(target: UserTarget, username: string, mode: 'read' | 'delete'): Promise<CubeAnswered | Refused> {
  const result: UserRmResult = {};
  const label: string = mode === 'read' ? `read what ${username} holds on the ChRIS ${target.where}` : `delete ${username} from the ChRIS ${target.where}`;
  const ran = await job_runFollowed(USER_JOBS.rm(target.name), label, chrisUserRmRun_make(target.where, { username, mode }, target.runner, result));
  if ('error' in ran) return refusal_make(ran.error);
  if (result.answer === undefined) return refusal_make(`${target.where}: CUBE gave no answer`);
  return { answer: result.answer };
}

/**
 * Why CUBE's answer ends the line before anything is deleted, or null when
 * it holds an account that may be deleted.
 *
 * @param target - The ChRIS.
 * @param username - The account.
 * @param answer - CUBE's answer.
 * @returns The refusal, or null.
 */
function answer_refuse(target: UserTarget, username: string, answer: UserRmAnswer): Refused | null {
  if (answer.kind === 'absent') return refusal_make(`${target.where}: no account ${username}; nothing deleted`);
  if (answer.kind === 'refused') return refusal_make(`${target.where}: ${username} is ${answer.why}; stratus deletes no admin account`);
  if (answer.kind !== 'held') return refusal_make(`${target.where}: CUBE answered ${answer.kind} to a read`);
  const why: string | null = userRmRefusal_find(username, answer.held);
  return why === null ? null : refusal_make(`${target.where}: ${username} is ${why}; stratus deletes no admin account`);
}

/**
 * The question, with what goes in counts, so a surface that shows only the question still says it.
 *
 * @param target - The ChRIS.
 * @param username - The account.
 * @param held - What it holds.
 * @returns The question.
 */
function question_words(target: UserTarget, username: string, held: UserHeld): string {
  const count_get = (label: string): number => held.counts[label] ?? 0;
  const gone: string = `${String(count_get('feeds.Feed'))} feeds, ${String(count_get('plugininstances.PluginInstance'))} plugin instances, ${String(count_get('core.ChrisFile'))} files`;
  return `chris user rm ${username}: deletes ${username} from the ChRIS at ${target.url}, on ${target.where}, and with it everything listed (${gone}); none of it can be recovered. A NO deletes nothing. Continue? [y/N]`;
}

/**
 * `chris user rm <name> [--on <target>] [--force]`.
 *
 * @param context - The session.
 * @param username - The account.
 * @param options - The options given, by flag.
 * @param force - `--force`: no question; every refusal still holds.
 * @returns The envelope.
 *
 * @example
 * ```ts
 * await chrisUserRm_run(context, 'jorge', new Map([['--on', 'store']]), false);
 * ```
 */
export async function chrisUserRm_run(context: ChrisUserRmContext, username: string, options: ReadonlyMap<string, string>, force: boolean): Promise<CommandEnvelope> {
  const target = userRm_check(context, username, options);
  if ('envelope' in target) return target.envelope;
  // What the account holds, read in CUBE before the question (AEGIS a-change-is-a-loop, clauses 1 and 2).
  const read = await cube_ask(target, username, 'read');
  if ('envelope' in read) return read.envelope;
  const refused: Refused | null = answer_refuse(target, username, read.answer);
  if (refused !== null || read.answer.kind !== 'held') return (refused ?? refusal_make('nothing read')).envelope;
  const held: UserHeld = read.answer.held;
  sink_dataLine(`chris user rm ${username}: on the ChRIS at ${target.url}, on ${target.where}, deleting ${username} also deletes:`);
  for (const line of userHeld_lines(held)) sink_dataLine(line);
  const line: string = `chris user rm ${username}${options.has('--on') ? ` --on ${options.get('--on') ?? ''}` : ''}`;
  if (!force && !await repl_confirm(question_words(target, username, held), { purpose: STRATUS_PROMPT_PURPOSES.chrisUserRemove, subject: { chris: target.name, account: username } })) {
    return envelope_ok(`${chalk.gray(`stopped before ${username} was deleted; nothing changed on ${target.where}`)}\n`, { kind: LINE_DECLINED_MODEL_KIND, data: { line, kept: 'nothing deleted' } });
  }
  const done = await cube_ask(target, username, 'delete');
  if ('envelope' in done) return done.envelope;
  if (done.answer.kind !== 'deleted') return (answer_refuse(target, username, done.answer) ?? refusal_make(`${target.where}: CUBE answered ${done.answer.kind} to a delete`)).envelope;
  return envelope_ok(`${target.where}: ${username} deleted at ${target.url}: ${userDeleted_words(done.answer.counts)}\n`);
}
