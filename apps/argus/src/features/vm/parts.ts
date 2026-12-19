/**
 * @file What the VM controller's screen and the owners it holds share: the
 * name and network a new machine starts with, what BUILD says in a READ
 * session no password can raise, how a span of time is said, and the
 * listings' folded index track.
 *
 * Key components:
 * - `UNNAMED`, `NET_DEFAULT`: a new machine's line before it is named.
 * - `READ_HELD_SHORT`: what a held commit says in a READ session.
 * - `duration_text`: a span of time, as a run says it.
 * - `indexTrack_fold`: a listing mount's index track kept folded.
 *
 * Typical usage:
 * ```ts
 * indexTrack_fold(mount);
 * ```
 *
 * Dependencies: the DOM.
 *
 * @module
 */

/** The name a new machine's line carries until one is typed: a plain word, so its price can be asked (`<name>` would be read as a redirect). */
export const UNNAMED: string = 'unnamed';

/** The network a new machine starts on when the host keeps none to copy. */
export const NET_DEFAULT: string = 'chrisproject-services';

/**
 * A span of time, as the band says it.
 *
 * @param ms - Milliseconds.
 * @returns `42 s`, `3 m 05 s`.
 *
 * @example
 * ```ts
 * duration_text(185_000); // '3 m 05 s'
 * ```
 */
export function duration_text(ms: number): string {
  const seconds: number = Math.max(0, Math.round(ms / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} m ${String(seconds % 60).padStart(2, '0')} s`;
}

/** What BUILD says in a READ session no password can raise. */
export const READ_HELD_SHORT: string = 'this session is read-only and cannot be raised here: sign in through porter, or run `stratus oci manage` in the console';

/**
 * Folds a listing's index track to nothing. Every ARGUS listing leads with an
 * index pill, the number `@N` takes for a row the session can name; no line
 * names a machine, a profile or an account by its row, so the pill would be
 * a bare count (the operator, 2026-11-06).
 *
 * @param mount - The listing's mount.
 *
 * @example
 * ```ts
 * indexTrack_fold(this.machineListingMount);
 * ```
 */
export function indexTrack_fold(mount: HTMLElement): void {
  const fold = (): void => {
    const cols: string = mount.style.getPropertyValue('--roster-cols');
    if (cols.startsWith('5.2rem ')) mount.style.setProperty('--roster-cols', `0px ${cols.slice('5.2rem '.length)}`);
  };
  fold();
  // The listing fits its columns again as the pane moves (a phone's width sheds some), writing the track back: it is folded each time.
  if (FOLDED.has(mount) || typeof MutationObserver === 'undefined') return;
  FOLDED.add(mount);
  new MutationObserver(fold).observe(mount, { attributes: true, attributeFilter: ['style'] });
}

/** The listing mounts whose index track is kept folded. */
const FOLDED: WeakSet<HTMLElement> = new WeakSet();
