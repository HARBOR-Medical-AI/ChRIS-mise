/**
 * @file The listing host: a frame that stays, a field that scrolls.
 *
 * The files listing and the runs roster arrived at the same arrangement
 * separately — mount a `RosterOrder` frame, append a scrolling field
 * beneath it, fill the field with rows. Because they arrived separately
 * the arrangement is copy, so a fix to one had to be written again for
 * the other, and the stylesheet carried two field rules that differed by
 * a `padding-right`.
 *
 * The caps and the filter strip are the pane's own chrome, not part of
 * its scroll. A scrollbar running up behind its own column headers reads
 * the wrong boundary, and a frame inside the scroll must paint over
 * whatever passes beneath it — which is how a sticky frame came to cover
 * a row's trailing cell.
 *
 * Deliberately narrow. The panes' state lines and empty states look alike
 * but are not: the files bar toggles one class and joins parts, the runs
 * bar swaps among three and stays silent while a graph is on stage.
 * Pulling those together would change behaviour, so they stay where they
 * are until there is a reason beyond resemblance.
 *
 * @module
 */
import { more_wire } from './more.js';
import type { RosterOrder } from './order.js';

/**
 * A pane's listing region: the frame, and the scrolling field beneath it.
 *
 * Owns no rows, no columns and no state line. A caller opens a field and
 * fills it however it likes.
 */
export class ListingHost<T> {
  private readonly container: HTMLElement;
  private readonly order: RosterOrder<T>;
  private field: HTMLElement | null = null;
  /** The field's owner: aborted when the next field replaces it, so the old field's chip lets go of what it observed. */
  private fieldOwner: AbortController | null = null;

  /**
   * @param container - The pane's listing region.
   * @param order - The pane's sort and filter state, whose root is the frame.
   */
  constructor(container: HTMLElement, order: RosterOrder<T>) {
    this.container = container;
    this.order = order;
  }

  /**
   * Seats the frame and opens an empty field beneath it.
   *
   * `host_prepare` clears everything after the frame, so the field is made
   * fresh on each render; the frame itself is never re-inserted, which
   * would blur the filter input mid-word.
   *
   * @returns The element rows are appended to.
   */
  public field_open(): HTMLElement {
    // The field this one replaces is let go first: every render makes a field, and each wiring holds two
    // observers and its listeners for as long as nothing says it is over.
    this.field_release();
    this.fieldOwner = new AbortController();
    this.order.host_prepare(this.container);
    const field: HTMLElement = document.createElement('div');
    field.className = 'listing-field';
    this.container.appendChild(field);
    this.field = field;
    // The field scrolls without a scrollbar and says what it holds.
    more_wire(field, { rows: '.listing-row', measures: true, signal: this.fieldOwner.signal });
    return field;
  }

  /**
   * Lets go of the field on stage: its chip's observers and the listeners its
   * wiring put up hear nothing more. The listing calls it when its pane
   * closes; the next field_open lets go of the one it replaces the same way.
   *
   * @example
   * host.field_release();
   */
  public field_release(): void {
    this.fieldOwner?.abort();
    this.fieldOwner = null;
  }

  /** The field currently on stage, or null before the first render. */
  public field_get(): HTMLElement | null {
    return this.field;
  }
}
