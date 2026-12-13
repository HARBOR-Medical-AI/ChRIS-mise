/**
 * @file The blocks every takeover screen's body and header are made of: a
 * titled section, label and value pairs, a header section, an empty seat.
 * One make for the script screen, the VM controller and the TD controller,
 * so the three draw the same markup for the same block.
 *
 * Key components:
 * - `section_make`: a titled section, with an aside.
 * - `pairs_make`: label and value pairs.
 * - `headSection_make`: one section of the header band, with its pills.
 * - `empty_make`: a seat with nothing on it yet.
 * - `readingNote_make`: what a seat says while a read it waits on is in flight.
 *
 * Typical usage:
 * ```ts
 * const box: HTMLElement = section_make('THE NETWORK', 'ss-col-side');
 * box.append(pairs_make([['CIDR', '10.20.0.0/16']]));
 * ```
 *
 * Dependencies: the takeover's element maker (`el`).
 *
 * @module
 */
import { el } from './el.js';

/**
 * A titled section of a seat's body.
 *
 * @param title - Its title, and its label.
 * @param className - Its classes beside `tdc-section`.
 * @param aside - What its head says beside the title, when anything.
 * @returns The section, its head in it.
 *
 * @example
 * ```ts
 * const side: HTMLElement = section_make('AS IT STANDS', 'ss-col-side', 'READ 06:10 UTC');
 * ```
 */
export function section_make(title: string, className: string = '', aside?: string): HTMLElement {
  const section: HTMLElement = el('section', `tdc-section ${className}`.trim());
  section.setAttribute('aria-label', title);
  const head: HTMLElement = el('div', 'tdc-section-head');
  head.append(el('span', 'tdc-section-title', title));
  if (aside !== undefined) head.append(el('span', 'tdc-section-aside', aside));
  section.append(head);
  return section;
}

/**
 * Label and value pairs, a row each.
 *
 * @param rows - The pairs.
 * @param className - Classes beside `tdc-pairs`.
 * @returns The grid.
 *
 * @example
 * ```ts
 * const grid: HTMLElement = pairs_make([['VM', 'store'], ['NETWORK', 'chrisproject-services']]);
 * ```
 */
export function pairs_make(rows: ReadonlyArray<[string, string]>, className: string = ''): HTMLElement {
  const grid: HTMLElement = el('div', `tdc-pairs ${className}`.trim());
  for (const [label, value] of rows) grid.append(el('span', 'tdc-pair-label', label), el('span', 'tdc-pair-value', value));
  return grid;
}

/**
 * One section of the header band: its title, its rows, a row billing in orange, and its pills.
 *
 * @param title - Its title.
 * @param rows - Its label and value rows.
 * @param billingRow - The row that bills, or -1.
 * @param pills - Its commands, under the rows.
 * @returns The section.
 *
 * @example
 * ```ts
 * header.append(headSection_make('COST · LIST PRICE', [['NOW', '$12.40/MO']], 0));
 * ```
 */
export function headSection_make(title: string, rows: ReadonlyArray<[string, string]>, billingRow: number = -1, pills: ReadonlyArray<HTMLElement> = []): HTMLElement {
  const section: HTMLElement = el('section', 'tdc-head-section');
  section.setAttribute('aria-label', title);
  section.append(el('span', 'tdc-head-title', title));
  const grid: HTMLElement = el('div', 'tdc-head-grid');
  rows.forEach(([label, value]: [string, string], index: number): void => {
    grid.append(el('span', `tdc-head-label${index === billingRow ? ' tdc-head-label-bill' : ''}`, label), el('span', 'tdc-head-value', value));
  });
  section.append(grid);
  if (pills.length > 0) {
    const commands: HTMLElement = el('div', 'tdc-commands ss-head-commands');
    commands.append(...pills);
    section.append(commands);
  }
  return section;
}

/**
 * A seat with nothing on it yet: its title and why.
 *
 * @param title - Its title.
 * @param text - What it says.
 * @returns The block.
 *
 * @example
 * ```ts
 * body.append(empty_make('NO SCRIPT', 'Open one from the library.'));
 * ```
 */
export function empty_make(title: string, text: string): HTMLElement {
  const box: HTMLElement = el('section', 'tdc-empty');
  box.append(el('span', 'tdc-section-title', title), el('p', 'tdc-prose', text));
  return box;
}

/**
 * What a seat says while a read it waits on is in flight: a note in the
 * note's markup, its title pulsing, with nothing to press, so a slow tenancy
 * is never a page that looks finished, nor one that shows what it showed
 * before as if it were the answer (the operator, 2026-12-12). The one
 * reading state of every takeover screen: the VM controller's READING THE
 * TENANCY and each read of the TD controller draw it.
 *
 * @param title - What is being read, as the title says it (`READING THE TENANCY`).
 * @param what - The line it waits on and what arrives when it answers.
 * @returns The note, a polite live region.
 *
 * @example
 * ```ts
 * pane.append(readingNote_make('READING THE TENANCY', 'vm status: the machines this host keeps.'));
 * ```
 */
export function readingNote_make(title: string, what: string): HTMLElement {
  const note: HTMLElement = el('div', 'tdc-note');
  note.setAttribute('role', 'status');
  note.setAttribute('aria-live', 'polite');
  note.append(el('span', 'tdc-note-title tdc-reading', title), el('span', 'tdc-prose tdc-quiet', what));
  return note;
}
