/**
 * @file `--yes`: a line that answers its own yes/no questions beforehand, so
 * a script plays with nobody at the keyboard.
 *
 * A verb that asks declares {@link YES_OPTION}. The line's parse runs its
 * handler in this scope, and `repl_confirm` reads it: the question is printed
 * with its answer and nobody is asked. A verb that does not declare it
 * refuses `--yes` as any unknown option, which is how a teardown stays asked.
 *
 * Key components:
 * - `YES_OPTION`: the option, for a grammar.
 * - `yesAnswer_run`: the scope a line's handler runs in.
 * - `yesAnswer_isGiven`: whether the line running now said it.
 *
 * Typical usage:
 * ```ts
 * const grammar = { options: { yes: YES_OPTION } } as const satisfies CommandGrammar;
 * ```
 *
 * Dependencies: none.
 *
 * @module
 */

import { AsyncLocalStorage } from 'node:async_hooks';

/** The option a verb that asks a yes/no takes, to be answered yes: its property is `yes`. */
export const YES_OPTION = { short: 'y', long: 'yes', summary: 'Answer yes to its questions, which are printed; a password or a name typed back is still asked' } as const;

/** Whether the line running now said `--yes`. */
const yesScope: AsyncLocalStorage<boolean> = new AsyncLocalStorage<boolean>();

/**
 * Runs a line's work with its yes/no questions answered yes, or not: a line
 * run inside another answers for itself alone.
 *
 * @param given - Whether the line said `--yes`.
 * @param operation - The line's work.
 * @returns What the work returns.
 *
 * @example
 * ```ts
 * await yesAnswer_run(true, () => repl_confirm('Build store? [y/N]')); // true, the question printed
 * ```
 */
export function yesAnswer_run<T>(given: boolean, operation: () => Promise<T>): Promise<T> {
  return yesScope.run(given, operation);
}

/**
 * Whether the line running now said `--yes`.
 *
 * @returns True when it did.
 *
 * @example
 * ```ts
 * if (yesAnswer_isGiven()) return true;
 * ```
 */
export function yesAnswer_isGiven(): boolean {
  return yesScope.getStore() === true;
}
