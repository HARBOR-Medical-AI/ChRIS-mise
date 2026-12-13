/**
 * @file The Files instrument: a graphical projection of `fs.listing` models.
 *
 * The panel subscribes to every envelope the session shows this surface —
 * its own results and session-bus broadcasts alike — and repaints whenever
 * one carries an `fs.listing` model. Typing `ls` in the terminal therefore
 * updates this panel as data: two projections of one session. A directory
 * row lowers to the same bounded command an operator could type (`cd` then
 * `ls`), never to a graphical-only mutation path.
 *
 * The listing itself — caps, filter, sort, the action track, indication,
 * the selection and the state line — is the `Listing` façade of
 * `features/roster`, declared once (`features/roster/listing.ts`). This
 * panel owns only what a browser has beyond a listing: content views (a
 * file, an image, a /bin entry), the card and preview projections, the
 * cwd binding, and the stale readout.
 *
 * The payload types below are a local mirror of the wire shape the stack
 * emits (authoritative source: brasa's typed kind map, which the browser
 * boundary rule forbids importing). Promotion of the kind map into the
 * published calypso contract is queued with the next contract bump; until
 * then this mirror validates structurally before rendering.
 *
 * @module
 */
import type { WireEnvelope } from '@fnndsc/menu';

import { listing_isAnswered, refusalWords_extract } from './answer.js';
import { FileCards } from './cards.js';
import { FileContent } from './content.js';
import { type FsListingEntry, type FsListing, type FileRow, BIN_PATH, RECENT_PATH, type FilesView, VIEW_CYCLE, type PreviewProvider, type FileAction, actionKind_derive, entryLook_derive, listings_validate, path_join, parentPath_derive } from './entries.js';
import type { FilesFace } from './face.js';
import { FileTraits } from './traits.js';
import { linkLine_build, linkLine_copy, linkLine_set } from '../../app/link.js';
import { barState_set, barState_toggle } from '../roster/bar.js';
import type { ListingBlock, ListingStateParts } from '../roster/declaration.js';
import { Listing } from '../roster/listing.js';
import type { ListingAction, ListingTrait } from '../roster/row.js';

/**
 * The Files panel: renders the latest `fs.listing` the session produced,
 * and can present one file's content with a way back to the listing.
 */
export class FilesPanel {
  /** What the panel's owners read of it and do on it: see face.ts. Built before them. */
  private readonly face: FilesFace = FilesPanel.face_make(this);
  /** A file opened in place of the listing. */
  private readonly content: FileContent = new FileContent(this.face);
  /** The cards and their previews. */
  private readonly cards: FileCards = new FileCards(this.face);
  /** The columns. */
  private readonly traits: FileTraits = new FileTraits(this.face);

  /**
   * A CSV or TSV file opened, as a table in place of the listing. See the content's own (content.ts).
   *
   * @param args - What the content's own takes.
   *
   * @example
   * ```ts
   * panel.contentTable_show(path, text, separator);
   * ```
   */
  public contentTable_show(...args: Parameters<FileContent['contentTable_show']>): void {
    this.content.contentTable_show(...args);
  }

  /**
   * A file opened, its text in place of the listing. See the content's own (content.ts).
   *
   * @param args - What the content's own takes.
   *
   * @example
   * ```ts
   * panel.content_show(path, text);
   * ```
   */
  public content_show(...args: Parameters<FileContent['content_show']>): void {
    this.content.content_show(...args);
  }

  /**
   * A file whose bytes were refused, and why, in place of the listing. See the content's own (content.ts).
   *
   * @param args - What the content's own takes.
   *
   * @example
   * ```ts
   * panel.contentRefused_show(path, reason);
   * ```
   */
  public contentRefused_show(...args: Parameters<FileContent['contentRefused_show']>): void {
    this.content.contentRefused_show(...args);
  }

  /**
   * An image opened, in place of the listing. See the content's own (content.ts).
   *
   * @param args - What the content's own takes.
   *
   * @example
   * ```ts
   * panel.contentImage_show(path, url);
   * ```
   */
  public contentImage_show(...args: Parameters<FileContent['contentImage_show']>): void {
    this.content.contentImage_show(...args);
  }

  /**
   * The text of the file shown, replaced in place. See the content's own (content.ts).
   *
   * @param args - What the content's own takes.
   *
   * @example
   * ```ts
   * panel.contentText_set(text);
   * ```
   */
  public contentText_set(...args: Parameters<FileContent['contentText_set']>): void {
    this.content.contentText_set(...args);
  }

  /**
   * The face the panel's owners reach it through: each read a getter over
   * the panel's field as it stands, each act its own method on it.
   *
   * @param screen - The panel.
   * @returns Its face.
   */
  private static face_make(screen: FilesPanel): FilesFace {
    return {
      action_send: (...args: Parameters<FilesFace['action_send']>): void => { screen.activate(...args); },
      get container(): FilesFace['container'] { return screen.container; },
      get contentRelease(): FilesFace['contentRelease'] { return screen.contentRelease; },
      set contentRelease(value: FilesFace['contentRelease']) { screen.contentRelease = value; },
      contentRelease_run: (): void => { screen.content_release(); },
      content_show: (...args: Parameters<FilesFace['content_show']>): void => { screen.content_show(...args); },
      get contentShown(): FilesFace['contentShown'] { return screen.contentShown; },
      set contentShown(value: FilesFace['contentShown']) { screen.contentShown = value; },
      get denied(): FilesFace['denied'] { return screen.denied; },
      diagram_declare: (on: boolean): void => { screen.diagram_declare(on); },
      listing_restore: (): void => { screen.listing_restore(); },
      get preview(): FilesFace['preview'] { return screen.preview; },
      get viewMode(): FilesFace['viewMode'] { return screen.viewMode; },
    };
  }

  private readonly container: HTMLElement;
  /**
   * The executables run lately, newest first, when this pane is a
   * catalogue: they lead the /bin listing as a RECENT block so the last
   * thing run is the first thing offered. Null: no such block.
   */
  private recent: string[] | null = null;
  private readonly activate: (action: FileAction) => void;
  private readonly listing: Listing<FileRow>;
  private lastListings: FsListing[] = [];
  /** True while one file's content stands in place of the listing. */
  private contentShown: boolean = false;

  /**
   * Paths this session was refused. CUBE's listing does not say what may
   * be read, so the browser only learns by being told no — and having been
   * told, says so on the row rather than making the operator find out
   * again.
   */
  private readonly denied: Set<string> = new Set();
  /** True when this browser follows the session cwd (the console's browser). */
  private following: boolean = false;
  /** How the listing is projected: rows on the grid, cards, or previews. */
  private viewMode: FilesView = 'list';
  /** The mode-frame pill that reads (and cycles) the projection. */
  private viewPill: HTMLElement | null = null;
  /** The title bar's mode readout (silent at the default projection). */
  private modeSpan: HTMLElement | null = null;
  /** What previews fetch through, when the surface offers it. */
  private readonly preview: PreviewProvider | null;
  /** Whether this browser is a CATALOGUE: `/bin` listed for running, in catalogue traits. */
  private readonly catalogue: boolean;
  /** The run strip a bound catalogue wears at the head of its listing: the binding, the line, the run. */
  private runStrip: HTMLElement | null = null;
  /** Told when the operator presses the FEED capsule a run left behind. */
  private feedOpen: ((feedId: number) => void) | null = null;
  /** Tracks the roster frame's height so the mode frame starts beneath it. */
  private frameTopObserver: ResizeObserver | null = null;
  /** Whether the listing on stage was served stale. */
  private stale: boolean = false;
  /** What each listing on stage read only in part could not read, as `path: why`. */
  private unread: string[] = [];
  /** The session's home directory, `/home/<user>`, once the prompt says who. */
  private home: string | null = null;
  /** Where the way up is the way out: its path, and what the updir row reads there. */
  private ceiling: { path: string; word: string } | null = null;
  /** The pane's state span, kept to wear the STALE underline class (a partial listing's too) and say what a partial one could not read. */
  private stateSpan: HTMLElement | null = null;
  /** Told which row was indicated, for the regard; nothing until the surface says. */
  private indicate: ((entry: FsListingEntry, path: string) => void) | null = null;
  /** What a SELECTION may be told to do; the surface declares it. */
  private selectionVerbs: ((rows: ReadonlyArray<[string, FsListingEntry]>) => ReadonlyArray<ListingAction<void>>) | null = null;

  /**
   * Composes the CSS classes for a files listing row: its entry type, lead
   * mark (`~` or `..`), and unread/denied mark.
   *
   * @param row - The row being built.
   * @returns The space-separated class string.
   */
  private rowClass_compose(row: FileRow): string {
    return `files-row files-type-${entryLook_derive(row.entry)}${row.home === true ? ' files-lead-home' : row.updir ? ' files-lead-up' : ''}${!row.updir && this.denied.has(row.path) ? ' files-denied' : ''}`;
  }

  /**
   * Stamps the row's path dataset attribute and, when the entry's contents
   * were refused by CUBE, the explanatory tooltip.
   *
   * @param element - The row element.
   * @param row - The row's data.
   */
  private row_decorate(element: HTMLElement, row: FileRow): void {
    // The path is on the row so a selection can be repainted without
    // rebuilding it, and so it survives the same rows arriving again.
    element.dataset['path'] = row.path;
    if (!row.updir && this.denied.has(row.path)) {
      element.title = 'listed but not readable — CUBE refused this identity access to the contents';
    }
  }

  /**
   * @param container - The DOM element the panel renders into.
   * @param activate - Called when the operator activates a row; the caller
   *   lowers the gesture to session commands.
   * @param preview - What previews fetch through, or null for none.
   * @param options - Optional catalogue mode flag.
   * @param options.catalogue - Whether the panel renders as a `/bin` catalogue.
   */
  constructor(
    container: HTMLElement,
    activate: (action: FileAction) => void,
    preview: PreviewProvider | null = null,
    options: { /** Whether the panel renders as a `/bin` catalogue. */ catalogue?: boolean } = {},
  ) {
    this.container = container;
    this.activate = activate;
    this.preview = preview;
    this.catalogue = options.catalogue === true;
    const paneRoot: HTMLElement | null = this.headerChrome_bind(container);
    // A row's verbs, and a selection's, ride the frame's row zone, which
    // the façade mints into the body's frame. A stamped body with no
    // frame (a node's overlay) gets none, declares no verbs, keeps one click.
    const framed: boolean = container.parentElement?.querySelector(':scope > .mode-frame') !== null;
    this.listing = new Listing<FileRow>({
      mount: container,
      traits: this.traits_declare(),
      // The way home keys apart from the way up: from a directory just
      // under home both lead to the same path.
      key: (row: FileRow): string => (row.home === true ? '~' : row.path),
      // What the kernel calls this row, so the index pill can carry the
      // number `@N` would actually reach.
      address: (row: FileRow): string | undefined => row.path,
      chrome: paneRoot === null ? undefined : { root: paneRoot, prefix: 'files' },
      control: this.traits.control_declare(),
      activate: (row: FileRow): void => this.row_activate(row),
      indicated: (row: FileRow): void => this.indicate?.(row.entry, row.path),
      row: {
        className: (row: FileRow): string =>
          this.rowClass_compose(row),
        decorate: (element: HTMLElement, row: FileRow): void => {
          this.row_decorate(element, row);
        },
      },
      ...(!framed ? {} : {
        selection: {
          verbs: (rows: ReadonlyArray<[string, FileRow]>): ReadonlyArray<ListingAction<void>> =>
            this.selectionVerbs?.(rows.map(([path, row]: [string, FileRow]): [string, FsListingEntry] => [path, row.entry])) ?? [],
        },
      }),
      state: (parts: ListingStateParts): string => this.stateLine_compose(parts),
      defaultSort: { key: 'name', dir: 'asc' },
    });
    this.empty_render();
  }

  /**
   * Resolves the pane header and mode-frame elements around `container` and
   * wires the view-mode cycle pill.
   *
   * @param container - The listing container element.
   * @returns The enclosing pane root element, or null.
   */
  private headerChrome_bind(container: HTMLElement): HTMLElement | null {
    if (this.catalogue) container.parentElement?.classList.add('files-catalogue');
    const paneRoot: HTMLElement | null = container.closest<HTMLElement>('.pane-files') ?? container.parentElement;
    this.viewPill = container.parentElement?.querySelector<HTMLElement>('.files-view') ?? null;
    this.modeSpan = container.closest<HTMLElement>('.pane-files')?.querySelector<HTMLElement>('.pane-mode') ?? null;
    this.stateSpan = paneRoot?.querySelector<HTMLElement>('.pane-state') ?? null;
    this.viewPill?.addEventListener('click', (): void => {
      this.view_set(VIEW_CYCLE[(VIEW_CYCLE.indexOf(this.viewMode) + 1) % VIEW_CYCLE.length] ?? 'list');
    });
    return paneRoot;
  }

  /**
   * The files listing's columns, declared once.
   *
   * A directory shows no size: a folder's byte count is not a fact CUBE
   * reports, and a zero would read as an empty directory. The updir shows
   * only its glyph and name; the rest of its cells are blank.
   *
   * @returns The traits, closing over this panel's refusal set for the glyph.
   */
  private traits_declare(): ReadonlyArray<ListingTrait<FileRow>> {
    return this.catalogue ? this.traits.catalogueTraits_declare() : this.traits.browserTraits_declare();
  }

  /**
   * Activates a row: the updir and a directory move the session, a file
   * opens, a /bin entry opens as context. The surface lowers each gesture.
   *
   * @param row - The activated row.
   */
  private row_activate(row: FileRow): void {
    if (row.updir) {
      this.activate({ kind: 'dir', path: row.path });
      return;
    }
    const kind: FileAction['kind'] | null = actionKind_derive(row.entry);
    if (kind === null) return;
    this.activate({ kind, path: row.path });
  }

  /**
   * Inspects one envelope and repaints when it carries a listing model.
   *
   * @param envelope - Any envelope the session showed this surface.
   */
  /**
   * Says a listing this pane asked for did not come: the bar reads COULD
   * NOT LIST and why, and the field shows the refusal in the session's
   * full words (ACCESS DENIED for a permission refusal), so a pane opened
   * on a place (a link's landing, a dive) never stands blank and silent.
   * The field carries it because a node's overlay has no bar of its own
   * and its field already holds the node's rows: the bar alone said
   * nothing there. CLOSE returns to the listing; the row asked for is
   * marked refused in it.
   *
   * @param reason - Why, in the session's words.
   * @param path - The place that would not list.
   */
  public listing_fail(reason: string, path: string): void {
    const words: string = reason.trim().split('\n')[0]?.slice(0, 120) ?? '';
    barState_set(this.stateSpan, 'refused', `COULD NOT LIST${words === '' ? '' : ` · ${words.toUpperCase()}`}`);
    const denied: boolean = /Permission denied/.test(reason);
    this.content.contentRefused_show(path, reason.trim() === '' ? 'the session answered no listing' : reason.trim(), denied ? 'ACCESS DENIED' : 'COULD NOT LIST');
  }

  public envelope_observe(envelope: WireEnvelope): void {
    // A drawn listing answers the press even when marked an error (answer.ts).
    if (envelope.status === 'error' && !listing_isAnswered(envelope)) {
      this.listing.activation_refuse(refusalWords_extract(envelope));
      return;
    }
    if (envelope.model?.kind !== 'fs.listing') {
      return;
    }
    const listings: FsListing[] | null = listings_validate(envelope.model.data);
    if (listings === null || listings.length === 0) {
      return;
    }
    this.lastListings = listings;
    // A projection is listed by the kernel and written by nothing: /proc is
    // a view of jobs, not a folder. The blocks that would write into the
    // field stand down there rather than offering an act that cannot
    // happen — and a control that cannot act is a promise the frame does
    // not get to make.
    const place: string = listings[0]?.path ?? '';
    this.container.closest('.workspace-pane')?.classList.toggle('files-projection', /^\/(proc|net|etc|usr)(\/|$)/.test(place));
    // A view is closed by the operator, never by an arrival. A listing
    // reaching a pane whose operator is reading something lands UNDER it —
    // CLOSE and Esc then show the newer listing. Rendering it instead took
    // the view away mid-read, and a /bin scene fetched for a mount that no
    // longer exists cannot come back (#425).
    if (this.contentShown) return;
    this.listings_render(listings);
  }

  /**
   * A refreshed listing arrived from the session on its own (the
   * revalidation behind a stale serve). Only a path this pane is showing
   * is its business: that listing is replaced in place and the STALE
   * readout clears.
   *
   * @param envelope - An ambient envelope.
   */
  public ambient_observe(envelope: WireEnvelope): void {
    if (envelope.model?.kind !== 'fs.listing') return;
    const incoming: FsListing[] | null = listings_validate(envelope.model.data);
    if (incoming === null || this.lastListings.length === 0) return;
    let touched: boolean = false;
    const merged: FsListing[] = this.lastListings.map((shown: FsListing): FsListing => {
      const fresh: FsListing | undefined = incoming.find((listing: FsListing): boolean => listing.path === shown.path);
      if (fresh === undefined) return shown;
      touched = true;
      return fresh;
    });
    if (!touched) return;
    // A background revalidation must never take a view away from the
    // operator: it lands under whatever they are reading, so CLOSE
    // returns to the fresh listing rather than the one that went stale.
    if (this.contentShown) {
      this.lastListings = merged;
      return;
    }
    this.listings_render(merged);
  }

  /**
   * Declares what a row may be told to do, and who to tell when one is
   * indicated.
   *
   * The panel knows what a row IS; only the surface knows what can be done
   * about it — a verb lowers to a session command, which is not this
   * class's business. The verbs ride the frame's row zone, never the row:
   * indicating a row puts them there and opens the frame. Both are
   * optional, and a browser given neither behaves as it did before there
   * were row verbs (its single click activates); so does a row offered
   * no verbs — a directory — which one click enters.
   *
   * @param actions - The verbs for one row, computed per row.
   * @param indicate - Told which row was indicated, for the regard.
   */
  public rowVerbs_declare(
    actions: (entry: FsListingEntry, path: string) => ReadonlyArray<ListingAction<FsListingEntry>>,
    indicate?: (entry: FsListingEntry, path: string) => void,
  ): void {
    this.indicate = indicate ?? null;
    this.listing.actions_declare({
      // The surface's verbs act on the entry; the façade offers them the
      // row. Each verb is rebound to its row's entry at the boundary, so
      // the two vocabularies never leak into one another.
      of: (row: FileRow): ReadonlyArray<ListingAction<FileRow>> =>
        // `..` is NAVIGATION and nothing else. It is the way out of here,
        // not a row about a place: verbs on it read as acting on what it
        // names — the parent — while they were computed for the place on
        // stage, and MKDIR reached from it said "make a directory in the
        // listing" while standing on a row that means "up". A row offered
        // nothing keeps its single click, which is exactly what going up
        // should cost.
        row.updir ? [] : actions(row.entry, row.path).map((verb: ListingAction<FsListingEntry>): ListingAction<FileRow> => ({
          label: verb.label,
          run: (): void => verb.run(row.entry),
          ...(verb.offered !== undefined ? { offered: (): boolean => verb.offered!(row.entry) } : {}),
          ...(verb.disabled !== undefined ? { disabled: (): boolean => verb.disabled!(row.entry) } : {}),
        })),
    });
  }

  /** Whether this browser is a catalogue. */
  public catalogue_is(): boolean {
    return this.catalogue;
  }

  /**
   * Binds the catalogue to an input: the run strip appears at the head of
   * the listing, reading what will be processed and where the run lands,
   * with the line that will run beneath — editable, and authoritative.
   *
   * @param binding - The input path and where a run of it lands.
   */
  public binding_set(binding: { input: string; place: string }): void {
    if (this.runStrip === null) {
      const strip: HTMLElement = document.createElement('div');
      strip.className = 'files-run-strip';
      const readout: HTMLSpanElement = document.createElement('span');
      readout.className = 'files-binding';
      const line: HTMLInputElement = document.createElement('input');
      line.className = 'files-command';
      line.spellcheck = false;
      line.autocomplete = 'off';
      line.placeholder = 'the line RUN will run';
      strip.append(readout, line);
      // Above the listing region, not inside it: the façade opens the
      // region's field afresh on every render and would sweep it away.
      this.container.parentElement?.insertBefore(strip, this.container);
      this.runStrip = strip;
      // The header says what this pane is now: a catalogue, not a workspace.
      const title: HTMLElement | null | undefined = this.container.closest<HTMLElement>('.pane-files')?.querySelector<HTMLElement>('.pane-title');
      if (title !== null && title !== undefined) title.textContent = 'CATALOGUE';
    }
    const readout: HTMLElement | null = this.runStrip.querySelector<HTMLElement>('.files-binding');
    if (readout !== null) readout.textContent = `INPUT ${binding.input} → ${binding.place}`;
    this.frameTop_track();
  }

  /** The line the strip holds, trimmed; empty when the operator typed nothing. */
  public commandLine_get(): string {
    return this.runStrip?.querySelector<HTMLInputElement>('.files-command')?.value.trim() ?? '';
  }

  /** Writes the line the strip holds. */
  public commandLine_set(line: string): void {
    const input: HTMLInputElement | null = this.runStrip?.querySelector<HTMLInputElement>('.files-command') ?? null;
    if (input !== null) input.value = line;
  }

  /** The indicated row's path, or null. */
  public indicated_get(): string | null {
    return this.listing.indicated_get();
  }

  /** Declares what pressing a run's FEED capsule does. */
  public feedOpen_declare(open: (feedId: number) => void): void {
    this.feedOpen = open;
  }

  /**
   * Shows where a run landed: a lit FEED capsule on the strip that opens
   * the feed's graph beside the catalogue. A later run replaces it.
   *
   * @param feedId - The feed the run landed in.
   */
  public run_show(feedId: number): void {
    if (this.runStrip === null) return;
    this.runStrip.querySelector('.files-feed')?.remove();
    const capsule: HTMLButtonElement = document.createElement('button');
    capsule.className = 'files-feed listing-capsule listing-action-selected';
    capsule.textContent = `FEED ${feedId}`;
    capsule.title = 'open this run\'s graph beside the catalogue';
    capsule.addEventListener('click', (): void => this.feedOpen?.(feedId));
    this.runStrip.appendChild(capsule);
  }

  /**
   * Indicates one row: its verbs appear in the frame's row zone in place
   * of the previously indicated row's.
   *
   * @param path - The row's path, or null to indicate nothing.
   */
  public row_indicate(path: string | null): void {
    this.listing.row_indicate(path);
  }

  /**
   * Shows a readout beside an indicated row's verbs.
   *
   * A verb that grants something should say what is already granted, and
   * the answer arrives after the indication (it is a fetch). It is dropped
   * when the operator has moved on: a readout about a row nobody is looking
   * at would be an answer to a question already withdrawn.
   *
   * @param path - The row the readout belongs to.
   * @param text - What to say beside the verbs.
   */
  public rowReadout_show(path: string, text: string): void {
    this.listing.readout_show(path, text);
  }

  /**
   * Declares what a SELECTION may be told to do.
   *
   * A selection belongs to the field, so its verbs ride the frame's row
   * zone, as a row's do — and, like a row's, they lower to session
   * commands the surface owns.
   *
   * @param verbs - The verbs for the current selection.
   */
  public selectionVerbs_declare(
    verbs: (rows: ReadonlyArray<[string, FsListingEntry]>) => ReadonlyArray<ListingAction<void>>,
  ): void {
    this.selectionVerbs = verbs;
  }

  /**
   * Turns SELECT on or off. Turning it off clears nothing: the selection
   * is the field's until the field changes.
   *
   * @param on - Whether to select; omitted flips the mode.
   */
  public select_toggle(on?: boolean): void {
    this.listing.select_toggle(on);
  }

  /** @returns Whether SELECT is on. */
  public select_isOn(): boolean {
    return this.listing.select_isOn();
  }

  /** @returns The selected paths, in listing order. */
  public selection_get(): string[] {
    return this.listing.selection_get();
  }

  /** @returns The path of the listing currently shown, or null before the first. */
  public path_current(): string | null {
    return this.lastListings[0]?.path ?? null;
  }

  /** Whether a file view, not a listing, is on stage (a level Esc can pop). */
  public content_isShown(): boolean {
    return this.contentShown;
  }

  /** Releases whatever the current content view mounted (a diagram scene). */
  private contentRelease: (() => void) | null = null;

  /**
   * Lets go of what the content view on stage mounted (a diagram's scene),
   * once: the release is taken before it runs, so a view replaced, a CLOSE
   * pressed and the pane closed never run it twice. The pane's own disposal
   * calls it, so a view on stage when its pane closes goes with the pane.
   *
   * @example
   * panel.content_release();
   */
  public content_release(): void {
    const held_release: (() => void) | null = this.contentRelease;
    this.contentRelease = null;
    held_release?.call(this);
  }

  /**
   * Presents rendered markup in place of the grid — a /bin entry's
   * description, a pipeline's summary — with a CLOSE pill returning to the
   * listing, and optionally a work surface beneath it for a diagram.
   *
   * @param path - The entry's path, shown as the view's header.
   * @param html - Safe markup for the text body.
   * @param options - `diagram` asks for a mount beneath the text; `release`
   *   runs when the view is replaced (dispose what was mounted).
   * @returns The diagram mount when asked for, else null.
   */
  public contentHtml_show(
    path: string,
    html: string,
    options: { diagram?: boolean; release?: () => void } = {},
  ): HTMLElement | null {
    this.content_release();
    this.contentRelease = options.release ?? null;
    this.contentShown = true;
    this.container.parentElement?.classList.add('content-view');
    this.container.replaceChildren();

    const view: HTMLElement = document.createElement('section');
    view.className = 'files-content-view';
    const header: HTMLElement = document.createElement('header');
    header.className = 'files-path files-content-header';
    const title: HTMLSpanElement = document.createElement('span');
    title.textContent = path;
    const closePill: HTMLButtonElement = document.createElement('button');
    closePill.className = 'files-close-pill';
    closePill.textContent = 'CLOSE';
    closePill.addEventListener('click', (): void => this.listing_restore());
    header.append(title, closePill);
    view.appendChild(header);
    // A plugin's view is its graph and nothing else: an empty <pre> would
    // hold open the space the wall of text used to fill.
    if (html !== '') {
      const body: HTMLPreElement = document.createElement('pre');
      body.className = 'files-content';
      body.innerHTML = html;
      view.appendChild(body);
    }
    let mount: HTMLElement | null = null;
    if (options.diagram === true) {
      mount = document.createElement('div');
      mount.className = 'files-diagram';
      view.appendChild(mount);
    }
    this.diagram_declare(options.diagram === true);
    this.container.appendChild(view);
    return mount;
  }

  /**
   * Declares the executables run lately, newest first; the /bin listing on
   * stage (or the next to arrive) leads with them as a RECENT block.
   *
   * @param names - `/bin` entry names, or null for no block.
   */
  public recent_set(names: ReadonlyArray<string> | null): void {
    this.recent = names === null ? null : [...names];
    if (this.lastListings.length > 0 && !this.contentShown) this.listings_render(this.lastListings);
  }

  /** Returns from a content view to the most recent listing. */
  public listing_restore(): void {
    this.content_release();
    if (this.lastListings.length > 0) {
      this.listings_render(this.lastListings);
    } else {
      this.empty_render();
    }
  }

  /** Paints the waiting state shown before any listing arrives. */
  private empty_render(): void {
    this.diagram_declare(false);
    this.container.replaceChildren();
    const hint: HTMLParagraphElement = document.createElement('p');
    hint.className = 'files-empty';
    hint.textContent = 'AWAITING LISTING — TYPE ls IN THE CONSOLE';
    this.container.appendChild(hint);
  }

  /**
   * Renders the listings through the façade: one block per listed
   * directory, each led by its updir, drawn as rows or — under cards and
   * previews — by a painter.
   *
   * @param listings - The listings to paint.
   */
  private listings_render(listings: FsListing[]): void {
    // A listing on stage means the diagram is gone, however it arrived.
    this.diagram_declare(false);
    this.contentShown = false;
    this.container.parentElement?.classList.remove('content-view');
    this.lastListings = listings;
    this.cards.observer_drop();
    // Honest-wait: a listing served stale says so on the bar until the
    // session's refresh replaces it.
    this.stale = listings.some((listing: FsListing): boolean => listing.fresh === false);
    // A listing read only in part wears the same warning, PARTIAL on the
    // state line, and says per path what it could not read when asked.
    this.unread = listings.flatMap((listing: FsListing): string[] => (listing.unread === undefined ? [] : [`${listing.path}: ${listing.unread}`]));
    barState_toggle(this.stateSpan, 'stale', this.stale || this.unread.length > 0);
    if (this.stateSpan !== null) this.stateSpan.title = this.unread.join('\n');
    this.listing.painter_set(this.viewMode === 'list' ? null : (block: ListingBlock<FileRow>, into: HTMLElement): void => this.cards.cards_paint(block, into));
    const blocks: ListingBlock<FileRow>[] = listings.map((listing: FsListing): ListingBlock<FileRow> => this.block_build(listing));
    // A catalogue leads with what ran lately: the same rows /bin holds,
    // in the order they were last run, under their own header.
    const bin: FsListing | undefined = listings.find((listing: FsListing): boolean => listing.path === BIN_PATH);
    if (this.recent !== null && this.recent.length > 0 && bin !== undefined) {
      const recent: ListingBlock<FileRow> | null = this.recentBlock_build(bin);
      if (recent !== null) blocks.unshift(recent);
    }
    this.listing.rows_set(blocks, {
      // The field is the FIRST listed path: a selection is the field's, so
      // it survives a filter and the same rows arriving again, and clears
      // when the operator navigates elsewhere.
      field: listings[0]?.path ?? '',
    });
    this.frameTop_track();
  }

  /**
   * The path line as a trail of places: every segment but the last is a
   * press that goes there, the way `..` goes one up. Under home the trail
   * starts at `~`; elsewhere it starts at the root, `/`.
   *
   * @param path - The listed directory.
   * @returns The header.
   */
  private crumbs_build(path: string): HTMLElement {
    const header: HTMLElement = document.createElement('header');
    header.className = 'files-path files-crumbs';
    const trail: Array<{ label: string; path: string }> = [];
    const home: string | null = this.home;
    let rest: string;
    if (home !== null && (path === home || path.startsWith(`${home}/`))) {
      trail.push({ label: '~', path: home });
      rest = path.slice(home.length);
    } else {
      trail.push({ label: '/', path: '/' });
      rest = path;
    }
    let at: string = trail[0]?.path ?? '/';
    for (const segment of rest.split('/').filter((part: string): boolean => part.length > 0)) {
      at = at === '/' ? `/${segment}` : `${at}/${segment}`;
      trail.push({ label: segment, path: at });
    }
    trail.forEach((place: { label: string; path: string }, index: number): void => {
      // A separator between segments; the root's own `/` is the first
      // segment and needs none after it.
      if (index > 0 && trail[index - 1]?.label !== '/') header.append('/');
      const last: boolean = index === trail.length - 1;
      const crumb: HTMLElement = document.createElement(last ? 'span' : 'button');
      crumb.className = last ? 'files-crumb files-crumb-here' : 'files-crumb';
      crumb.textContent = place.label;
      crumb.dataset['path'] = place.path;
      if (!last) {
        crumb.title = `go to ${place.path}`;
        crumb.addEventListener('click', (event: MouseEvent): void => {
          event.stopPropagation();
          this.activate({ kind: 'dir', path: place.path });
        });
      }
      header.appendChild(crumb);
    });
    // The place's link stands under its name, in full, to copy again and again.
    if (!this.catalogue) header.appendChild(linkLine_build(path));
    return header;
  }

  /**
   * Points the link line of the listing that holds a path at that path,
   * and copies it: a row's LINK says what it copied where the place's own
   * link stands.
   *
   * @param path - The row's path.
   * @returns Whether the browser took it; null when no line holds it.
   */
  public link_copy(path: string): Promise<boolean> | null {
    const parent: string = parentPath_derive(path);
    const lines: HTMLElement[] = [...this.container.querySelectorAll<HTMLElement>('.files-crumbs')]
      .filter((header: HTMLElement): boolean => header.querySelector<HTMLElement>('.files-crumb-here')?.dataset['path'] === parent || header.querySelector<HTMLElement>('.files-crumb-here')?.dataset['path'] === path)
      .map((header: HTMLElement): HTMLElement | null => header.querySelector<HTMLElement>('.link-line'))
      .filter((line: HTMLElement | null): line is HTMLElement => line !== null);
    const line: HTMLElement | undefined = lines[0];
    if (line === undefined) return null;
    linkLine_set(line, path);
    return linkLine_copy(line);
  }

  /**
   * Makes a place a ceiling: there the updir row is the way out of the
   * browser's context (a node the operator dived into), and reads as the
   * word given instead of `..`. The host decides what pressing it does.
   *
   * @param path - The ceiling, or null for none.
   * @param word - What the updir row reads at the ceiling.
   */
  public ceiling_set(path: string | null, word: string = '..'): void {
    this.ceiling = path === null ? null : { path: path.replace(/\/+$/, '') || '/', word };
  }

  /**
   * Tells the browser where home is: the session's `/home/<user>`. The
   * trail starts there and the `~` row goes there; a change repaints the
   * listing on stage.
   *
   * @param path - The home directory, or null while no one is logged in.
   */
  public home_set(path: string | null): void {
    if (path === this.home) return;
    this.home = path;
    if (!this.contentShown && this.lastListings.length > 0) this.listings_render(this.lastListings);
  }

  /**
   * One block: a header, the updir as a lead row (except at the root), and
   * a row per entry.
   *
   * @param listing - The listed directory.
   * @returns The block.
   */
  private block_build(listing: FsListing): ListingBlock<FileRow> {
    const header: HTMLElement = this.crumbs_build(listing.path);
    const rows: FileRow[] = listing.items.map((entry: FsListingEntry): FileRow => ({
      entry,
      path: path_join(listing.path, entry.name),
      updir: false,
    }));
    // Navigation goes both ways: every listing below the root leads with an
    // updir row, lowering to the same `cd ..` an operator would type. Above
    // it, anywhere but home itself, the way home: one press where HOME on
    // the frame costs two. A catalogue is a picker over /bin, not a place
    // to walk from, and leads with neither.
    const lead: FileRow[] = [];
    if (!this.catalogue && this.home !== null && listing.path !== this.home) {
      lead.push({ entry: { name: '~', type: 'dir', size: 0, owner: '', date: '' }, path: this.home, updir: true, home: true });
    }
    if (listing.path !== '/') {
      // At a ceiling the way up is the way out, and says so (EXIT NODE).
      const word: string = this.ceiling !== null && this.ceiling.path === listing.path ? this.ceiling.word : '..';
      lead.push({ entry: { name: word, type: 'dir', size: 0, owner: '', date: '' }, path: parentPath_derive(listing.path), updir: true });
    }
    return { key: listing.path, header, lead, rows };
  }

  /**
   * The RECENT block: the lately-run executables that /bin lists, in run
   * order, keyed under `/bin/recent` so each row is its own row beside the
   * same entry lower down. No lead row: it is not a place to go up from.
   *
   * @param bin - The /bin listing on stage.
   * @returns The block, or null when none of the recent names is listed.
   */
  private recentBlock_build(bin: FsListing): ListingBlock<FileRow> | null {
    const byName: Map<string, FsListingEntry> = new Map(bin.items.map((entry: FsListingEntry): [string, FsListingEntry] => [entry.name, entry]));
    const rows: FileRow[] = [];
    for (const name of this.recent ?? []) {
      const entry: FsListingEntry | undefined = byName.get(name);
      if (entry !== undefined) rows.push({ entry, path: path_join(RECENT_PATH, name), updir: false });
    }
    if (rows.length === 0) return null;
    const header: HTMLElement = document.createElement('header');
    header.className = 'files-path files-recent';
    header.textContent = 'RECENT';
    return { key: RECENT_PATH, header, lead: [], rows };
  }

  /**
   * The caps and filter strip are the table's own frame, sticky at the top
   * of the field, and the path header rides sticky beneath them; the field
   * rule (and the mode frame under it) sit at the path header's bottom.
   * Two CSS variables on the body carry those offsets, kept true by a
   * ResizeObserver as the filter strip comes and goes.
   */
  private frameTop_track(): void {
    const body: HTMLElement | null = this.container.parentElement;
    const roster: HTMLElement | null = this.container.querySelector<HTMLElement>('.roster-order');
    const header: HTMLElement | null = this.container.querySelector<HTMLElement>('.files-path');
    this.frameTopObserver?.disconnect();
    this.frameTopObserver = null;
    if (body === null) return;
    if (roster === null || header === null) {
      body.style.removeProperty('--mode-frame-top');
      body.style.removeProperty('--roster-frame-h');
      return;
    }
    const sync = (): void => {
      const top: number = body.getBoundingClientRect().top;
      const rosterH: number = Math.ceil(roster.getBoundingClientRect().bottom - top);
      body.style.setProperty('--roster-frame-h', `${rosterH}px`);
      body.style.setProperty('--mode-frame-top', `${Math.ceil(header.getBoundingClientRect().bottom - top)}px`);
    };
    sync();
    this.frameTopObserver = new ResizeObserver(sync);
    this.frameTopObserver.observe(roster);
    this.frameTopObserver.observe(header);
  }

  /**
   * Declares whether this browser follows the session cwd. The bar says so
   * (`CWD`): a following browser and a rooted one wear the same chrome, and
   * a binding nobody can see is a hardcode, not a binding.
   *
   * @param on - True to follow the cwd.
   */
  public follow_set(on: boolean): void {
    this.following = on;
    this.listing.state_refresh();
  }

  /** Whether this browser follows the session cwd. */
  public follow_get(): boolean {
    return this.following;
  }

  /**
   * Sets the projection: rows on the grid, cards, or cards with previews.
   * The same listing, the same sort and filter, the same activation —
   * drawn another way. The mode-frame pill reads the current mode; the
   * bar annunciates a non-default one.
   *
   * @param mode - The projection.
   */
  public view_set(mode: FilesView): void {
    this.viewMode = mode;
    if (this.viewPill !== null) this.viewPill.textContent = mode.toUpperCase();
    if (this.modeSpan !== null) this.modeSpan.textContent = mode === 'list' ? '' : mode.toUpperCase();
    if (this.lastListings.length > 0 && !this.contentShown) this.listings_render(this.lastListings);
  }

  /** The current projection. */
  public view_get(): FilesView {
    return this.viewMode;
  }

  /**
   * The body this panel draws into — the host of the pane's one mode frame.
   *
   * @returns The body element, or null for a panel mounted outside one.
   */
  private body_get(): HTMLElement | null {
    return this.container.closest<HTMLElement>('.files-body');
  }

  /**
   * Declares whether a diagram holds the field.
   *
   * The pane has ONE mode frame and its blocks answer to what is on stage,
   * so this has exactly one owner. It was briefly toggled at the two places
   * that open and close a content view, and leaked: a listing arriving on
   * its own — the cwd-follow re-listing, a refresh — replaces the content
   * without either of them running, and the frame was left offering a
   * graph's modes over a list of files.
   *
   * @param on - True when a diagram is what the field holds.
   */
  private diagram_declare(on: boolean): void {
    this.body_get()?.classList.toggle('diagram-shown', on);
    if (!on) this.mode_annunciate(this.viewMode === 'list' ? '' : this.viewMode.toUpperCase());
  }

  /**
   * Writes what the bar says about the modes in force.
   *
   * @param text - The annunciation, or an empty string for the default.
   */
  public mode_annunciate(text: string): void {
    if (this.modeSpan !== null) this.modeSpan.textContent = text;
  }

  /**
   * Composes the state line: what the browser is bound to, then what it
   * shows. CWD and STALE are the pane's own; the filter and the selection
   * counts come from the façade's parts.
   *
   * @param parts - The façade's typed state parts.
   * @returns The line.
   */
  private stateLine_compose(parts: ListingStateParts): string {
    const words: string[] = [];
    if (this.following) words.push('CWD');
    if (parts.selecting) words.push('SELECT');
    words.push(this.stale ? 'STALE' : parts.filter);
    if (this.unread.length > 0) words.push('PARTIAL');
    if (parts.selected > 0) {
      // How many are selected, and — when a filter hides some of them —
      // how many of those the operator can currently see, since a verb over
      // a selection acts on all of it and not on what is on screen.
      words.push(parts.shown === parts.selected
        ? `${parts.selected} SELECTED`
        : `${parts.selected} SELECTED · ${parts.shown} SHOWN`);
    }
    return words.filter((word: string): boolean => word !== '').join(' · ');
  }

  /** Shows or hides the filter strip (the mode frame's FILTER, or `file filter`). */
  public filter_toggle(open?: boolean): void {
    this.listing.filter_toggle(open);
  }
}
