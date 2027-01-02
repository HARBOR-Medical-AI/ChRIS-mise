/**
 * @file How an administration command says that it did not do what was
 * asked: this CUBE cannot, you may not, or it was tried and failed.
 *
 * The three are kept apart because a script acts on them differently. A
 * function that CUBE has no call for exits 69 (`core/unavailable`), the same
 * for every command; anything tried that failed exits 1.
 *
 * Key components:
 * - adminFailure_answer: CUBE refused, or did not answer.
 * - removal_agreed: the question a removal asks first.
 *
 * Typical usage:
 * ```ts
 * const gone: AdminOutcome = await group_delete(7);
 * if (!gone.ok) return adminFailure_answer('group remove', ['readers'], gone);
 * ```
 *
 * Dependencies: the line's exit status, the session's questions, and sudo's hint.
 *
 * @module
 */
import type { AdminOutcome } from '@fnndsc/cumin';
import { envelope_error, type CommandEnvelope } from '@fnndsc/menu';
import chalk from 'chalk';

import { authorizationFailure_is, sudoHint_build } from '../../core/elevation.js';
import { exitCode_set } from '../../core/handlerRun.js';
import { repl_confirm } from '../../core/question.js';
import { unavailable_answer } from '../../core/unavailable.js';

/** The HTTP status CUBE gives a call it does not take. */
const HTTP_NOT_ALLOWED: number = 405;

/**
 * Answers a command that refused or failed, in its own words.
 *
 * @param line - The command, as typed.
 * @param reason - Why.
 * @returns The refusal; the line exits 1.
 *
 * @example
 * ```ts
 * return adminRefusal_answer('user passwd', 'the two passwords do not match; nothing was changed');
 * ```
 */
export function adminRefusal_answer(line: string, reason: string): CommandEnvelope {
  exitCode_set(1);
  return envelope_error('', undefined, `${chalk.red(`${line}: ${reason}`)}\n`);
}

/**
 * Answers a command CUBE refused, or that had no answer: with the line to
 * run as the administrator where that is what was missing.
 *
 * @param line - The command, as typed.
 * @param operands - What it was given, for the line to run again.
 * @param outcome - What became of the call.
 * @returns The failure; the line exits 1, or 69 for a call this CUBE does not take.
 *
 * @example
 * ```ts
 * return adminFailure_answer('group add', ['readers'], outcome);
 * ```
 */
export function adminFailure_answer(line: string, operands: string[], outcome: Extract<AdminOutcome, { /** Not done. */ ok: false }>): CommandEnvelope {
  if (outcome.status === HTTP_NOT_ALLOWED) return unavailable_answer(line, { missing: 'this CUBE does not take the call', meanwhile: "Use CUBE's admin page." });
  const said: CommandEnvelope = adminRefusal_answer(line, outcome.reason);
  const needsAdministrator: boolean = outcome.status === 401 || outcome.status === 403 || authorizationFailure_is(outcome.reason);
  return needsAdministrator ? { ...said, renderedErr: `${said.renderedErr ?? ''}${sudoHint_build(line, operands)}` } : said;
}

/**
 * Asks before a removal, saying what goes with it.
 *
 * @param question - What is removed and what is lost, ending in `?`.
 * @param subject - What it is about, for a surface that shows it.
 * @returns True when the answer was yes.
 *
 * @example
 * ```ts
 * if (!await removal_agreed('Remove the group readers?', { group: 'readers' })) return envelope_ok('Kept.\n');
 * ```
 */
export async function removal_agreed(question: string, subject: Record<string, string>): Promise<boolean> {
  return repl_confirm(`${question} `, { purpose: 'admin.remove', subject });
}
