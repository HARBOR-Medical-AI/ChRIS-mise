/**
 * @file The edits of the script screen (docs/stratus.adoc, D17; a-change-is-a-loop, clause 6d): the option fields over a line, what was typed into each in the edit session under way (a session begins whenever the script on the screen is replaced, and a field of an ended session changes nothing), the note that says a line is edited and not saved with SAVE beside it, and the kept edits laid back over a script. Built and held by the screen; reached through its face.
 *
 * Key components:
 * `ScriptEdits`: option fields, the edit session, the not-saved note, kept edits.
 *
 * Typical usage:
 * ```ts
 * const field: HTMLElement = this.edits.optionField_make(line, '--cidr', 'CIDR', '10.20.0.0/16');
 * ```
 *
 * Dependencies: the screen's face (`ScriptFace`).
 *
 * @module
 */
import type { ScriptFace } from './face.js';
import { lineOption_get, lineOption_set, workingCopy_derive, type ScriptLine, type ScriptStep } from './model.js';
import { el } from '../takeover/el.js';

/**
 * The script screen's edits: what is typed into each field in the edit session under way, and the note that says an edit is not saved.
 *
 * @example
 * ```ts
 * protected readonly edits: ScriptEdits = new ScriptEdits(this.face);
 * ```
 */
export class ScriptEdits {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: ScriptFace) {}

  /**
   * What was typed into each option field, as typed, during the edit
   * session now under way: a field drawn again is given it back while the
   * line still says it. Emptied when a session begins, so nothing typed
   * into one script, or before a write, is ever put into a later field.
   */
  private readonly typed: Map<string, string> = new Map<string, string>();

  /**
   * Which edit session is under way. One begins whenever the script on the
   * screen is replaced: opened, opened again, or read back after its edits
   * were written. A field belongs to the session it was drawn in, and what
   * is typed into a field of a session that has ended (its form still on
   * the screen while the next script is being read) changes nothing.
   */
  public editSession: number = 0;

  /**
   * Begins an edit session: the script on the screen is being replaced, so
   * the fields now drawn are of the session that ends here, and what was
   * typed into them is done with.
   *
   * @example
   * this.edits.editSession_begin();
   */
  public editSession_begin(): void {
    this.editSession += 1;
    this.typed.clear();
  }

  /**
   * A field over one of the line's options: typing rewrites the line.
   *
   * @param line - The line.
   * @param word - The option.
   * @param label - The field's label.
   * @param placeholder - A hint.
   * @returns The row.
   *
   * @example
   * ```ts
   * this.face.edits.optionField_make(line, '--compute', 'COMPUTE', `the pfcon resource's name (default ${name})`),
   * ```
   */
  public optionField_make(line: ScriptLine, word: string, label: string, placeholder: string): HTMLElement {
    const row: HTMLElement = el('div', 'tdc-name-row');
    const field: HTMLElement = el('label', 'tdc-pair-label', label);
    const input: HTMLInputElement = el('input', 'tdc-name-input');
    input.id = `ss-${word.slice(2)}-${line.number}`;
    field.setAttribute('for', input.id);
    // The line holds the option without the spaces around it, since everything that reads the line (RUN, SAVE,
    // the standing, a plan) reads it there. The field holds what was typed: if the seat is drawn again while
    // the hand is on its way to the next word, the field comes back as it was left, space and all, for as
    // long as what was typed is still what the line says.
    const held: string = lineOption_get(line.text, word) ?? '';
    const typed: string | undefined = this.typed.get(input.id);
    const session: number = this.editSession;
    input.value = typed !== undefined && typed.trim() === held ? typed : held;
    input.placeholder = placeholder;
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.disabled = this.face.busy !== null || this.face.reading !== null;
    input.addEventListener('input', (): void => {
      // A field left on the screen from a script since replaced, or drawn while the next one is being read:
      // its line is not, or is about to be no longer, the screen's, and what is typed into it is neither
      // kept nor counted as an edit of the script being read.
      if (session !== this.editSession || this.face.reading !== null) return;
      // The line takes the value without the spaces around it; the field keeps what was typed, so a space
      // typed on the way to the next word is still there for that word to follow.
      line.text = lineOption_set(line.text, word, input.value.trim());
      this.typed.set(input.id, input.value);
      this.face.edited = true;
      // SAVE, the difference against what stands and the line's state follow the hand, each where it stands:
      // the field is not drawn again.
      this.edit_redraw(line);
    });
    row.append(field, input);
    return row;
  }

  /**
   * Brings a seat up to date with an edit to one of its lines, where it
   * stands: the line as shown and its state, the column beside the form
   * (what stands, against the line as it now is, with the unsaved-edit
   * note, SAVE and the lines that differ), the header's chip, the receipt
   * of a SAVE the edit has outdated, and the note of kept edits. The form
   * under the hand is not drawn again, so the field being typed in keeps
   * its focus, its caret, its undo and whatever is being composed in it.
   *
   * @param line - The line that was edited.
   *
   * @example
   * line.text = lineOption_set(line.text, '--host', input.value.trim());
   * this.edit_redraw(line);
   */
  private edit_redraw(line: ScriptLine): void {
    const shown: Element | null = this.face.parts.body.querySelector(`.ss-line[data-line='${String(line.number)}']`);
    if (shown !== null) shown.replaceWith(this.face.rows.lineBoxNumbered_make(line));
    this.face.lineShown_redraw(line);
    // The column beside the form is made again whole, unless the hand is in it; then only its note is.
    const step: ScriptStep | undefined = this.face.steps.find((each: ScriptStep): boolean => each.key === this.face.view);
    const side: Element | null = this.face.parts.body.querySelector('.ss-col-side');
    if (step !== undefined && side !== null && !side.contains(document.activeElement)) side.replaceWith(this.face.side_make(step));
    else for (const slot of this.face.parts.body.querySelectorAll('.ss-edited-slot')) slot.replaceWith(this.editedSlot_make());
    // An edit ends SAVE's receipt: what was saved is no longer what the seat says.
    this.face.parts.body.querySelector('.ss-note-saved')?.remove();
    if (this.face.parts.body.querySelector('.ss-note-draft') === null) this.draft_place();
  }

  /**
   * What an unsaved edit says of itself, with SAVE: the lines that differ
   * from the copy as it was read, and the control that writes them.
   *
   * @returns The note, or null when nothing is edited or the screen offers no SAVE of its own.
   *
   * @example
   * const note: HTMLElement | null = this.editedNote_make();
   */
  private editedNote_make(): HTMLElement | null {
    if (!this.face.edited || !this.face.offerSave_is()) return null;
    const note: HTMLElement = el('div', 'tdc-note tdc-note-bill');
    note.append(el('span', 'tdc-note-title', 'EDITED · NOT SAVED'), el('span', 'tdc-prose', `A line was edited. Its pills run the line as shown. SAVE writes the whole script to ${workingCopy_derive(this.face.path)} (a copy on this host; nothing is built or billed) and opens it from there.`));
    // What changed, line by line, against the copy as it was read: the offer as a difference (a-change-is-a-loop, clause 2).
    const before: string[] = this.face.readText.split('\n').filter((line: string): boolean => line.trim() !== '' && !line.trim().startsWith('#'));
    const changed: Array<[string, string]> = this.face.lines.map((line: ScriptLine, index: number): [string, string] => [before[index] ?? '', line.text]).filter(([was, now]): boolean => was !== now).slice(0, 4);
    for (const [was, now] of changed) note.append(el('span', 'tdc-mono ss-edit-was', `− ${was === '' ? '(no line)' : was}`), el('span', 'tdc-mono ss-edit-now', `+ ${now}`));
    // loop: ss-save
    const save: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet', 'SAVE');
    save.type = 'button';
    save.title = `runs: touch --withContents=… ${workingCopy_derive(this.face.path)}`;
    save.disabled = this.face.busy !== null;
    save.addEventListener('click', (): void => { this.face.hooks.voice.pill('SAVE'); void this.face.save_send(); });
    const commands: HTMLElement = el('div', 'tdc-commands');
    commands.append(save);
    note.append(commands);
    return note;
  }

  /**
   * The place on a seat where the unsaved-edit note stands. It is there
   * whether or not anything is edited (hidden while nothing is), so that an
   * edit can fill it where it is, without the seat being drawn again.
   *
   * @returns The place, holding the note when there is one.
   *
   * @example
   * side.append(this.editedSlot_make());
   */
  public editedSlot_make(): HTMLElement {
    const slot: HTMLElement = el('div', 'ss-edited-slot');
    const note: HTMLElement | null = this.editedNote_make();
    if (note === null) slot.hidden = true; else slot.append(note);
    return slot;
  }

  /**
   * The edits kept from before the screen was left, said on every seat while they stand unsaved.
   *
   * @example
   * ```ts
   * this.edits.draft_place();
   * ```
   */
  public draft_place(): void {
    const kept = this.face.draftRestored;
    if (kept === null || !this.face.edited) return;
    const note: HTMLElement = el('div', 'tdc-note tdc-note-bill ss-note-draft');
    note.append(el('span', 'tdc-note-title', `UNSAVED EDITS KEPT · ${kept.at.slice(11, 16)}`), el('span', 'tdc-prose', `Your unsaved ${kept.edits === 1 ? 'edit is' : `${kept.edits} edits are`} back. SAVE writes ${kept.edits === 1 ? 'it' : 'them'} to ${workingCopy_derive(this.face.path)}; nothing was built or billed.${kept.moved ? ' The script changed on the host since you left; the edits apply to the version you left, not the new one. SAVE writes them as shown.' : ''}`));
    const first: Element | null = this.face.parts.body.querySelector('section');
    if (first === null) this.face.parts.body.prepend(note);
    else first.insertBefore(note, first.children[1] ?? null);
  }
}
