/**
 * @file The list in the head's second seat: the machines or Trusted Domains a screen chooses between, and + NEW under
 * them. The head is as tall as its face, whatever the list holds: a long list scrolls inside its seat (takeover.css)
 * with + NEW always in view, and the one the screen is on is brought into view when it changes.
 *
 * Key components:
 * - `seatList_draw`: draws the list again, where the reader left it.
 *
 * Typical usage:
 * ```ts
 * seatList_draw(this.frame.seat, names.map((name) => this.seatPill_make(name)), this.seatPill_make(NEW_KEY));
 * ```
 *
 * Dependencies: none but the page.
 *
 * @module
 */

import { el } from './el.js';

/**
 * Draws the seat's list again. It stays scrolled where it was, unless the one the screen is on is another one now.
 *
 * @param seat - The head's second seat.
 * @param pills - A pill a machine or domain, the one the screen is on marked `aria-current`.
 * @param last - The pill under the list, + NEW.
 *
 * @example
 * ```ts
 * seatList_draw(frame.seat, [hubPill, spokePill], newPill);
 * ```
 */
export function seatList_draw(seat: HTMLElement, pills: ReadonlyArray<HTMLElement>, last: HTMLElement): void {
  const old: HTMLElement | null = seat.querySelector(':scope > .takeover-seat-list');
  const at: number = old?.scrollTop ?? 0;
  const before: string | null = old?.querySelector('[aria-current="true"]')?.textContent ?? null;
  const list: HTMLElement = el('div', 'takeover-seat-list');
  list.append(...pills);
  seat.replaceChildren(list, last);
  list.scrollTop = at;
  const current: HTMLElement | undefined = pills.find((pill: HTMLElement): boolean => pill.getAttribute('aria-current') === 'true');
  if (current !== undefined && current.textContent !== before && 'scrollIntoView' in current) current.scrollIntoView({ block: 'nearest' });
}
