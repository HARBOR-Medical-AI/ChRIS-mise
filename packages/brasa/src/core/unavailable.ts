/**
 * @file A function that has a name here and cannot be had here: the command
 * exists, says what is missing and what to do meanwhile, and exits with a
 * status of its own, so that a script tells it from a failure.
 *
 * Key components:
 * - Unavailable: what is missing, and what to do; a subcommand declares it.
 * - unavailable_answer: the refusal.
 * - EXIT_UNAVAILABLE: its exit status.
 *
 * Typical usage:
 * ```ts
 * rename: { summary: 'Rename a group', unavailable: { missing: 'CUBE has no call to rename a group', meanwhile: "Use CUBE's admin page." } },
 * ```
 *
 * Dependencies: the line's exit status.
 *
 * @module
 */
import { envelope_error, type CommandEnvelope } from '@fnndsc/menu';
import chalk from 'chalk';

import { exitCode_set } from './handlerRun.js';

/** The exit status of a function that is not to be had here, whatever the command: `EX_UNAVAILABLE` of `sysexits.h`. */
export const EXIT_UNAVAILABLE: number = 69;

/**
 * Why a function is not to be had, and what to do meanwhile.
 *
 * @example
 * ```ts
 * const why: Unavailable = { missing: 'CUBE has no call to rename a group', meanwhile: "Use CUBE's admin page." };
 * ```
 */
export interface Unavailable {
  /** What is missing and whose it is, in words that close a line. */
  readonly missing: string;
  /** What to do until then, as a sentence. */
  readonly meanwhile: string;
}

/**
 * Answers a line whose function is not to be had here.
 *
 * @param line - The command, as typed (`group rename`).
 * @param why - What is missing, and what to do.
 * @returns The refusal; the line exits 69.
 *
 * @example
 * ```ts
 * return unavailable_answer('group rename', { missing: 'CUBE has no call to rename a group', meanwhile: "Use CUBE's admin page." });
 * ```
 */
export function unavailable_answer(line: string, why: Unavailable): CommandEnvelope {
  exitCode_set(EXIT_UNAVAILABLE);
  return envelope_error('', undefined, `${chalk.red(`${line}: not available: ${why.missing}.`)}\n${why.meanwhile}\n`);
}
