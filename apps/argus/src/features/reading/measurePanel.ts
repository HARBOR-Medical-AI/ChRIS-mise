/**
 * @file The measurements drawn on the images on screen: each can be gone to or removed, all can be saved with the
 * person's files or exported as a table.
 *
 * Key components:
 * - `MeasurePanel`: the panel. It shows itself only when something is measured or about to be.
 * - `MeasurePanelHooks`: what it asks of the screen.
 *
 * Typical usage:
 * ```ts
 * panel.lines_show(lines, true);
 * ```
 *
 * Dependencies: the measurement's words (`measurement.ts`).
 *
 * @module
 */
import type { MeasurementLine } from './measurement.js';
import { el } from '../takeover/el.js';
import { WaitProgress } from '../wait/progress.js';

/**
 * What the panel asks of the screen.
 *
 * @example
 * ```ts
 * const panel: MeasurePanel = new MeasurePanel(hooks);
 * ```
 */
export interface MeasurePanelHooks {
  /** Shows the image a measurement is on. */
  image_goto: (line: MeasurementLine) => void;
  /** Removes a measurement. */
  line_remove: (line: MeasurementLine) => void;
  /** Saves all, and answers what to say of it. */
  lines_save: () => Promise<string>;
  /** Exports all as a table. */
  lines_export: () => void;
}

/**
 * The measurements on the images on screen.
 *
 * @example
 * ```ts
 * const panel: MeasurePanel = new MeasurePanel(hooks);
 * ```
 */
export class MeasurePanel {
  /** The panel, to be put in the frame. */
  public readonly root: HTMLElement = el('section', 'rd-measures');
  private readonly count: HTMLElement = el('span', 'rd-head-note');
  private readonly list: HTMLOListElement = el('ol', 'rd-measures-list');
  private readonly acts: HTMLElement = el('div', 'rd-measures-acts');
  private readonly save: HTMLButtonElement = el('button', 'rd-act', 'SAVE');
  private readonly said: HTMLElement = el('p', 'rd-measures-said');
  private readonly saving: HTMLElement = el('div', 'rd-wait');
  private readonly wait: WaitProgress = new WaitProgress(this.saving);
  private readonly asking: HTMLFormElement = el('form', 'rd-words-ask');
  private readonly field: HTMLInputElement = el('input', 'rd-words-field');
  private answer: ((words: string) => void) | null = null;
  private lines: ReadonlyArray<MeasurementLine> = [];

  /**
   * Makes the panel, hidden.
   *
   * @param hooks - What it asks of the screen.
   */
  constructor(private readonly hooks: MeasurePanelHooks) {
    this.root.setAttribute('aria-label', 'Measurements');
    const head: HTMLElement = el('div', 'rd-head rd-head-right');
    head.append(el('span', '', 'MEASUREMENTS'), this.count);
    this.save.type = 'button';
    const table: HTMLButtonElement = el('button', 'rd-act', 'EXPORT');
    table.type = 'button';
    table.title = 'Save the list on this computer as a table';
    this.save.title = 'Save with your files in ChRIS; they are drawn again when the series opens';
    this.acts.append(this.save, table);
    this.said.setAttribute('role', 'status');
    const label: HTMLLabelElement = el('label', 'rd-words-label', 'WORDS FOR THE ARROW');
    this.field.type = 'text';
    this.field.maxLength = 80;
    label.append(this.field);
    const done: HTMLButtonElement = el('button', 'rd-act', 'DONE');
    done.type = 'submit';
    this.asking.append(label, done);
    this.asking.hidden = true;
    this.root.append(head, this.list, this.asking, this.acts, this.saving, this.said);
    this.root.hidden = true;
    table.addEventListener('click', (): void => { this.hooks.lines_export(); });
    this.save.addEventListener('click', (): void => { void this.save_run(); });
    this.asking.addEventListener('submit', (event: Event): void => { event.preventDefault(); this.words_answer(this.field.value.trim()); });
  }

  /**
   * Lists the measurements.
   *
   * @param lines - The measurements.
   * @param measuring - Whether a measuring tool is in hand, which shows the panel before there is any.
   *
   * @example
   * ```ts
   * panel.lines_show(lines, false);
   * ```
   */
  public lines_show(lines: ReadonlyArray<MeasurementLine>, measuring: boolean): void {
    if (lines.length !== this.lines.length) this.said.textContent = '';
    this.lines = lines;
    this.root.hidden = lines.length === 0 && !measuring;
    this.count.textContent = String(lines.length);
    this.acts.hidden = lines.length === 0;
    this.list.replaceChildren(...lines.map((line: MeasurementLine, at: number): HTMLLIElement => this.row_make(line, at + 1)));
  }

  /**
   * Asks the words for an arrow, in the panel.
   *
   * @returns The words; empty when the person gave none.
   *
   * @example
   * ```ts
   * const words: string = await panel.words_ask();
   * ```
   */
  public words_ask(): Promise<string> {
    this.words_answer('');
    this.root.hidden = false;
    this.asking.hidden = false;
    this.field.value = '';
    this.field.focus();
    return new Promise<string>((resolve): void => { this.answer = resolve; });
  }

  /**
   * Answers the question standing in the panel.
   *
   * @param words - The words.
   * @returns Whether a question stood.
   *
   * @example
   * ```ts
   * if (panel.words_answer('')) return;
   * ```
   */
  public words_answer(words: string): boolean {
    const words_give: ((words: string) => void) | null = this.answer;
    if (words_give === null) return false;
    this.answer = null;
    this.asking.hidden = true;
    words_give(words);
    return true;
  }

  /** Saves, and says how it went. */
  private async save_run(): Promise<void> {
    this.save.disabled = true;
    this.said.textContent = '';
    this.wait.show('SAVING', null);
    try {
      this.said.textContent = await this.hooks.lines_save();
    } finally {
      this.wait.hide();
      this.save.disabled = false;
    }
  }

  /**
   * A measurement's row.
   *
   * @param line - The measurement.
   * @param number - Its number in the list.
   * @returns The row.
   */
  private row_make(line: MeasurementLine, number: number): HTMLLIElement {
    const row: HTMLLIElement = el('li', 'rd-measure');
    const go: HTMLButtonElement = el('button', 'rd-measure-go');
    go.type = 'button';
    go.title = 'Show the image it is on';
    const words: HTMLElement = el('span', 'rd-measure-words');
    words.append(
      el('span', 'rd-measure-value', `${line.measurement.kind} ${line.measurement.value}`.trim()),
      el('span', 'rd-measure-place', `${line.series} • ${String(line.slice)}`),
      ...(line.measurement.more === '' ? [] : [el('span', 'rd-measure-place', line.measurement.more)]),
    );
    go.append(el('span', 'rd-measure-number', String(number)), words);
    go.addEventListener('click', (): void => { this.hooks.image_goto(line); });
    const remove: HTMLButtonElement = el('button', 'rd-measure-remove', '×');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Remove measurement ${String(number)}`);
    remove.addEventListener('click', (): void => { this.hooks.line_remove(line); });
    row.append(go, remove);
    return row;
  }
}
