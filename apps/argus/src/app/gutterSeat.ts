/**
 * @file Which gutter seat the operator is on: the one mark the stylesheet draws as the hollow seat.
 *
 * A domain is where the operator is when its preset is the one applied AND its primary pane (which shares the
 * preset's name) is on stage: KEYS opened from the dashboard stands in its place and leaves no seat current. The
 * press handler asks the same question, so a press on the seat drawn hollow is the press that sends the gutter
 * away, never a second opinion.
 *
 * Key components:
 * - `GUTTER_SEATS`: each domain's preset and the seat that names it.
 * - `domainHere_is`: whether a domain is the one on stage.
 * - `gutterSeats_mark`: set `aria-current="page"` on the seat of the domain on stage, and `false` on the rest.
 *
 * Typical usage:
 * ```ts
 * layout.renderObserver_set((): void => gutterSeats_mark(layout, document));
 * ```
 *
 * Dependencies: a layout that names its preset and the panes it shows (`layout.ts`); the page's gutter ids (`index.html`).
 *
 * @module
 */

/**
 * One gutter seat: the domain's preset and the button that is its seat.
 *
 * @example
 * ```ts
 * const seat: GutterSeat = { preset: 'files', button: 'gutter-files' };
 * ```
 */
export interface GutterSeat {
  /** The preset the seat applies; its primary pane shares the name. */
  readonly preset: string;
  /** The id of the seat's button in the page's gutter. */
  readonly button: string;
}

/**
 * The page's seats that show a domain on the stage. CONSOLE and LANG summon machinery over whatever is on stage,
 * so neither is ever the seat the operator is on.
 */
export const GUTTER_SEATS: ReadonlyArray<GutterSeat> = [
  { preset: 'launcher', button: 'gutter-dashboard' },
  { preset: 'files', button: 'gutter-files' },
  { preset: 'dag', button: 'gutter-runs' },
  { preset: 'pacs', button: 'gutter-tools' },
  { preset: 'panes', button: 'gutter-panes' },
];

/**
 * What the seat marking reads from the layout.
 *
 * @example
 * ```ts
 * const stage: GutterStage = { activePreset_get: (): string => 'files', panes_shown: (): string[] => ['files'] };
 * ```
 */
export interface GutterStage {
  /** The preset last applied. */
  activePreset_get(): string;
  /** The panes the tree on stage holds. */
  panes_shown(): string[];
}

/**
 * Whether a domain is the one on stage.
 *
 * @param stage - The layout.
 * @param preset - The domain's preset.
 * @returns True when the preset is the one applied and its primary pane is shown.
 *
 * @example
 * ```ts
 * domainHere_is({ activePreset_get: (): string => 'files', panes_shown: (): string[] => ['files'] }, 'files'); // true
 * ```
 */
export function domainHere_is(stage: GutterStage, preset: string): boolean {
  return stage.activePreset_get() === preset && stage.panes_shown().includes(preset);
}

/**
 * Marks the seat of the domain on stage `aria-current="page"` and every other seat `false`.
 *
 * @param stage - The layout.
 * @param root - Where the seats are found: the document, or a fixture.
 *
 * @example
 * ```ts
 * gutterSeats_mark(layout, document);
 * ```
 */
export function gutterSeats_mark(stage: GutterStage, root: Pick<Document, 'getElementById'>): void {
  for (const seat of GUTTER_SEATS) {
    root.getElementById(seat.button)?.setAttribute('aria-current', domainHere_is(stage, seat.preset) ? 'page' : 'false');
  }
}
