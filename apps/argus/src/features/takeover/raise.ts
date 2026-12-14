/**
 * @file The door: the page's own control that asks the person's password to
 * raise a READ session to MANAGE, for a line they pressed here. Its words are
 * the page's, never a session's; it is drawn only for the question the page
 * marked as its own (`AskAbout.raise`), on every surface that can be asked:
 * the VM controller, the script screen, the TD controller, the transcript. A
 * hidden question from the session, whatever it says, is never drawn so.
 *
 * A session whose door is local (tug's: the person at the browser is the
 * account the session runs as; docs/tug.adoc) is raised by a confirmation,
 * not a password: the same door, with no field, YES · MANAGE and CANCEL.
 * How the page's door raises is the session's word at attach (`raiseBy_set`).
 *
 * Key components:
 * - raiseBy_set, raiseBy_get: how this page's door raises (password or confirmation).
 * - raiseTitle_derive: the door's title for a line.
 * - RAISE_PROSE, RAISE_CONFIRM_PROSE, raiseProse_get: what the door says of itself.
 * - raiseBar_make: the door as a bar, a field wide enough, CONTINUE and CANCEL; or YES · MANAGE and CANCEL.
 *
 * Typical usage:
 * ```ts
 * if (ask.about.raise !== null) return raiseBar_make(ask.about.raise, ask.answer, voice.pill, answer_log);
 * ```
 *
 * Dependencies: the engine's line reader and acting verbs (`@fnndsc/menu`), the element maker.
 *
 * @module
 */
import { line_split, stratusActingVerb_find } from '@fnndsc/menu';

import { el } from './el.js';

/** What the door says of itself: the page's words, the same on every surface. */
export const RAISE_PROSE: string = 'This session can only read. Your password lets it act until you leave: it is checked where you logged in, sent once, and kept nowhere.';

/** What the local door says of itself: no password is asked, so the YES is the act. */
export const RAISE_CONFIRM_PROSE: string = 'This session can only read. MANAGE lets it change the cloud and bill until you leave. You are this machine\'s own user, so no password is asked: YES is the act.';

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
 * if (raiseBy_get() === 'confirm') return RAISE_CONFIRM_PROSE;
 * ```
 */
export function raiseBy_get(): RaiseBy {
  return raiseBy;
}

/**
 * What this page's door says of itself.
 *
 * @returns The password door's words, or the local door's.
 *
 * @example
 * ```ts
 * el('span', 'tdc-prose', raiseProse_get());
 * ```
 */
export function raiseProse_get(): string {
  return raiseBy === 'confirm' ? RAISE_CONFIRM_PROSE : RAISE_PROSE;
}

/**
 * The door's title for the line it raises for.
 *
 * @param line - The line pressed.
 * @returns `YOUR PASSWORD, TO VM BUILD STORE`.
 *
 * @example
 * ```ts
 * raiseTitle_derive('vm build store');             // 'YOUR PASSWORD, TO VM BUILD STORE'
 * raiseTitle_derive('chris user add bob --on x');  // 'YOUR PASSWORD, TO CHRIS USER ADD BOB'
 * ```
 */
export function raiseTitle_derive(line: string): string {
  const words: string[] = line_split(line.trim()) ?? [];
  const verb: string = stratusActingVerb_find(line) ?? words.slice(0, 2).join(' ');
  const subject: string = words.slice(verb.split(' ').length).find((word: string): boolean => !word.startsWith('-')) ?? '';
  return `${raiseBy === 'confirm' ? 'MANAGE' : 'YOUR PASSWORD'}, TO ${verb.toUpperCase()} ${subject.toUpperCase()}`.trim();
}

/**
 * The local door's bar: its title and prose, YES · MANAGE in the billing tone, and CANCEL.
 *
 * @param line - The line it raises for.
 * @param answer - Answers the question: the confirmation word, or `''` for CANCEL.
 * @param pillSay - Says the pill pressed.
 * @param answerLog - Keeps the answer as the log keeps it.
 * @returns The bar.
 */
function confirmBar_make(line: string, answer: (value: string) => void, pillSay: (label: string) => void, answerLog: (text: string) => void): HTMLElement {
  const bar: HTMLElement = el('div', 'errand-bar ss-errand vm-raise');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Raise this session to MANAGE');
  const words: HTMLElement = el('div', 'vm-raise-words');
  words.append(el('span', 'vm-raise-title', raiseTitle_derive(line)), el('span', 'tdc-prose', RAISE_CONFIRM_PROSE));
  const go: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-bill errand-commit vm-raise-go', 'YES · MANAGE');
  go.type = 'button';
  const cancel: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet ss-errand-stop', 'CANCEL');
  cancel.type = 'button';
  go.addEventListener('click', (): void => { pillSay('YES · MANAGE'); answerLog('y'); answer(RAISE_CONFIRM_WORD); });
  cancel.addEventListener('click', (): void => { pillSay('CANCEL'); answerLog('(declined)'); answer(''); });
  const row: HTMLElement = el('div', 'vm-raise-row');
  row.append(go, cancel);
  bar.append(words, row);
  queueMicrotask((): void => { go.focus(); });
  return bar;
}

/**
 * The door as a bar: its title and prose, a password field wide enough to
 * type in, CONTINUE and CANCEL. The field is emptied as it is read. At a
 * local door, the confirmation bar instead (no field).
 *
 * @param line - The line it raises for.
 * @param answer - Answers the question: the password, or `''` for CANCEL.
 * @param pillSay - Says the pill pressed.
 * @param answerLog - Keeps the answer as the log keeps it (`(hidden)`, `(declined)`).
 * @returns The bar.
 *
 * @example
 * ```ts
 * body.prepend(raiseBar_make('vm build store', ask.answer, voice.pill, (text: string): void => { log_add(text, 'answer'); }));
 * ```
 */
export function raiseBar_make(line: string, answer: (value: string) => void, pillSay: (label: string) => void, answerLog: (text: string) => void): HTMLElement {
  if (raiseBy === 'confirm') return confirmBar_make(line, answer, pillSay, answerLog);
  const bar: HTMLElement = el('div', 'errand-bar ss-errand vm-raise');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Your password, to act');
  const words: HTMLElement = el('div', 'vm-raise-words');
  words.append(el('span', 'vm-raise-title', raiseTitle_derive(line)), el('span', 'tdc-prose', RAISE_PROSE));
  const field: HTMLInputElement = el('input', 'vm-raise-input ss-errand-input');
  field.id = 'ss-errand-input';
  field.type = 'password';
  field.autocomplete = 'current-password';
  field.spellcheck = false;
  field.placeholder = 'your password';
  field.setAttribute('aria-label', 'Your password');
  const go: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-plain errand-commit vm-raise-go', 'CONTINUE');
  go.type = 'button';
  const cancel: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet ss-errand-stop', 'CANCEL');
  cancel.type = 'button';
  const password_commit = (): void => { const value: string = field.value; field.value = ''; pillSay('CONTINUE'); answerLog('(hidden)'); answer(value); };
  go.addEventListener('click', password_commit);
  field.addEventListener('keydown', (event: KeyboardEvent): void => { if (event.key === 'Enter') password_commit(); });
  cancel.addEventListener('click', (): void => { field.value = ''; pillSay('CANCEL'); answerLog('(declined)'); answer(''); });
  const row: HTMLElement = el('div', 'vm-raise-row');
  row.append(field, go, cancel);
  bar.append(words, row);
  queueMicrotask((): void => { field.focus(); });
  return bar;
}
