/**
 * @file What a pane declares of its listing: its blocks of rows, its chrome, its state line's parts, what a row may do and be, its levels and its children (the listing façade's declaration, listing.ts).
 *
 * Key components:
 * - `ListingDeclaration`, `ListingLevel`, `ListingChild`: the declaration and its levels.
 * - `ListingBlock`, `ListingChrome`, `ListingStateParts`, `ListingActions`, `ListingRowBuild`, `ListingSelection`, `ListingPainter`: what passes between a pane and its listing.
 * - `listingChild_declare`: a child level declared under a row.
 *
 * Typical usage:
 * ```ts
 * const listing: Listing<FileRow> = new Listing<FileRow>(declaration);
 * ```
 *
 * Dependencies: the row's traits and actions (row.ts).
 *
 * @module
 */
import type { RosterTerm } from './order.js';
import type { ListingAction, ListingControl, ListingTrait } from './row.js';

/**
 * One group of rows on stage: a listed directory, a query's answer, a
 * study's series. A flat listing passes one.
 *
 * @example
 * ```ts
 * const blocks: ListingBlock<FileRow>[] = listings.map((listing: FsListing): ListingBlock<FileRow> => this.block_build(listing));
 * ```
 */
export interface ListingBlock<T> {
  /** Names the block, so a repaint can tell blocks apart. */
  key: string;
  /** What heads the block, when something does. */
  header?: HTMLElement;
  /** Rows drawn before the ordered rows and outside the order: never sorted, filtered, counted, selected or given verbs. A browser's `..` is one. */
  lead?: ReadonlyArray<T>;
  /** The rows the order governs. */
  rows: ReadonlyArray<T>;
}

/**
 * Where a pane's listing chrome is found.
 *
 * Every pane already follows one convention with a per-pane prefix:
 * `.pane-state` is common, and the mode-frame blocks are `<prefix>-filter`
 * and `<prefix>-select`. The façade finds them itself from the root, so
 * the pane writes no lookups. The row zone is not found this way: it is
 * declared (`rowZone`), because declaring it changes the grid.
 *
 * @example
 * ```ts
 * const chrome: ListingChrome | undefined = declaration.chrome;
 * ```
 */
export interface ListingChrome {
  /** The element the chrome lives under (the pane, or a stamped body that carries its own frame). */
  root: HTMLElement;
  /** The pane's block prefix (`files`, `runs`, `pacs`). */
  prefix: string;
}

/**
 * What the façade knows when it writes the state line.
 *
 * Typed rather than positional: a list of strings would be one more thing
 * whose order two sides have to agree on.
 *
 * @example
 * ```ts
 * state: (parts: ListingStateParts): string => this.stateLine_compose(parts),
 * ```
 */
export interface ListingStateParts {
  /** The order's own summary (`FILTERED n/m`), or empty. */
  filter: string;
  /** Whether SELECT is on. */
  selecting: boolean;
  /** How many rows are selected. */
  selected: number;
  /** How many of those are on stage under the filter. */
  shown: number;
  /** Columns standing aside because the pane is too narrow for them all. */
  shed?: number;
}

/**
 * The verbs a row may be given, and where they are held.
 *
 * On a listing without a row zone, declaring actions is what mints the
 * action track: a fixed column, on every row, reserved whether or not the
 * row is indicated. On a listing that declares a row zone the verbs leave
 * the row for the frame and no track is minted, so `width` is not read.
 * A listing that declares no actions keeps its single click.
 *
 * @example
 * ```ts
 * public actions_declare(actions: ListingActions<T> | null): void {
 * ```
 */
export interface ListingActions<T> {
  /** The track's CSS grid track (`21em`). Required unless the listing routes its verbs to a row zone. */
  width?: string;
  /** The verbs for one row. A row offered none keeps its single click: there is nothing to indicate before acting on it. */
  of: (row: T) => ReadonlyArray<ListingAction<T>>;
  /** Draw every row's verbs at once rather than on indication; the click then activates, as with no actions at all. */
  always?: boolean;
}

/**
 * A pane's own row-level concerns: state that marks a row rather than a
 * column (a refused read, an arrival), and anything else it wants on the
 * element.
 *
 * @example
 * ```ts
 * row?: ListingRowBuild<T>;
 * ```
 */
export interface ListingRowBuild<T> {
  /** Extra classes for the row element. */
  className?: (row: T) => string;
  /** Runs on the built row: title, dataset, whatever. */
  decorate?: (element: HTMLElement, row: T) => void;
  /**
   * Extra classes for the GROUP a row heads when the level has a child:
   * the wrapper holding the row and, while the row is open, its level.
   */
  groupClassName?: (row: T) => string;
}

/**
 * What a selection may be told to do.
 *
 * @example
 * ```ts
 * selection?: ListingSelection<T>;
 * ```
 */
export interface ListingSelection<T> {
  /** The verbs for the current selection, as key/row pairs in selection order. */
  verbs: (rows: ReadonlyArray<[string, T]>) => ReadonlyArray<ListingAction<void>>;
}

/**
 * A level beneath a level: one row's children, listed under it when the
 * row is open.
 *
 * The child's row type is its own and never leaks into the parent's
 * declaration — `level_visit` hands both halves to a visitor generic in
 * that type, which is how the façade builds the child level without
 * either side naming the other's rows. Make one with `listingChild_declare`.
 *
 * @example
 * ```ts
 * ): ListingChild<T> {
 * ```
 */
export interface ListingChild<T> {
  level_visit<R>(visitor: <C>(of: (row: T) => ReadonlyArray<C>, declaration: ListingLevel<C>) => R): R;
}

/**
 * Declares a child level.
 *
 * @param of - One row's children.
 * @param declaration - How the children list.
 * @returns The child, ready for a parent's `child`.
 *
 * @example
 * ```ts
 * child: listingChild_declare(
 * ```
 */
export function listingChild_declare<T, C>(
  of: (row: T) => ReadonlyArray<C>,
  declaration: ListingLevel<C>,
): ListingChild<T> {
  return {
    level_visit<R>(visitor: <X>(of: (row: T) => ReadonlyArray<X>, declaration: ListingLevel<X>) => R): R {
      return visitor(of, declaration);
    },
  };
}

/**
 * What every level of a listing declares: the shape of its rows.
 *
 * @example
 * ```ts
 * level_visit<R>(visitor: <C>(of: (row: T) => ReadonlyArray<C>, declaration: ListingLevel<C>) => R): R;
 * ```
 */
export interface ListingLevel<T> {
  /** The columns, in cap order; each carries its track. */
  traits: ReadonlyArray<ListingTrait<T>>;
  /** A row's identity, the string everything else is keyed by. */
  key: (row: T) => string;
  /**
   * What the KERNEL calls this row — a path, an id — when it is a row the
   * session can number.
   *
   * A row of the session's last answer can be named by the number beside
   * it (`gather add @2,3`), and a level that says how its rows are
   * addressed gets an index pill as its leading column. The pill is found
   * by ADDRESS rather than by counting down the screen, so a sorted or
   * filtered listing still shows each row the number `@N` would actually
   * reach. A level that declares none has no pills, which is the honest
   * default: a row nothing can name must not wear a number.
   */
  address?: (row: T) => string | undefined;
  /** The row verbs, when there are any. */
  actions?: ListingActions<T>;
  /** What activating a row does. With a child level the row also folds open or closed. */
  activate?: (row: T) => void;
  /** Whether a row answers a click at all; absent means every row does. A level with a control says this in the control's `row_opens` instead. */
  activatable?: (row: T) => boolean;
  /** Told when a row is indicated (a regard write). */
  indicated?: (row: T) => void;
  /** The pane's own row-level concerns. */
  row?: ListingRowBuild<T>;
  /** The initial sort, when the level has a natural one. */
  defaultSort?: { key: string; dir: 'asc' | 'desc' };
  /**
   * Filter terms that are not columns: `key:text` keeps the rows whose value
   * holds the text, and a bare word searches them too (the runs roster's
   * `tag:`, whose tags are marks beside the title rather than a column).
   */
  terms?: ReadonlyArray<RosterTerm<T>>;
  /** The level beneath this one, if any. */
  child?: ListingChild<T>;
  /**
   * The row's CONTROL: the cell that activates it — folds it, on a level
   * with a child; enters or opens it, on one that replaces the listing. The
   * façade mints its column after the index pill and draws its cell the
   * same way on every listing (`controlTrait_build`): a capsule when the
   * row opens, its glyph bare when it opens nothing. Navigating and
   * selecting are two intents and must not share a gesture: a press in this
   * cell activates the row and nothing else — no indication, no verbs, the
   * field stays lit — while a press anywhere else on the row indicates it
   * and does not activate. A row the control says opens nothing answers no
   * click at all, so a level with a control declares no `activatable`.
   * Absent, a folding row's click folds and indicates at once, and a
   * replacing row keeps click-indicates, double-click-goes.
   */
  control?: ListingControl<T>;
}

/**
 * The root level, plus what only the root has: where it mounts, what
 * chrome it binds, whether it selects, how its state line reads.
 *
 * @example
 * ```ts
 * private readonly declaration: ListingDeclaration<T>;
 * ```
 */
export interface ListingDeclaration<T> extends ListingLevel<T> {
  /** The listing region: the frame seats at its head, the field opens beneath. */
  mount: HTMLElement;
  /** Where `--roster-cols` is written. Defaults to the mount; a pane whose form stands on the same grid outside the mount names an ancestor of both. */
  gridHost?: HTMLElement;
  /** The pane's chrome, when it has any to bind. */
  chrome?: ListingChrome;
  /** Where the caps row lives: once in the frame (`root`), or minted afresh at the head of every block (`each`). */
  caps?: 'root' | 'each';
  /** The frame's row zone, where a row's verbs live. A listing whose mount stands in a framed field (a `.mode-frame` beside it) gets one MINTED there by the façade and need declare nothing; this names one explicitly for a mount framed some other way. With a zone no level mints an action track — a row keeps its columns and the expanse grows into the freed width — and the indicated row's verbs are drawn in the zone, one beneath another as the frame's other blocks are, with the readout under them; a selection's verbs ride the same zone. Verbs arriving in the zone open the frame it stands on; the last of them leaving retracts it, unless the operator has since pressed something else on the frame; and the frame retracting (Esc, the strip, a touch on the field) un-indicates the row, so an indicated row and an open frame are one state. A listing with no frame at all keeps the in-row track. A listing that selects must have a zone: a selection's verbs have nowhere else to go. */
  rowZone?: HTMLElement;
  /** Declared when the listing can select. */
  selection?: ListingSelection<T>;
  /** Composes the state line from the façade's parts; a pane prepends its own words here. Null leaves the span untouched. */
  state?: (parts: ListingStateParts) => string | null;
  /**
   * What the field says when blocks were set but hold no rows: an answer
   * with nothing in it, which is a fact worth a line, as against no answer
   * yet, which is silence. Absent, the field is simply empty.
   */
  empty?: () => HTMLElement;
  /**
   * What the field says when rows were set but the filter keeps every one
   * of them off stage: a pane that can do something about a miss (ask the
   * session for what the filter names) says so here, given the filter's
   * text. Absent, the field is simply empty under `FILTERED 0/n`.
   */
  filteredEmpty?: (text: string) => HTMLElement;
  /**
   * What a press on the frame's REFRESH block does: the pane asks its
   * source again, bypassing whatever the session remembers. Absent, the
   * block (when the markup has one) does nothing.
   */
  refresh?: () => void;
}

/**
 * Draws a block some other way than the grid — cards, previews. The
 * façade still opens the field, orders the rows and seats the frame; the
 * painter draws what it is given, rows already in order.
 */
export type ListingPainter<T> = (block: ListingBlock<T>, into: HTMLElement) => void;
