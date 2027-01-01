/**
 * @file What the script screen says in words beside a line: that a copy was
 * saved, why a line was refused, that a step's task runs now, what a step's
 * state means, and the body of a line that has no form of its own.
 *
 * Key components:
 * - `savedNote_make`, `refusalNote_make`, `runningNote_make`: the notes; `note_place` puts one at the head of a seat.
 * - `stepState_words`: what a step's state means, as a sentence.
 * - `otherLine_make`: a line with no form, as it will run.
 *
 * Typical usage:
 * ```ts
 * note_place(this.parts.body, refusalNote_make(refused));
 * ```
 *
 * Dependencies: the seats' rows (`rows.ts`) and the VM seat (`vmSeat.ts`); nothing is read or sent from here.
 */
import type { LineState, VmStatusRow } from '@fnndsc/menu';

import type { LineRefusal } from './hooks.js';
import { words_split, type ScriptLine, type ScriptStep } from './model.js';
import type { LineRows } from './rows.js';
import type { VmSeat } from './vmSeat.js';
import { el } from '../takeover/el.js';
import { pairs_make } from '../takeover/sections.js';

/**
 * A copy SAVE wrote.
 *
 * @example
 * ```ts
 * const saved: SavedCopy = { path: '/scripts/mine/hub.mise', at: '2027-01-01T10:00:00Z' };
 * ```
 */
export interface SavedCopy {
  /** Where it was written. */
  readonly path: string;
  /** When, ISO. */
  readonly at: string;
}

/** What each state of a line means. */
const STATE_MEANINGS: Readonly<Record<LineState, string>> = {
  'not yet': 'This line needs something an earlier step makes. Run that step first.',
  ready: 'Everything this line needs is in place. It can run now.',
  done: 'Done. Running it again would change nothing.',
  changed: 'Something changed since this line last ran. Running it again shows the plan and price, and asks before anything is made.',
};

/**
 * Puts a note at the head of a seat's first section, beside what it is about.
 *
 * @param body - The screen's body.
 * @param note - The note.
 *
 * @example
 * ```ts
 * note_place(body, savedNote_make(saved));
 * ```
 */
export function note_place(body: HTMLElement, note: HTMLElement): void {
  const first: Element | null = body.querySelector('section');
  if (first === null) body.prepend(note);
  else first.insertBefore(note, first.children[1] ?? null);
}

/**
 * SAVE's receipt: the copy written, where and when.
 *
 * @param saved - The copy.
 * @returns The note.
 *
 * @example
 * ```ts
 * savedNote_make({ path: '/scripts/mine/hub.mise', at: '2027-01-01T10:00:00Z' });
 * ```
 */
export function savedNote_make(saved: SavedCopy): HTMLElement {
  const note: HTMLElement = el('div', 'tdc-note tdc-note-found ss-note-saved');
  note.append(el('span', 'tdc-note-title', `SAVED · ${saved.at.slice(11, 16)}`), el('span', 'tdc-prose', `Saved to ${saved.path}, your working copy on this host, and opened from there. Nothing was built or billed.`)); // alive-exempt: a finished act's time, not a clock running
  return note;
}

/**
 * The last refusal: answered no, or refused with its reason.
 *
 * @param refused - The refusal.
 * @returns The note.
 *
 * @example
 * ```ts
 * note_place(body, refusalNote_make(refused));
 * ```
 */
export function refusalNote_make(refused: LineRefusal): HTMLElement {
  const note: HTMLElement = el('div', `tdc-note ${refused.declined ? 'tdc-note-found' : 'tdc-note-refused'} ss-note-refusal`);
  const time: string = refused.at.slice(11, 16); // alive-exempt: a finished act's time, not a clock running
  if (refused.declined) note.append(el('span', 'tdc-note-title', `DECLINED · ${time}`), el('span', 'tdc-prose', 'You answered no. The line stopped and nothing was made or changed.'), el('span', 'tdc-prose tdc-quiet', refused.line));
  else note.append(el('span', 'tdc-note-title', `REFUSED · ${time}`), el('span', 'tdc-prose', refused.why), el('span', 'tdc-prose tdc-quiet', `${refused.line}: nothing was changed`));
  return note;
}

/**
 * The note a step wears while its task runs.
 *
 * @param task - The task.
 * @returns The note.
 *
 * @example
 * ```ts
 * side.append(runningNote_make('job-12'));
 * ```
 */
export function runningNote_make(task: string): HTMLElement {
  const note: HTMLElement = el('div', 'tdc-note ss-note-running');
  note.append(el('span', 'tdc-note-title', 'RUNNING NOW'), pairs_make([['TASK', task]]), el('span', 'tdc-prose', 'This line runs as a background task. LEAVE or STOP FOLLOWING frees the console and the task keeps running. Reopen the script, or press FOLLOW in the header, to follow it again.'));
  return note;
}

/**
 * What a step's state means, as a sentence.
 *
 * @param step - The step.
 * @param runs - Whether it runs now.
 * @param missing - The settings still to be given.
 * @returns The sentence.
 *
 * @example
 * ```ts
 * stepState_words(step, false, ['NAME']); // 'Not read yet. Fill in NAME on SETTINGS first.'
 * ```
 */
export function stepState_words(step: ScriptStep, runs: boolean, missing: ReadonlyArray<string>): string {
  if (runs) return 'This line is running now.';
  if (missing.length > 0) return `Not read yet. Fill in ${missing.join(' and ')} on SETTINGS first.`;
  if (step.state === null) return 'This line has no state to show. It runs each time the script does.';
  const declares: boolean = step.kind === 'net new' || step.kind === 'vm new';
  return declares && step.state === 'changed' ? 'This line differs from what is saved. DECLARE saves it as shown; BUILD shows the plan and asks before anything is made.' : STATE_MEANINGS[step.state];
}

/**
 * The body of a line that has no form: the line as it will run, its RUN, and
 * what it does where the screen knows (a VM's teardown, a VM's lock).
 *
 * @param step - The step.
 * @param rows - The seats' rows.
 * @param vmSeat - The VM seat, for what stands of a VM.
 * @returns The body's parts.
 *
 * @example
 * ```ts
 * body.append(...otherLine_make(step, this.rows, this.vmSeat));
 * ```
 */
export function otherLine_make(step: ScriptStep, rows: LineRows, vmSeat: VmSeat): HTMLElement[] {
  const line: ScriptLine = step.lines[0] as ScriptLine;
  // A line with no form parses its verb as one word: a VM's teardown line is read by its words.
  const words: string[] = words_split(line.text);
  // loop: ss-line-run
  const parts: HTMLElement[] = [rows.lineBoxNumbered_make(line), rows.runRow_make(step, line)];
  const vm: string | undefined = words[0] === 'vm' ? words[2] : undefined;
  // A VM's teardown line says what it would undo and what it stops billing, as its VM NEW seat does.
  if (words[1] === 'teardown' && vm !== undefined) {
    const row: VmStatusRow | null = vmSeat.vmsSeen.get(vm) ?? null;
    const machineStands: boolean = row === null || (row.stands != null ? row.stands.vcpu !== null : row.state === 'built');
    // loop: ss-vm-teardown
    return [...parts, vmSeat.vmGoes_make(vm, machineStands, row === null || row.state !== 'gone')];
  }
  // A VM's lock line says what it writes: the lock, kept in the tenancy; nothing is removed, and the teardown after it asks.
  if (words[1] === 'protect' && vm !== undefined) {
    // loop: ss-vm-protect
    return [...parts, el('p', 'tdc-prose', words[3] === 'off' ? `Removes protection from ${vm}. Nothing is torn down; a later teardown still asks first and shows what goes and what still bills.` : `Protects ${vm}: teardown is blocked until you unprotect it (\`vm protect ${vm} off\`). Nothing else changes.`)];
  }
  // loop: ss-line-run
  return [...parts, el('p', 'tdc-prose tdc-quiet', 'This command has no form here; the line runs as written. If it normally asks before acting, it asks here too. Its output appears in THE STEP\'S OUTPUT.')];
}
