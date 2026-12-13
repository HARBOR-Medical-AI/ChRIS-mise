/**
 * @file One level of a listing: its rows drawn, ordered, filtered, indicated and selected, its children seated beneath its rows (the listing façade's levels, listing.ts).
 *
 * Key components:
 * - `Level`: one level of a listing.
 * - `indexTrait_build`: the index pill's trait.
 *
 * Typical usage:
 * ```ts
 * const root: Level<FileRow> = new Level<FileRow>(declaration, host, null);
 * ```
 *
 * Dependencies: the declaration (declaration.ts), the row's parts (row.ts), the order (order.ts), the columns (columns.ts).
 *
 * @module
 */
import { track_isExpanse } from './columns.js';
import type { ListingActions, ListingChild, ListingLevel } from './declaration.js';
import { handle_render, numberedHandle_find, type NumberedHandle } from './numbering.js';
import { RosterOrder } from './order.js';
import { actionCell_build, control_opens, controlTrait_build, pressTrait_build, expansion_isOpen, expansion_toggle, leadingCells_count, listingRow_build, track_isFixed, traitColumns_map, traitValue_make, type Expansion, type ListingAction, type ListingTrait } from './row.js';

/**
 * What a parent level asks of the level beneath it, with the child's row
 * type erased.
 */
interface ChildSeat<T> {
  /** Passes the filter text down; every level reads the one strip. */
  filter_set(text: string): void;
  /** Passes a sort down; a key names its level and the others ignore it. */
  sort_set(key: string, dir: 'asc' | 'desc'): void;
  /** Whether any of a row's children survive the filter. */
  survives(parent: T): boolean;
  /** Draws a row's children beneath it. */
  render(parent: T, into: HTMLElement, whole: boolean): void;
  /** Drops everything it held about the rows last drawn. */
  forget(): void;
  /** Sets which rows are open at a depth beneath this seat's level. */
  open_set(depth: number, keys: ReadonlyArray<string>): void;
  /** Closes every row at every depth beneath. */
  open_clear(): void;
  /** The template at a depth beneath this seat's level. */
  template_select(depth: number): string;
}

/**
 * What a level asks of the listing that holds it.
 *
 * @example
 * ```ts
 * private readonly host: LevelHost;
 * ```
 */
export interface LevelHost {
  /** Repaints the whole listing on the next frame. */
  repaint(): void;
  /**
   * Whether the listing routes its verbs to a row zone, so no level mints
   * a track and every level's indication is drawn in the one zone.
   */
  framed(): boolean;
  /** Whether this row's activation is still in flight. */
  activating_is(key: string): boolean;
  /** Acknowledges a press: lights the row and says OPENING on the bar. */
  activation_begin(key: string, element: HTMLElement | null, name: string): void;
  /** Draws the indicated row's verbs in the row zone; none empties it. */
  zoneVerbs_set(capsules: ReadonlyArray<Node>): void;
  /** Says something beneath the zone's verbs, about the indicated row. */
  zoneReadout_set(text: string | Node): void;
  /**
   * A level indicated a row: the listing holds ONE indication across its
   * levels, so the level that held it before stands down quietly, and the
   * listing can restore this one after a repaint.
   */
  indication_claim(claim: IndicationClaim): void;
  /** A level stood its row down of its own accord (or had nothing). */
  indication_release(level: object): void;
}

/**
 * The one indication a listing holds, whichever level holds it.
 *
 * @example
 * ```ts
 * private claim: IndicationClaim | null = null;
 * ```
 */
export interface IndicationClaim {
  /** The level holding it, as an identity. */
  level: object;
  /** The indicated row's key at that level. */
  key: string;
  /** Stands the row down quietly: class off, cell emptied, no callbacks and no zone change — the claim that replaces it draws. */
  drop: () => void;
  /** Indicates the same row again without telling the pane, after a repaint or a stage change; false when the row has left. */
  restore: () => boolean;
}

/**
 * How a level's click gathers a row while SELECT is on. Only the root
 * level selects; a level beneath has none and its rows indicate or
 * activate as they would otherwise.
 */
type LevelSelect<T> = ((key: string, row: T) => boolean) | null;

/**
 * The index trait a level with addressable rows leads with.
 *
 * @returns The synthesized leading trait.
 */
function indexTrait_build<T>(address?: (row: T) => string | undefined): ListingTrait<T> {
  return {
    key: 'index',
    label: '',
    className: 'listing-index-cell',
    width: '5.2rem',
    capped: false,
    cell: (row: T): HTMLElement => {
      const pill: HTMLElement = document.createElement('span');
      pill.className = 'listing-index';
      const held: string | undefined = address?.(row);
      if (held !== undefined) pill.dataset['address'] = held;
      const handle: NumberedHandle | undefined = held === undefined ? undefined : numberedHandle_find(held);
      if (handle !== undefined) {
        pill.textContent = handle_render(handle);
        pill.classList.add('numbered');
      }
      return pill;
    },
  };
}

/**
 * One level of a listing: its order, its rows on stage, its indication,
 * and the level beneath it. The root listing is one of these with chrome
 * and a selection around it.
 *
 * @example
 * ```ts
 * this.level = new Level<T>(
 * ```
 */
export class Level<T> {
  private declaration: ListingLevel<T>;
  private readonly host: LevelHost;
  private readonly select: LevelSelect<T>;
  public readonly order: RosterOrder<T>;
  public template: string;
  private readonly child: ChildSeat<T> | null;
  private readonly expansion: Expansion;
  /** Every row on stage, by key. */
  private readonly rowsByKey: Map<string, HTMLElement> = new Map();
  /** Every row's data, by key, for verbs and callbacks. */
  private readonly dataByKey: Map<string, T> = new Map();
  /** Every row's action cell, by key, so indicating fills one. */
  private readonly cellsByKey: Map<string, HTMLElement> = new Map();
  /** Rows drawn outside the order: no verbs, no selection. */
  private readonly leadKeys: Set<string> = new Set();
  private indicated: string | null = null;
  /** How many levels above this one: the root is 0. */
  private readonly depth: number;

  /**
   * @param declaration - The level's shape.
   * @param host - The listing holding it.
   * @param capsInRoot - Whether this level's frame carries a caps row.
   * @param select - Gathers a clicked row while SELECT is on, returning
   *   true when it did; null for a level that never selects.
   * @param depth - How many levels above this one; the root is 0.
   */
  constructor(declaration: ListingLevel<T>, host: LevelHost, capsInRoot: boolean, select: LevelSelect<T>, depth: number = 0) {
    // A level whose rows the kernel can name leads with an index pill. The
    // façade mints the column so every listing wears it the same way, and
    // so a pane gains it by saying how its rows are addressed rather than
    // by drawing a number itself.
    // EVERY level leads with the index column: a listing is a numbered
    // thing whether or not the session can reach into it, and a column
    // that appeared only on some listings would move the geometry between
    // panes. What an address buys is the LIT number — the one `@N` takes.
    // A declared control is minted the same way, after the pill: one
    // column, one cell, drawn alike on every listing.
    if (declaration.control !== undefined && declaration.activatable !== undefined) {
      throw new Error('listing level declares a control and activatable: the control\'s row_opens says whether a row opens');
    }
    declaration = {
      ...declaration,
      traits: [indexTrait_build(declaration.address), ...(declaration.control === undefined ? [] : [controlTrait_build(declaration.control)]), ...declaration.traits.map(pressTrait_build)],
    };
    this.declaration = declaration;
    this.host = host;
    this.select = select;
    this.depth = depth;
    this.template = listingTemplate_build(declaration.traits, this.trackActions_get(), this.sized);
    const capped: ReadonlyArray<ListingTrait<T>> = declaration.traits.filter(
      (trait: ListingTrait<T>): boolean => trait.capped !== false,
    );
    this.order = new RosterOrder<T>(
      traitColumns_map(capped),
      traitValue_make(declaration.traits),
      (): void => this.host.repaint(),
      declaration.defaultSort,
      leadingCells_count(declaration.traits),
      capsInRoot,
      declaration.terms ?? [],
    );
    this.expansion = { mode: declaration.child === undefined ? 'replace' : 'fold', open: new Set<string>() };
    this.child = declaration.child === undefined ? null : this.childSeat_build(declaration.child);
    if (this.child !== null) {
      const seat: ChildSeat<T> = this.child;
      this.order.filterChange_observe((text: string): void => seat.filter_set(text));
    }
  }

  /** Builds the level beneath this one, its row type kept to itself. */
  private childSeat_build(child: ListingChild<T>): ChildSeat<T> {
    return child.level_visit(<C>(of: (row: T) => ReadonlyArray<C>, declaration: ListingLevel<C>): ChildSeat<T> => {
      const level: Level<C> = new Level<C>(declaration, this.host, false, null, this.depth + 1);
      return {
        filter_set: (text: string): void => level.filter_set(text),
        sort_set: (key: string, dir: 'asc' | 'desc'): void => level.sort_set(key, dir),
        survives: (parent: T): boolean => level.anyMatch(of(parent)),
        render: (parent: T, into: HTMLElement, whole: boolean): void => {
          const element: HTMLElement = document.createElement('div');
          element.className = 'listing-level';
          // The stylesheet indents by depth, never by which pane this is.
          element.dataset['depth'] = String(this.depth + 1);
          element.style.setProperty('--roster-cols', level.template);
          element.appendChild(level.order.caps_mint());
          level.rows_draw(of(parent), [], element, whole);
          into.appendChild(element);
        },
        forget: (): void => level.forget(),
        open_set: (depth: number, keys: ReadonlyArray<string>): void => level.open_set(depth, keys),
        open_clear: (): void => level.open_clear(),
        template_select: (depth: number): string => level.template_select(depth),
      };
    });
  }

  /**
   * Declares, or withdraws, the row verbs after construction.
   *
   * A surface declares what a row may do once it knows, which is after
   * the pane exists; a browser given no verbs keeps its single click and
   * spends no track. The template follows the declaration.
   *
   * @param actions - The verbs and their track, or null for none.
   *
   * @example
   * ```ts
   * this.level.actions_set(actions);
   * ```
   */
  public actions_set(actions: ListingActions<T> | null): void {
    this.declaration = { ...this.declaration, ...(actions === null ? { actions: undefined } : { actions }) };
    this.template = listingTemplate_build(this.traits_shown(), this.trackActions_get(), this.sized);
  }

  /** The columns standing aside because the pane is too narrow (their keys). */
  public readonly shed: Set<string> = new Set();

  /**
   * The traits on stage: every declared one but those standing aside.
   *
   * @example
   * ```ts
   * this.template = listingTemplate_build(this.traits_shown(), this.trackActions_get(), this.sized);
   * ```
   */
  public traits_shown(): ReadonlyArray<ListingTrait<T>> {
    return this.shed.size === 0 ? this.declaration.traits : this.declaration.traits.filter((trait: ListingTrait<T>): boolean => !this.shed.has(trait.key));
  }

  /**
   * Which columns stand aside, and the template without them.
   *
   * @param keys - The trait keys to set aside.
   *
   * @example
   * ```ts
   * this.level.shed_set(keys);
   * ```
   */
  public shed_set(keys: ReadonlyArray<string>): void {
    this.shed.clear();
    for (const key of keys) this.shed.add(key);
    this.template = listingTemplate_build(this.traits_shown(), this.trackActions_get(), this.sized);
  }

  /**
   * The keys that may stand aside, in the order they give way (rank 1 first).
   *
   * @example
   * ```ts
   * const order: string[] = this.level.shedOrder();
   * ```
   */
  public shedOrder(): string[] {
    return this.declaration.traits
      .filter((trait: ListingTrait<T>): boolean => trait.shed !== undefined)
      .sort((a: ListingTrait<T>, b: ListingTrait<T>): number => (a.shed as number) - (b.shed as number))
      .map((trait: ListingTrait<T>): string => trait.key);
  }

  /**
   * A trait's cap label, for naming what stood aside.
   *
   * @example
   * ```ts
   * const shed: string[] = [...this.level.shed].map((key: string): string => this.level.label_find(key));
   * ```
   */
  public label_find(key: string): string {
    return this.declaration.traits.find((trait: ListingTrait<T>): boolean => trait.key === key)?.label ?? key;
  }

  /** The columns sized by hand, trait key → px; the template follows (columns.ts). */
  public readonly sized: Map<string, number> = new Map();

  /**
   * Sizes one column (null gives it back to its declaration) and rewrites the template.
   *
   * @example
   * ```ts
   * this.level.column_size(key, px);
   * ```
   */
  public column_size(key: string, px: number | null): void {
    if (px === null) this.sized.delete(key); else this.sized.set(key, px);
    this.template = listingTemplate_build(this.traits_shown(), this.trackActions_get(), this.sized);
  }

  /**
   * The declared track of a trait, for its floor.
   *
   * @example
   * ```ts
   * expanse_is: (key: string): boolean => track_isExpanse(this.level.track_find(key) ?? ''),
   * ```
   */
  public track_find(key: string): string | null {
    return this.declaration.traits.find((trait: ListingTrait<T>): boolean => trait.key === key)?.width ?? null;
  }

  /**
   * The trait keys, in grid order.
   *
   * @example
   * ```ts
   * for (const [key, px] of columns_read(columnStore_default(), this.columnsPrefix, this.level.traitKeys())) {
   * ```
   */
  public traitKeys(): string[] {
    return this.declaration.traits.map((trait: ListingTrait<T>): string => trait.key);
  }

  /**
   * The expanse trait's key and track, when the level declares one.
   *
   * @example
   * ```ts
   * const expanse: { key: string; width: string } | null = this.level.expanse_find();
   * ```
   */
  public expanse_find(): { key: string; width: string } | null {
    const expanse: ListingTrait<T> | undefined = this.declaration.traits.find((trait: ListingTrait<T>): boolean => track_isExpanse(trait.width ?? ''));
    return expanse === undefined ? null : { key: expanse.key, width: expanse.width ?? '' };
  }

  /**
   * The actions the grid must make room for: the declared ones on a
   * listing whose verbs live on the row, none on a listing whose verbs
   * ride the frame's row zone.
   */
  private trackActions_get(): ListingActions<T> | undefined {
    return this.host.framed() ? undefined : this.declaration.actions;
  }

  /**
   * Sets this level's filter text and passes it beneath.
   *
   * @example
   * ```ts
   * this.listing.filter_set(text);
   * ```
   */
  public filter_set(text: string): void {
    this.order.filter_set(text, false);
  }

  /**
   * Sorts this level and every level beneath by a key each may ignore.
   *
   * @example
   * ```ts
   * if (detail.op === 'sort') this.level.sort_set(detail.key, detail.dir ?? 'asc');
   * ```
   */
  public sort_set(key: string, dir: 'asc' | 'desc'): void {
    this.order.sort_set(key, dir);
    this.child?.sort_set(key, dir);
  }

  /**
   * Sets which rows are open at a depth counted from this level (0 = here).
   *
   * @param depth - Levels beneath this one.
   * @param keys - The keys to hold open there; every other row closes.
   *
   * @example
   * ```ts
   * this.listing.open_set(0, [lone.key]);
   * ```
   */
  public open_set(depth: number, keys: ReadonlyArray<string>): void {
    if (depth === 0) {
      this.expansion.open.clear();
      if (this.expansion.mode === 'fold') for (const key of keys) this.expansion.open.add(key);
      return;
    }
    this.child?.open_set(depth - 1, keys);
  }

  /**
   * Closes every row at this level and every level beneath.
   *
   * @example
   * ```ts
   * this.listing.open_clear();
   * ```
   */
  public open_clear(): void {
    this.expansion.open.clear();
    this.child?.open_clear();
  }

  /**
   * The grid template at a depth counted from this level (0 = here).
   *
   * @param depth - Levels beneath this one.
   * @returns The template.
   * @throws {Error} When no level exists at that depth.
   *
   * @example
   * ```ts
   * return this.level.template_select(depth);
   * ```
   */
  public template_select(depth: number): string {
    if (depth === 0) return this.template;
    if (this.child === null) throw new Error(`no listing level at depth ${this.depth + depth}`);
    return this.child.template_select(depth - 1);
  }

  /**
   * Whether any row of a set survives the filter, at this level or beneath.
   *
   * @example
   * ```ts
   * survives: (parent: T): boolean => level.anyMatch(of(parent)),
   * ```
   */
  public anyMatch(rows: ReadonlyArray<T>): boolean {
    return rows.some((row: T): boolean => this.order.matches(row) || (this.child?.survives(row) ?? false));
  }

  /**
   * Whether the filter is empty, so every row is whole.
   *
   * @example
   * ```ts
   * const whole: boolean = this.level.filter_isEmpty();
   * ```
   */
  public filter_isEmpty(): boolean {
    return this.order.state_get().filter.length === 0;
  }

  /**
   * The rows the order keeps, in order.
   *
   * @param rows - The rows.
   * @param whole - Whether every row is kept regardless of the filter (the
   *   parent matched, so its children all show).
   * @returns The kept rows, sorted.
   *
   * @example
   * ```ts
   * const kept: T[] = this.level.rows_keep(block.rows, whole);
   * ```
   */
  public rows_keep(rows: ReadonlyArray<T>, whole: boolean): T[] {
    const kept: T[] = whole
      ? [...rows]
      : rows.filter((row: T): boolean => this.order.matches(row) || (this.child?.survives(row) ?? false));
    return this.order.sorted(kept);
  }

  /**
   * Drops everything held about the rows last drawn.
   *
   * @example
   * ```ts
   * this.level.forget();
   * ```
   */
  public forget(): void {
    this.rowsByKey.clear();
    this.dataByKey.clear();
    this.cellsByKey.clear();
    this.leadKeys.clear();
    this.indicated = null;
    this.child?.forget();
  }

  /**
   * Whether a parent row is open: explicitly expanded, or kept open because
   * an active filter matched a descendant row beneath it.
   *
   * @param row - The parent row.
   * @param key - The parent row's key.
   * @returns True when the row's group should open and render its children.
   */
  private row_isOpen(row: T, key: string): boolean {
    // A filter that hides its own matches behind a fold is a filter that
    // did not answer: a row kept only because a CHILD matched opens, so
    // what the filter found is what the operator sees — and what a verb
    // reading the field then acts on.
    const survivesByChild: boolean = this.order.filterText_get() !== ''
      && !this.order.matches(row)
      && (this.child?.survives(row) ?? false);
    return expansion_isOpen(this.expansion, key) || survivesByChild;
  }

  /**
   * Draws lead rows, then the kept rows in order, each open row followed
   * by its children.
   *
   * @param rows - The rows the order governs.
   * @param lead - Rows drawn first and outside the order.
   * @param into - The element rows are appended to.
   * @param whole - Whether every row is kept regardless of the filter.
   * @returns How many governed rows were drawn.
   *
   * @example
   * ```ts
   * shown += this.level.rows_draw(block.rows, block.lead ?? [], rows, whole);
   * ```
   */
  public rows_draw(rows: ReadonlyArray<T>, lead: ReadonlyArray<T>, into: HTMLElement, whole: boolean): number {
    for (const row of lead) into.appendChild(this.row_build(row, true));
    const kept: T[] = this.rows_keep(rows, whole);
    for (const row of kept) {
      const element: HTMLElement = this.row_build(row, false);
      if (this.child === null) {
        into.appendChild(element);
        continue;
      }
      // A row that heads a level is wrapped with it: the group is the
      // thing that opens and closes, and a stylesheet or a scenario can
      // address "this study and its series" as one element.
      const key: string = this.declaration.key(row);
      const open: boolean = this.row_isOpen(row, key);
      const group: HTMLElement = document.createElement('div');
      const own: string | undefined = this.declaration.row?.groupClassName?.(row);
      group.className = `listing-group${open ? ' listing-open' : ''}${own === undefined || own === '' ? '' : ` ${own}`}`;
      group.appendChild(element);
      if (open) {
        element.classList.add('listing-open');
        this.child.render(row, group, whole || this.order.matches(row));
      }
      into.appendChild(group);
    }
    return kept.length;
  }

  /**
   * Builds one row: a cell per trait, then the action track when actions
   * are declared and live on the row, then the pane's own decoration; and
   * wires the click.
   *
   * @param row - The row's data.
   * @param lead - Whether the row stands outside the order.
   * @returns The row element.
   */
  private row_build(row: T, lead: boolean): HTMLElement {
    const declaration: ListingLevel<T> = this.declaration;
    const key: string = declaration.key(row);
    const framed: boolean = this.host.framed();
    const element: HTMLElement = listingRow_build(row, this.traits_shown(), {
      className: (data: T): string => {
        const own: string | undefined = declaration.row?.className?.(data);
        return own === undefined || own === '' ? 'listing-row' : `listing-row ${own}`;
      },
      decorate: (built: HTMLElement, data: T): void => {
        built.dataset['key'] = key;
        if (declaration.actions !== undefined && !framed) {
          // The track is on EVERY row, lead rows included, and empty until
          // the row is indicated: what changes on indication is what the
          // track holds, never the geometry around it.
          const cell: HTMLSpanElement = document.createElement('span');
          cell.className = 'listing-actions';
          if (!lead && declaration.actions.always === true) {
            cell.replaceChildren(...actionCell_build(data, declaration.actions.of(data)).childNodes);
          }
          built.appendChild(cell);
          this.cellsByKey.set(key, cell);
        }
        declaration.row?.decorate?.(built, data);
      },
    });
    this.rowsByKey.set(key, element);
    this.dataByKey.set(key, row);
    if (lead) {
      this.leadKeys.add(key);
      // A lead row stands outside the order — `..` is not the first thing
      // in the listing, it is the way out of it — so the counter skips it.
      element.classList.add('listing-lead');
    }
    const opens: boolean = declaration.control === undefined ? declaration.activatable?.(row) !== false : control_opens(declaration.control, row);
    if (!opens) return element;
    element.classList.add('listing-activatable');
    // Only a row with verbs to hide learns the split; one offered none —
    // a directory the browser enters, say, or its `..` — has nothing to
    // indicate before acting on it, and asking for a second click while
    // offering nothing for the first is a worse bargain than the one it
    // replaced. A lead row is judged the same way: `..` is offered
    // nothing and keeps one click; `.` is offered the place's verbs.
    const splits: boolean = declaration.actions !== undefined
      && declaration.actions.always !== true
      && declaration.actions.of(row).length > 0;
    // A row that FOLDS stays on stage when activated, so its click can
    // do both: open or close it, and indicate it. A row that replaces
    // the listing cannot — going and staying are different gestures.
    const folds: boolean = !lead && this.child !== null;
    // With a control declared, the two intents are kept apart on the row
    // itself: the control's cell activates (folds, enters, opens) and
    // nothing else; the rest of the row indicates and does not activate.
    const controlCell: HTMLElement | null = this.controlCell_find(element);
    element.addEventListener('click', (event: Event): void => {
      if (!lead && this.select !== null && this.select(key, row)) return;
      if (activator_isHit(event.target, controlCell)) {
        // Entering or opening moves on, so whatever was indicated stands
        // down first (as it does on a double-click) and the frame it held
        // open retracts; a fold stays on stage and keeps its indication.
        if (!folds) this.row_indicate(null);
        this.row_activate(row, key, lead);
        return;
      }
      if (!splits) {
        this.row_activate(row, key, lead);
        return;
      }
      // A click says "this one"; a double-click says "go". Only a listing
      // that hides verbs until a row is indicated needs the split.
      this.row_indicate(key);
      if (folds && controlCell === null) this.row_activate(row, key, false);
    });
    if (splits && !folds) {
      element.addEventListener('dblclick', (): void => {
        // The click that opened the double-click indicated the row;
        // activating moves on, so the indication goes too.
        this.row_indicate(null);
        this.row_activate(row, key, lead);
      });
    }
    return element;
  }

  /**
   * The control's cell on a built row; null when the level declares none.
   *
   * @param element - The row.
   * @returns The control cell, or null.
   */
  private controlCell_find(element: HTMLElement): HTMLElement | null {
    if (this.declaration.control === undefined) return null;
    return element.querySelector<HTMLElement>(':scope > .listing-control');
  }

  /** Activates a row: folds it when it has children, and tells the pane. */
  private row_activate(row: T, key: string, lead: boolean): void {
    if (!lead && this.child !== null) {
      expansion_toggle(this.expansion, key);
      this.host.repaint();
      this.declaration.activate?.(row);
      return;
    }
    // The press is acknowledged before anything answers: the row lights
    // `activating`, the rest dims as for an indicated row, the capsule
    // works, and the bar reads OPENING <name> until the listing lands or a
    // refusal returns. A second press on the same row while it is in
    // flight is absorbed (the double-press of impatience is not two
    // navigations); a press on another row replaces the intent.
    if (this.host.activating_is(key)) return;
    this.host.activation_begin(key, this.rowsByKey.get(key) ?? null, rowName_derive(key));
    this.declaration.activate?.(row);
  }

  /**
   * Indicates one row: its verbs fill its own track — or the frame's row
   * zone, on a listing that routes them there — and the previously
   * indicated row's verbs go.
   *
   * @param key - The row's key, or null to indicate nothing.
   *
   * @example
   * ```ts
   * this.listing.row_indicate(entry === null ? null : String(entry.id));
   * ```
   */
  public row_indicate(key: string | null, quiet: boolean = false): void {
    const framed: boolean = this.host.framed();
    this.indication_drop();
    if (key === null) {
      this.host.indication_release(this);
      return;
    }
    const row: T | undefined = this.dataByKey.get(key);
    const element: HTMLElement | undefined = this.rowsByKey.get(key);
    if (row === undefined || element === undefined) {
      this.host.indication_release(this);
      return;
    }
    this.indicated = key;
    element.classList.add('listing-indicated');
    const offered: ReadonlyArray<ListingAction<T>> = this.declaration.actions?.of(row) ?? [];
    // The claim goes in before the zone is drawn, so the level that held
    // the indication before has stood down by the time the verbs land.
    this.host.indication_claim({
      level: this,
      key,
      drop: (): void => this.indication_drop(),
      restore: (): boolean => {
        if (!this.rowsByKey.has(key)) return false;
        this.row_indicate(key, true);
        return true;
      },
    });
    if (framed) {
      this.host.zoneVerbs_set([...actionCell_build(row, offered).childNodes]);
    } else {
      const cell: HTMLElement | undefined = this.cellsByKey.get(key);
      if (cell !== undefined && offered.length > 0) {
        cell.replaceChildren(...actionCell_build(row, offered).childNodes);
      }
    }
    if (!quiet) this.declaration.indicated?.(row);
  }

  /**
   * Stands the indicated row down quietly: its light off, its cell
   * emptied, nothing told and the zone untouched — for a claim another
   * level is taking, or a row about to be indicated again.
   */
  private indication_drop(): void {
    if (this.indicated === null) return;
    this.cellsByKey.get(this.indicated)?.replaceChildren();
    this.rowsByKey.get(this.indicated)?.classList.remove('listing-indicated');
    this.indicated = null;
  }

  /**
   * The key this level indicates, or null.
   *
   * @example
   * ```ts
   * const key: string | null = this.listing.indicated_get();
   * ```
   */
  public indicated_get(): string | null {
    return this.indicated;
  }

  /**
   * Shows a readout beside an indicated row's verbs; dropped when the
   * operator has moved on.
   *
   * @param key - The row the readout belongs to.
   * @param text - What to say beside the verbs.
   *
   * @example
   * ```ts
   * this.listing.readout_show(String(feedId), text);
   * ```
   */
  public readout_show(key: string, text: string | Node): void {
    if (this.indicated !== key) return;
    if (this.host.framed()) {
      this.host.zoneReadout_set(text);
      return;
    }
    const cell: HTMLElement | undefined = this.cellsByKey.get(key);
    if (cell === undefined) return;
    const readout: HTMLSpanElement = document.createElement('span');
    readout.className = 'listing-readout';
    readout.append(text);
    cell.querySelector('.listing-readout')?.remove();
    cell.appendChild(readout);
  }

  /**
   * A row's element, when it is on stage.
   *
   * @example
   * ```ts
   * this.listing.row_element(String(feed.id))?.classList.toggle('feedlist-arrived', this.arrivals.has(feed.id));
   * ```
   */
  public row_element(key: string): HTMLElement | null {
    return this.rowsByKey.get(key) ?? null;
  }

  /**
   * The keys of the governed rows on stage.
   *
   * @example
   * ```ts
   * for (const key of this.level.keysOnStage_list()) {
   * ```
   */
  public keysOnStage_list(): string[] {
    return [...this.rowsByKey.keys()].filter((key: string): boolean => !this.leadKeys.has(key));
  }
}

/**
 * Validates that a listing trait declares a fixed CSS track width.
 *
 * @param trait - The column trait declaration.
 * @throws {Error} When the trait declares no width or a content-sized track.
 */
function traitWidth_validate<T>(trait: ListingTrait<T>): void {
  if (trait.width === undefined || trait.width.trim() === '') {
    throw new Error(`listing trait '${trait.key}' declares no width`);
  }
  if (!track_isFixed(trait.width)) {
    throw new Error(`listing trait '${trait.key}' declares a content-sized track '${trait.width.trim()}': a row is its own grid, so a track sized to its content sizes per row and jogs every column after it`);
  }
}

/**
 * Applies an optional hand-sized pixel width to a validated trait's track width.
 *
 * @param trait - The validated column trait declaration.
 * @param px - Hand-sized column width in pixels, if any.
 * @returns The CSS track width for `grid-template-columns`.
 */
function traitTrack_size<T>(trait: ListingTrait<T>, px: number | undefined): string {
  const width: string = trait.width ?? '';
  if (px === undefined) return width.trim();
  return track_isExpanse(width) ? `minmax(${String(px)}px, 1fr)` : `${String(px)}px`;
}

/**
 * Validates and returns the CSS track width for on-row listing actions.
 *
 * @param actions - The action track declaration.
 * @returns The CSS track width.
 * @throws {Error} When actions on the row declare no width or a content-sized track.
 */
function actionsTrack_format<T>(actions: ListingActions<T>): string {
  if (actions.width === undefined || actions.width.trim() === '') {
    throw new Error('listing actions on the row declare no track; declare a width, or a row zone for the verbs to ride');
  }
  if (!track_isFixed(actions.width)) {
    throw new Error(`listing actions declare a content-sized track '${actions.width.trim()}'`);
  }
  return actions.width.trim();
}

/**
 * Computes a level's grid template from its traits and its actions.
 *
 * @param traits - The columns.
 * @param actions - The action track, when declared and when the verbs
 *   live on the row; a listing whose verbs ride the frame passes none.
 * @returns The `grid-template-columns` value.
 * @throws {Error} When a trait carries no width, an uncapped trait
 *   follows a capped one, or actions on the row declare no track — each
 *   a declaration error that would otherwise surface as a shifted row.
 *
 * @example
 * ```ts
 * this.template = listingTemplate_build(declaration.traits, this.trackActions_get(), this.sized);
 * ```
 */
export function listingTemplate_build<T>(
  traits: ReadonlyArray<ListingTrait<T>>,
  actions?: ListingActions<T>,
  sized?: ReadonlyMap<string, number>,
): string {
  const tracks: string[] = [];
  let cappedSeen: boolean = false;
  for (const trait of traits) {
    traitWidth_validate(trait);
    if (trait.capped === false) {
      if (cappedSeen) throw new Error(`uncapped listing trait '${trait.key}' must lead the traits`);
    } else {
      cappedSeen = true;
    }
    tracks.push(traitTrack_size(trait, sized?.get(trait.key)));
  }
  if (actions !== undefined) {
    tracks.push(actionsTrack_format(actions));
  }
  return tracks.join(' ');
}

/**
 * Whether a press landed on what activates a row: its control cell, or a
 * pill a pressable column drew (`.listing-press`).
 *
 * @param target - What was pressed.
 * @param controlCell - The row's control cell, or null.
 * @returns True when the press activates.
 *
 * @example
 * ```ts
 * if (activator_isHit(event.target, controlCell)) this.row_activate(row, key, lead);
 * ```
 */
export function activator_isHit(target: EventTarget | null, controlCell: HTMLElement | null): boolean {
  if (!(target instanceof Element)) return false;
  if (controlCell?.contains(target) === true) return true;
  return target.closest('.listing-press') !== null;
}

/**
 * What the bar names while a press waits: the last segment of the row's
 * key (a path, mostly) — `OPENING feed_4587`.
 *
 * @param key - The row's key.
 * @returns The name.
 *
 * @example
 * ```ts
 * this.host.activation_begin(key, this.rowsByKey.get(key) ?? null, rowName_derive(key));
 * ```
 */
export function rowName_derive(key: string): string {
  return key.split('/').filter((part: string): boolean => part !== '').pop() ?? key;
}
