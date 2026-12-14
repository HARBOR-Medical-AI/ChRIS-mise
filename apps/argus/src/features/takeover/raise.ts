/**
 * @file The door: the page's own control that switches a READ session to
 * MANAGE, for a line pressed here. Its words are the page's, never a
 * session's; it is drawn only for the question the page marked as its own
 * (`AskAbout.raise`), on every surface that can be asked: the VM controller,
 * the script screen, the TD controller, the transcript. A hidden question
 * from the session, whatever it says, is never drawn so.
 *
 * One builder for both doors. It says THIS NEEDS MANAGE MODE, then that the
 * line changes the cloud and can bill while READ only looks, then how to
 * switch. At a porter that is the person's ChRIS password, in a field; at
 * tug's local door (docs/tug.adoc) the person started tug on this machine,
 * so no password is needed and there is no field. SWITCH TO MANAGE and
 * CANCEL either way. How the page's door raises is the session's word at
 * attach (`raiseBy_set`).
 *
 * Key components:
 * - raiseBy_set, raiseBy_get: how this page's door raises (password or confirmation).
 * - RAISE_TITLE, raiseNeed_say, raiseHow_say: the door's three lines.
 * - raiseWords_make: the three lines as elements, the line in code style.
 * - raiseBar_make: the door as a bar: the three lines, the field at a password door, SWITCH TO MANAGE and CANCEL.
 *
 * Typical usage:
 * ```ts
 * if (ask.about.raise !== null) return raiseBar_make(ask.about.raise, ask.answer, voice.pill, answer_log);
 * ```
 *
 * Dependencies: the element maker.
 *
 * @module
 */
import { el } from './el.js';

/** The door's title, the same at every door. */
export const RAISE_TITLE: string = 'THIS NEEDS MANAGE MODE';

/** What follows the line on the door's first line: what it does, and what READ is. */
export const RAISE_NEED: string = 'changes the cloud and can bill. This session is in READ mode, which only looks.';

/** The password door's second line: how to switch. */
export const RAISE_PASSWORD_HOW: string = 'Enter your ChRIS password to switch to MANAGE until you leave.';

/** The local door's second line: how to switch, and why no password is asked. */
export const RAISE_CONFIRM_HOW: string = 'Switch to MANAGE until you leave? No password is needed: you started tug on this machine.';

/** The door's commit, the same at every door. */
export const RAISE_GO: string = 'SWITCH TO MANAGE';

/** What a confirmation sends: the word a local door takes (calypso's `ELEVATION_CONFIRM_WORD`). */
export const RAISE_CONFIRM_WORD: string = 'yes';

/** How a page's door raises its session: the person's password, or their confirmation at a local door. */
export type RaiseBy = 'password' | 'confirm';

/** How this page's door raises: the session's word at attach; a password until it says. */
let raiseBy: RaiseBy = 'password';

/**
 * Takes how this page's door raises, as the session said at attach.
 *
 * @param by - `password` (a CUBE's door) or `confirm` (the local door).
 *
 * @example
 * ```ts
 * raiseBy_set(attach.elevationBy ?? 'password');
 * ```
 */
export function raiseBy_set(by: RaiseBy): void {
  raiseBy = by;
}

/**
 * How this page's door raises.
 *
 * @returns `password` or `confirm`.
 *
 * @example
 * ```ts
 * if (raiseBy_get() === 'confirm') return RAISE_CONFIRM_HOW;
 * ```
 */
export function raiseBy_get(): RaiseBy {
  return raiseBy;
}

/**
 * The door's first line, as text: the line, what it does, and what READ is.
 *
 * @param line - The line pressed.
 * @returns `vm build store changes the cloud and can bill. This session is in READ mode, which only looks.`
 *
 * @example
 * ```ts
 * raiseNeed_say('vm build store');
 * ```
 */
export function raiseNeed_say(line: string): string {
  return `${line.trim()} ${RAISE_NEED}`;
}

/**
 * The door's second line: how to switch at this page's door.
 *
 * @returns The password door's words, or the local door's.
 *
 * @example
 * ```ts
 * raiseHow_say(); // 'Enter your ChRIS password to switch to MANAGE until you leave.'
 * ```
 */
export function raiseHow_say(): string {
  return raiseBy === 'confirm' ? RAISE_CONFIRM_HOW : RAISE_PASSWORD_HOW;
}

/**
 * The door's three lines as elements: the title, the line (in code style) with what it does, and how to switch.
 *
 * @param line - The line pressed.
 * @param proseClass - The class the two prose lines wear on this surface.
 * @returns The lines, in one block.
 *
 * @example
 * ```ts
 * bar.append(raiseWords_make('vm build store', 'tdc-prose'));
 * ```
 */
export function raiseWords_make(line: string, proseClass: string = 'tdc-prose'): HTMLElement {
  const words: HTMLElement = el('div', 'vm-raise-words');
  const need: HTMLElement = el('span', `${proseClass} vm-raise-need`);
  need.append(el('code', 'vm-raise-line', line.trim()), ` ${RAISE_NEED}`);
  words.append(el('span', 'vm-raise-title', RAISE_TITLE), need, el('span', `${proseClass} vm-raise-how`, raiseHow_say()));
  return words;
}

/**
 * The door as a bar: its three lines, a password field wide enough to type in
 * at a password door (emptied as it is read), SWITCH TO MANAGE and CANCEL.
 *
 * @param line - The line it raises for.
 * @param answer - Answers the question: the password (or, at a local door, the confirmation word), or `''` for CANCEL.
 * @param pillSay - Says the pill pressed.
 * @param answerLog - Keeps the answer as the log keeps it (`(hidden)`, `y`, `(declined)`).
 * @returns The bar.
 *
 * @example
 * ```ts
 * body.prepend(raiseBar_make('vm build store', ask.answer, voice.pill, (text: string): void => { log_add(text, 'answer'); }));
 * ```
 */
export function raiseBar_make(line: string, answer: (value: string) => void, pillSay: (label: string) => void, answerLog: (text: string) => void): HTMLElement {
  const confirming: boolean = raiseBy === 'confirm';
  const bar: HTMLElement = el('div', 'errand-bar ss-errand vm-raise');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', RAISE_TITLE);
  const field: HTMLInputElement | null = confirming ? null : el('input', 'vm-raise-input ss-errand-input');
  if (field !== null) {
    field.id = 'ss-errand-input';
    field.type = 'password';
    field.autocomplete = 'current-password';
    field.spellcheck = false;
    field.placeholder = 'your ChRIS password';
    field.setAttribute('aria-label', 'Your ChRIS password');
  }
  const go: HTMLButtonElement = el('button', `tdc-pill ${confirming ? 'tdc-pill-bill' : 'tdc-pill-plain'} errand-commit vm-raise-go`, RAISE_GO);
  go.type = 'button';
  const cancel: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet ss-errand-stop', 'CANCEL');
  cancel.type = 'button';
  const switch_commit = (): void => {
    const value: string = field === null ? RAISE_CONFIRM_WORD : field.value;
    if (field !== null) field.value = '';
    pillSay(RAISE_GO);
    answerLog(field === null ? 'y' : '(hidden)');
    answer(value);
  };
  go.addEventListener('click', switch_commit);
  field?.addEventListener('keydown', (event: KeyboardEvent): void => { if (event.key === 'Enter') switch_commit(); });
  cancel.addEventListener('click', (): void => { if (field !== null) field.value = ''; pillSay('CANCEL'); answerLog('(declined)'); answer(''); });
  const row: HTMLElement = el('div', 'vm-raise-row');
  row.append(...(field === null ? [] : [field]), go, cancel);
  bar.append(raiseWords_make(line), row);
  queueMicrotask((): void => { (field ?? go).focus(); });
  return bar;
}
