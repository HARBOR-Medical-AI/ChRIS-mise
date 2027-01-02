/**
 * @file Listing traits: a column declared once.
 *
 * A tabular pane used to say what its columns were twice — once to
 * `RosterOrder`, which draws the caps and sorts by them, and again in the
 * code that emitted each cell. The two could not drift visibly, because
 * the grid would break, but they could drift in meaning: a cap could say
 * one thing while the cell beneath it showed another.
 *
 * A trait is the single declaration. It carries the cap's label, the cell's
 * class, what the cell holds, and how two rows compare under it.
 *
 * What a trait is NOT: per-row state. `files-denied`, `feedlist-arrived`
 * and the rest mark a row, not a column, and forcing them through the
 * column model would say something false about them. They stay with the
 * pane, applied by a decorator.
 *
 * Dependency-free so it can be unit tested; the engine graph and the DOM
 * panels around it cannot be loaded under jest.
 *
 * @module
 */

/** One column of a listing, declared once for both cap and cell. */
export interface ListingTrait<T> {
  /** Matches the cap's key, so sorting and rendering cannot disagree. */
  key: string;
  /** What the cap says. */
  label: string;
  /** The cell's class, as the stylesheet's column rules expect. */
  className: string;
  /** What the cell holds: text, or an element the pane builds itself. */
  cell: (row: T) => string | HTMLElement;
  /**
   * The comparable value under this column. Defaults to the cell's text
   * when the cell is a plain string, so a column only declares this when
   * its display and its order genuinely differ — a size shown as `1.2 MB`
   * sorting by bytes, a date shown short sorting by its full stamp.
   */
  compare?: (row: T) => string | number;
  /**
   * The column's CSS grid track (`1fr`, `6em`, `minmax(0, 13em)`).
   *
   * A listing that declares its traits' widths computes the whole grid
   * template from them, so the track list, the caps row and every row's
   * cell count come from one declaration and cannot disagree. A pane that
   * still writes `--roster-cols` by hand leaves this unset.
   */
  width?: string;
  /**
   * Whether the column has a cap. False for a leading ornament — a type
   * glyph, a fold caret — which spends a track and a cell but answers to
   * no label and no sort. Uncapped traits lead the list.
   */
  capped?: boolean;
  /**
   * Where the column stands when the pane is too narrow for every column:
   * columns with a rank give way lowest first (1 before 2) until the rest
   * fit, and the bar says how many stood aside. A column with no rank
   * never gives way. Nothing runs under the frame's rail.
   */
  shed?: number;
  /**
   * Whether the cell's contents are a pressable pill: where `row_opens`
   * answers true the listing draws the cell's text in the control's
   * capsule (`capsule_build`), focusable, and a press on it activates the
   * row exactly as the control does; where it answers false the text is
   * drawn plain. Only a text cell is drawn as a pill.
   */
  press?: ListingPress<T>;
}

/**
 * A column whose contents a row can be pressed by.
 *
 * @example
 * ```ts
 * press: { row_opens: domain_opens },
 * ```
 */
export interface ListingPress<T> {
  /** Whether this row's cell is a pill: the row opens. */
  row_opens: (row: T) => boolean;
}

/** The caps a set of traits declares, in order. */
export function traitColumns_map<T>(
  traits: ReadonlyArray<ListingTrait<T>>,
): Array<{ key: string; label: string }> {
  return traits.map((trait: ListingTrait<T>): { key: string; label: string } => ({
    key: trait.key,
    label: trait.label,
  }));
}

/**
 * The comparator a set of traits declares.
 *
 * @param traits - The columns.
 * @returns A `value_of` for `RosterOrder`, falling back to the cell's own
 *   text when a trait declares no separate ordering.
 */
export function traitValue_make<T>(
  traits: ReadonlyArray<ListingTrait<T>>,
): (row: T, key: string) => string | number {
  const byKey: Map<string, ListingTrait<T>> = new Map(
    traits.map((trait: ListingTrait<T>): [string, ListingTrait<T>] => [trait.key, trait]),
  );
  return (row: T, key: string): string | number => {
    const trait: ListingTrait<T> | undefined = byKey.get(key);
    if (trait === undefined) return '';
    if (trait.compare !== undefined) return trait.compare(row);
    const held: string | HTMLElement = trait.cell(row);
    // An element cell with no declared ordering sorts by its text, which
    // is what the operator can actually see.
    return held instanceof Node ? held.textContent ?? '' : held === undefined || held === null ? '' : String(held);
  };
}

/** How a pane builds one row from its traits. */
export interface RowBuild<T> {
  /** The row element's own classes, state included. */
  className: (row: T) => string;
  /** Cells the pane emits before the first trait, e.g. a type glyph. */
  leading?: (row: T) => HTMLElement[];
  /** Anything else the pane wants on the row: title, dataset, listeners. */
  decorate?: (element: HTMLElement, row: T) => void;
}

/**
 * Builds one row: the leading cells, then a cell per trait, in order.
 *
 * @param row - The row's data.
 * @param traits - The columns, in cap order.
 * @param build - The pane's own row-level concerns.
 * @returns The row element.
 */
export function listingRow_build<T>(
  row: T,
  traits: ReadonlyArray<ListingTrait<T>>,
  build: RowBuild<T>,
): HTMLElement {
  const element: HTMLElement = document.createElement('div');
  element.className = build.className(row);
  for (const cell of build.leading?.(row) ?? []) element.appendChild(cell);
  for (const trait of traits) {
    const held: string | HTMLElement = trait.cell(row);
    if (held instanceof Node) {
      element.appendChild(held);
      continue;
    }
    // Anything else is text, and a missing fact reads as nothing: a cell
    // that came back undefined once threw here, and the throw took the
    // whole listing (and the GATHER that drew it) down with it, silently.
    const cell: HTMLSpanElement = document.createElement('span');
    cell.className = trait.className;
    cell.textContent = held === undefined || held === null ? '' : String(held);
    element.appendChild(cell);
  }
  build.decorate?.(element, row);
  return element;
}

/** The key the listing's control column stands under. */
export const CONTROL_KEY: string = 'control';

/**
 * A row's CONTROL, declared once: the cell that activates the row, drawn
 * the same way on every listing. A row that opens wears it as a capsule; a
 * row that opens nothing shows its glyph bare and answers no click.
 *
 * @example
 * ```ts
 * control: { width: '2.4em', face: 'glyph', text_read: (row: FileRow): string => TYPE_GLYPHS[row.entry.type], row_opens: (row: FileRow): boolean => row.updir },
 * ```
 */
export interface ListingControl<T> {
  /** The column's CSS grid track (`2.4em`). */
  width: string;
  /**
   * What the control reads as: `glyph`, a glyph of the console's Nerd Font
   * set in the console's face; `word`, a word in the label face (OPEN);
   * `fold`, the fold's next move (OPEN, CLOSE), which the stylesheet reads
   * from the group's open state so it never disagrees with what is beneath.
   */
  face: 'glyph' | 'word' | 'fold';
  /** What the cell holds for a row; a `fold` control holds nothing of its own. */
  text_read?: (row: T) => string;
  /** Whether the row opens. Absent, every row does. */
  row_opens?: (row: T) => boolean;
  /** The row's kind, which picks the control's hue (`listing-control-<kind>`). Absent, the frame's. */
  kind_read?: (row: T) => string;
}

/**
 * Whether a control's row opens.
 *
 * @param control - The level's control.
 * @param row - The row.
 * @returns True unless the control says the row opens nothing.
 *
 * @example
 * ```ts
 * if (!control_opens(control, row)) return element;
 * ```
 */
export function control_opens<T>(control: ListingControl<T>, row: T): boolean {
  return control.row_opens?.(row) ?? true;
}

/**
 * The trait a declared control stands as: its column, uncapped, and its
 * cell, one class set for every listing — `listing-control`, its face, its
 * kind, and `listing-capsule` when the row opens.
 *
 * @param control - The level's control.
 * @returns The control's trait, keyed `CONTROL_KEY`.
 *
 * @example
 * ```ts
 * const traits: ListingTrait<T>[] = [controlTrait_build(declaration.control), ...declaration.traits];
 * ```
 */
export function controlTrait_build<T>(control: ListingControl<T>): ListingTrait<T> {
  const cell_build = (row: T): HTMLElement => capsule_build({
    tag: 'span',
    classes: ['listing-control'],
    face: control.face,
    kind: control.kind_read?.(row),
    opens: control_opens(control, row),
    text: control.text_read?.(row) ?? '',
  });
  return { key: CONTROL_KEY, label: '', className: 'listing-control', capped: false, width: control.width, cell: cell_build };
}

/**
 * What one capsule cell is: the element, its own classes, its face and
 * kind, whether the row opens, and its text.
 *
 * @example
 * ```ts
 * const spec: CapsuleSpec = { tag: 'span', classes: ['listing-control'], face: 'glyph', kind: 'dir', opens: true, text: TYPE_GLYPHS.dir };
 * ```
 */
export interface CapsuleSpec {
  /** A span for the control (its cell is the target), a button for a pill (focusable). */
  tag: 'span' | 'button';
  /** The classes that say what it is (`listing-control`, `listing-press`). */
  classes: ReadonlyArray<string>;
  /** Its face: a Nerd Font glyph, a word, or a fold. */
  face: ListingControl<unknown>['face'];
  /** The row's kind, for the hue; undefined for the frame's. */
  kind: string | undefined;
  /** Whether the row opens: a capsule when it does, bare when it does not. */
  opens: boolean;
  /** What it reads. */
  text: string;
}

/**
 * Builds a capsule cell: the one place a listing draws a capsule, for the
 * control and for a pressable column alike, with one class set —
 * `listing-control-<face>`, `listing-control-<kind>`, and `listing-capsule`
 * when the row opens.
 *
 * @param spec - What the capsule is.
 * @returns The element.
 *
 * @example
 * ```ts
 * const pill: HTMLElement = capsule_build({ tag: 'button', classes: ['listing-press'], face: 'word', kind: undefined, opens: true, text: 'store' });
 * ```
 */
export function capsule_build(spec: CapsuleSpec): HTMLElement {
  const element: HTMLElement = document.createElement(spec.tag);
  if (element instanceof HTMLButtonElement) element.type = 'button';
  element.className = [
    ...spec.classes,
    `listing-control-${spec.face}`,
    ...(spec.kind === undefined ? [] : [`listing-control-${spec.kind}`]),
    ...(spec.opens ? ['listing-capsule'] : []),
  ].join(' ');
  element.textContent = spec.text;
  return element;
}

/**
 * The trait a listing draws for a column that declares `press`: its cell's
 * text in a pill where the row opens, plain where it does not. A trait
 * without `press` is returned as it is.
 *
 * @param trait - The declared column.
 * @returns The column as the listing draws it.
 *
 * @example
 * ```ts
 * const traits: ListingTrait<T>[] = declaration.traits.map(pressTrait_build);
 * ```
 */
export function pressTrait_build<T>(trait: ListingTrait<T>): ListingTrait<T> {
  const press: ListingPress<T> | undefined = trait.press;
  if (press === undefined) return trait;
  const cell_build = (row: T): string | HTMLElement => {
    const held: string | HTMLElement = trait.cell(row);
    if (held instanceof Node || !press.row_opens(row)) return held;
    const cell: HTMLSpanElement = document.createElement('span');
    cell.className = trait.className;
    cell.append(capsule_build({ tag: 'button', classes: ['listing-press'], face: 'word', kind: undefined, opens: true, text: held }));
    return cell;
  };
  return { ...trait, cell: cell_build };
}

/** What a row's work is doing, and how far along it is. */
export interface ListingProgress {
  /** Units settled — finished, errored or cancelled; they will not change again. */
  done: number;
  /** Units known. Zero means nothing has been scheduled, not that nothing exists. */
  total: number;
  /** Whether the work errored, which a count alone cannot say. */
  failed?: boolean;
  /**
   * How many units finished cleanly, when that differs from `done` — a feed
   * that errored has settled every node but succeeded at only some. An
   * errored bar fills to this over `total`, not to `done`, so its length is
   * how far the work got before it died.
   */
  succeeded?: number;
  /** How many units were cancelled, which the bar's title says apart from an error. */
  cancelled?: number;
}

/**
 * Sums progress across a level's children.
 *
 * A study's progress is its series', a patient's is its studies'. The rule
 * is deliberately plain addition: an average would let one finished series
 * of a hundred files outweigh a stalled one of ten thousand.
 *
 * @param parts - The children's progress.
 * @returns Their total, failed when any child failed.
 */
export function progress_aggregate(parts: ReadonlyArray<ListingProgress>): ListingProgress {
  let done: number = 0;
  let total: number = 0;
  let failed: boolean = false;
  for (const part of parts) {
    done += part.done;
    total += part.total;
    failed = failed || part.failed === true;
  }
  return { done, total, ...(failed ? { failed: true } : {}) };
}

/**
 * How the units that did not succeed ended.
 *
 * @param progress - The row's progress.
 * @returns `errored`, `2 cancelled`, or both.
 */
function failure_say(progress: ListingProgress): string {
  const cancelled: number = progress.cancelled ?? 0;
  if (cancelled === 0) return 'errored';
  const words: string = `${String(cancelled)} cancelled`;
  return progress.done - (progress.succeeded ?? 0) > cancelled ? `errored, ${words}` : words;
}

/**
 * Builds a progress track.
 *
 * A row whose work has not started still gets a track, dimmed. Absence of
 * a bar reads as "no such thing"; a dim track reads as "nothing has
 * happened yet", which is the truth and the more useful of the two.
 *
 * @param progress - The row's progress, or null when it has no work at all.
 * @returns The track element.
 */
export function progressCell_build(progress: ListingProgress | null): HTMLElement {
  const track: HTMLSpanElement = document.createElement('span');
  track.className = 'listing-progress';
  if (progress === null || progress.total === 0) {
    track.classList.add('listing-progress-idle');
    track.title = progress === null ? 'no work' : 'nothing scheduled yet';
    return track;
  }

  const failed: boolean = progress.failed === true;
  const settled: boolean = progress.done >= progress.total;
  // An errored feed's bar is as long as the work that succeeded, not as long
  // as the work that settled: a full red bar says nothing a red mark would
  // not. Everything else fills to what has settled.
  const filled: number = failed && progress.succeeded !== undefined ? progress.succeeded : progress.done;
  const fraction: number = Math.min(1, Math.max(0, filled / progress.total));
  track.classList.add(
    failed ? 'listing-progress-failed'
      : settled ? 'listing-progress-done' : 'listing-progress-running',
  );
  track.title = failed && progress.succeeded !== undefined
    ? `${progress.succeeded}/${progress.total} succeeded — ${failure_say(progress)}`
    : `${progress.done}/${progress.total}`;

  const fill: HTMLSpanElement = document.createElement('span');
  fill.className = 'listing-progress-fill';
  fill.style.width = `${Math.round(fraction * 100)}%`;
  track.appendChild(fill);
  return track;
}

/**
 * One thing a row can be told to do.
 *
 * Actions are not traits. A trait says what a row *is* under some column;
 * an action is a verb the operator may apply to it, and it sits outside
 * the column grid because it answers to no cap.
 */
export interface ListingAction<T> {
  /** What the capsule says. */
  label: string;
  /** What pressing it does. */
  run: (row: T) => void;
  /** Whether this row is offered it at all; absent means always. */
  offered?: (row: T) => boolean;
  /** Whether it is offered but refused, with the capsule shown disabled. */
  disabled?: (row: T) => boolean;
  /**
   * Whether the action's RESULT is currently on stage — a viewer this IMAGE
   * opened, a browser this DIR opened, a series this GATHER holds. A selected
   * capsule carries a persistent lit hue: the row's verbs read as a trace of
   * what has been done to it. Derived live, not a click-flag, so it is honest
   * across a close, a domain switch, and a desktop restore.
   */
  selected?: (row: T) => boolean;
}

/**
 * Builds a row's action capsules.
 *
 * @param row - The row's data.
 * @param actions - The verbs it may be given.
 * @returns A cell holding the capsules, empty when none are offered.
 */
export function actionCell_build<T>(row: T, actions: ReadonlyArray<ListingAction<T>>): HTMLElement {
  const cell: HTMLSpanElement = document.createElement('span');
  cell.className = 'listing-actions';
  for (const action of actions) {
    if (action.offered !== undefined && !action.offered(row)) continue;
    const capsule: HTMLButtonElement = document.createElement('button');
    capsule.className = 'listing-action';
    capsule.textContent = action.label;
    if (action.disabled?.(row) === true) capsule.disabled = true;
    if (action.selected?.(row) === true) capsule.classList.add('listing-action-selected');
    capsule.addEventListener('click', (event: Event): void => {
      // A row's own activation is a different gesture from its actions.
      event.stopPropagation();
      action.run(row);
    });
    cell.appendChild(capsule);
  }
  return cell;
}

/**
 * How activating a row behaves.
 *
 * `replace` leaves the parent behind — entering a directory, opening a
 * feed. `fold` keeps the parent on stage with the child listing inside it,
 * which is what a study does with its series. Same model, different mode.
 */
export type ExpansionMode = 'replace' | 'fold';

/** Which rows of a folding listing are currently open. */
export interface Expansion {
  mode: ExpansionMode;
  /** The open rows' keys. Always empty under `replace`, which keeps none. */
  open: Set<string>;
}

/**
 * Whether a row is showing its children.
 *
 * @param expansion - The listing's expansion state.
 * @param key - The row's key.
 * @returns True when the row's children are on stage beneath it.
 */
export function expansion_isOpen(expansion: Expansion, key: string): boolean {
  return expansion.mode === 'fold' && expansion.open.has(key);
}

/**
 * Activates a row: under `fold` its children toggle in place, under
 * `replace` nothing folds because the parent is left behind entirely.
 *
 * @param expansion - The listing's expansion state, mutated in place.
 * @param key - The row's key.
 * @returns Whether the row is open afterwards.
 */
export function expansion_toggle(expansion: Expansion, key: string): boolean {
  if (expansion.mode !== 'fold') return false;
  if (expansion.open.delete(key)) return false;
  expansion.open.add(key);
  return true;
}

/**
 * Whether a track is deterministic: a fixed length, a share of the
 * remaining space (`1fr`), or a `minmax` whose minimum is a fixed length.
 *
 * Not `auto`, not `min-content`, `max-content` or `fit-content`, and not
 * `minmax(0, …)`: on a per-row grid each of those sizes to the row's own
 * content, so a short value narrows the track for that row alone and every
 * column after it jogs — the misalignment a listing exists to prevent.
 *
 * @param track - The declared track.
 * @returns True when the track is the same width on every row.
 */
export function track_isFixed(track: string): boolean {
  const declared: string = track.trim();
  if (/^(auto|min-content|max-content)$/.test(declared) || /^fit-content\(/.test(declared)) return false;
  const minmax: RegExpMatchArray | null = /^minmax\(\s*([^,]+?)\s*,\s*([^)]+?)\s*\)$/.exec(declared);
  if (minmax !== null) {
    const minimum: string = minmax[1] ?? '';
    // A zero minimum is content-sizing in disguise: the track grows with
    // the row's content up to its maximum, which differs row by row.
    return /^(?:[1-9]\d*|0*\.\d*[1-9]\d*|[1-9]\d*\.\d+)(px|em|rem|ch|vw|vh|%)$/.test(minimum);
  }
  return /^(?:\d+\.?\d*|\.\d+)(px|em|rem|ch|vw|vh|%|fr)$/.test(declared);
}

/** The count of leading uncapped traits: the cells the caps row blanks. */
export function leadingCells_count<T>(traits: ReadonlyArray<ListingTrait<T>>): number {
  let count: number = 0;
  for (const trait of traits) {
    if (trait.capped !== false) break;
    count += 1;
  }
  return count;
}
