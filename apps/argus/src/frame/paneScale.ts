/**
 * @file A pane's scale: how much of what the pane holds is on show, and where in it.
 *
 * A pane that measures something says so once, here: rows in view of rows
 * held, the slice of the series. Two numbers go on the pane as custom
 * properties and the stylesheet draws them, or does not: a theme with no use
 * for a scale ignores them, and nothing here knows which theme is on.
 *
 * Key components:
 * - `paneScale_set`, `paneScale_clear`: what the pane shows, by the field that measures it.
 * - `fieldScale_set`: the same, read off a scrolling field.
 *
 * Typical usage:
 * ```ts
 * paneScale_set(field, { from: 0, to: slice / slices });
 * ```
 *
 * Dependencies: the DOM; the field stands in a `.workspace-pane`.
 *
 * @module
 */

/**
 * A stretch of a whole, each end a share of it from 0 to 1.
 *
 * @example
 * ```ts
 * const half: PaneScale = { from: 0, to: 0.5 };
 * ```
 */
export interface PaneScale {
  /** Where the stretch begins. */
  readonly from: number;
  /** Where the stretch ends. */
  readonly to: number;
}

/** The field each pane's scale is measured by: another field's leaving does not take it away. */
const scaleOwners: WeakMap<HTMLElement, HTMLElement> = new WeakMap();

/**
 * Writes one end of the stretch as a percentage.
 *
 * @param share - The share, from 0 to 1; one outside is brought to the nearer end.
 * @returns The percentage.
 */
function share_format(share: number): string {
  return `${(Math.min(1, Math.max(0, share)) * 100).toFixed(2)}%`;
}

/**
 * Says what a pane shows of what it holds.
 *
 * @param field - The field that measures it, anywhere in the pane.
 * @param scale - The stretch on show.
 *
 * @example
 * ```ts
 * paneScale_set(field, { from: 0, to: 0.5 });
 * ```
 */
export function paneScale_set(field: HTMLElement, scale: PaneScale): void {
  const pane: HTMLElement | null = field.closest<HTMLElement>('.workspace-pane');
  if (pane === null) return;
  scaleOwners.set(pane, field);
  const from: string = share_format(scale.from);
  const to: string = share_format(scale.to);
  if (pane.style.getPropertyValue('--scale-from') !== from) pane.style.setProperty('--scale-from', from);
  if (pane.style.getPropertyValue('--scale-to') !== to) pane.style.setProperty('--scale-to', to);
  if (pane.dataset['scale'] === undefined) pane.dataset['scale'] = '';
}

/**
 * Takes a pane's scale away, when this field is the one that measured it.
 *
 * @param field - The field that no longer measures anything.
 *
 * @example
 * ```ts
 * paneScale_clear(field);
 * ```
 */
export function paneScale_clear(field: HTMLElement): void {
  const pane: HTMLElement | null = field.closest<HTMLElement>('.workspace-pane');
  if (pane === null || scaleOwners.get(pane) !== field) return;
  scaleOwners.delete(pane);
  delete pane.dataset['scale'];
  pane.style.removeProperty('--scale-from');
  pane.style.removeProperty('--scale-to');
}

/**
 * Says what a scrolling field shows of its length; a field off the stage measures nothing.
 *
 * @param field - The scrolling field.
 *
 * @example
 * ```ts
 * field.addEventListener('scroll', (): void => fieldScale_set(field));
 * ```
 */
export function fieldScale_set(field: HTMLElement): void {
  if (field.clientHeight === 0 || field.scrollHeight === 0) {
    paneScale_clear(field);
    return;
  }
  paneScale_set(field, { from: field.scrollTop / field.scrollHeight, to: (field.scrollTop + field.clientHeight) / field.scrollHeight });
}
