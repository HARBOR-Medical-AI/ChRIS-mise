/**
 * @file The PACS workspace: query, retrieve, gather, materialize.
 *
 * Pull is a FETCH, and gather is a CHOICE, and they are not the same
 * gesture. Pulling brings a series home to CUBE; gathering puts it in the
 * session's cohort, which the header band shows and a run is given. When
 * the cohort was this pane's own tray, pulling doubled as selecting; once
 * the cohort became the session's — shared by every pane and by the
 * kernel's own `gather` — a fetch that also selected was a cross-coupling
 * the operator caught ("PULLING something does not mean it's gathered").
 * The cohort is built only by GATHER: a row's, a study's, the table's, or
 * the kernel verb's. Materializing writes a `~/gather/<name>` manifest and
 * can root a new feed on the cohort in one command — PACS Q/R as the front
 * door of the data-state machine.
 *
 * Everything lowers to commands: the form regenerates an *editable*
 * `pacs query ...` line (run as edited); a series' PULL runs
 * `pull <series-vfs-path>`; CREATE FEED runs `pull --new-feed` over the
 * curated paths — idempotent, so already-retrieved series simply confirm.
 * Retrieve progress arrives on the typed progress channel, keyed by series
 * UID, and drives the row badges.
 *
 * A query's answer is a LISTING, and it is the same listing the file
 * browser and the runs roster are: columns declared once, a frame that
 * sorts and filters, actions outside the grid, progress at every level. It
 * differs only in mode — a study **folds** its series open in place rather
 * than replacing itself with them, which is what levels mean when the
 * level above is still worth seeing.
 *
 * Key components:
 * - PacsPanel: the workspace.
 * - PacsPanelHandlers: what it asks of its host.
 *
 * Typical usage:
 * ```ts
 * const pane: PacsPanel = new PacsPanel(element_require('pacs-workspace'), handlers);
 * ```
 *
 * Dependencies: menu's PACS model and line writers; the roster's listing;
 * anonLine.ts for the line as shown under ANON.
 *
 * @module
 */
import { pacsQueryModelSchema, pacsServersModelSchema, PACS_QUERY_MODEL_KIND, PACS_SERVERS_MODEL_KIND, type PacsPatient, type PacsQueryModel, type PacsSeries, type PacsServer, type PacsStudy, type WireEnvelope, patientAddress_format } from '@fnndsc/menu';

import { FORM_TERMS, queryModel_find, OwnedAnswer, patients_areAbsolute, Submission, IDENTIFYING_FIELDS, element_query, element_input, element_note } from './answer.js';
import { type BadgeState, answer_outranksBadge, progress_deriveFromSeries } from './badge.js';
import { PacsBadges } from './badges.js';
import type { PacsFace } from './face.js';
import { QUERY_LINE_HIDDEN, paneQuery_line, paneQuery_parse, paneQuery_set, type PaneQuery } from './paneQuery.js';
import { seriesUid_read } from './pullEnd.js';
import { PacsReceipt } from './receipt.js';
import { type SeriesRow, type StudyRow, type PatientRow, study_key } from './series.js';
import { PacsServers } from './serverStrip.js';
import { PacsShownActs } from './shownActs.js';
import { PACS_LEAD_TRACKS } from './tracks.js';
import { PacsColumns } from './traits.js';
import type { GatherSeries } from '../gather/panel.js';
import { listingChild_declare, type ListingStateParts } from '../roster/declaration.js';
import { Listing } from '../roster/listing.js';
import { type ListingAction, type ListingTrait } from '../roster/row.js';
export { seriesFacts_derive, studyFolder_derive, seriesVerbs_offered, seriesPulled_mark } from './series.js';
export { type BadgeState, badge_checkIsInFlight, badgeText_compose, badge_checkIsFault, badgeState_settle, badge_paint, badgeFraction_compute, answer_outranksBadge, seriesBadge_build, seriesTraits_build } from './badge.js';
export { type JobEnd, jobEnd_parse, pullEndReason_derive, pullLine_compose } from './pullEnd.js';

/**
 * What the workspace asks of its host.
 *
 * @example
 * ```ts
 * private readonly handlers: PacsPanelHandlers;
 * ```
 */
export interface PacsPanelHandlers {
  /** Runs an instrument command silently. */
  command_run: (line: string) => void;
  /** Runs a command visibly in the console (the big, auditable actions). */
  command_show: (line: string) => void;
  /**
   * Sends a query or an export the pane asks for itself: echoed in the
   * console as `shown`, run silently, and answered to the pane alone, which
   * owns what comes back by the submission that sent it.
   */
  query_submit: (line: string, shown: string) => Promise<ReadonlyArray<WireEnvelope>>;
  /**
   * Runs a pull the operator pressed for, in the background (`pull … &`),
   * echoed in the console. Resolves with what the line answered: the
   * joblet's start notice, or why it could not start. Its end arrives later
   * as the session's job notice, which the host hands to
   * {@link PacsPanel.jobEnd_observe}.
   */
  pull_run: (line: string, shown: string) => Promise<ReadonlyArray<WireEnvelope>>;
  /**
   * Says something in the transcript that is not a command: what a set act
   * did, member by member. A readout on the frame would be wiped by the
   * repaint the act itself causes, and what became of a set is worth
   * keeping in the scrollback anyway.
   */
  note: (text: string) => void;
  /** The mars pill: dismiss this workspace. */
  workspace_close: () => void;
  /** Opens a pulled series' folder as an image beside the workspace. */
  image_open: (folderPath: string) => void;
  /** Opens the series' folder as a file browser, joined to its group. */
  dir_open: (folderPath: string) => void;
  /** Opens a catalogue bound to a folder (a series', or a whole study's), to run something on it. */
  process_open: (folderPath: string) => void;
  /** Gathers a series into the cohort: the GATHER pane beside the workspace takes it. */
  gather_add: (entry: GatherSeries) => void;
  /** Whether the cohort on stage holds this series (lights the row's GATHER). */
  gathered_is: (seriesUID: string) => boolean;
}

/**
 * Which verbs a series offers, as a fact about the series alone.
 *
 * Pure and exported because this is the thing that was wrong: a series the
 * wire had just landed kept offering PULL, because nothing turned it over
 * until the operator re-ran the query. A control that has already acted
 * must say so, and a rule this small deserves a test that does not need a
 * PACS to run.
 *
 * IMAGE needs the folder CUBE put the series in, which only the kernel can
 * name: the pull says it on the retrieve channel once CUBE has filed the
 * series, and the row takes it from there. A folder the pull could not
 * name arrives with the next answer. GATHER does not wait.
 *
 * @param series - The series as the model holds it.
 * @returns Which of the three verbs are offered.
 */

/**
 * A study keeps its place and opens its series inside it.
 *
 * The other two panes `replace`: entering a directory or a feed leaves the
 * level above behind. A PACS result cannot, because the operator is
 * comparing studies while reading one — so the parent stays on stage.
 */

/**
 * The PACS workspace controller.
 */
/**
 * A series' STATE cell, as the PACS listing paints it.
 *
 * Exported because a cohort shows the SAME series: GATHER is an organized
 * subset of the answer, not a second kind of thing, so it reads the same
 * columns from the same declaration rather than describing a series twice
 * in two vocabularies that drift apart.
 *
 * @param series - The series.
 * @returns The badge.
 */

/**
 * Runs a paint over every badge standing for a series, dropping the ones
 * that have left the document.
 *
 * @param seriesUID - The series.
 * @param paint - What to do to each badge.
 */

export class PacsPanel {
  /** What the pane's owners read of it and do on it. */
  private readonly face: PacsFace = PacsPanel.face_make(this);
  /** The listing levels: columns, verbs, rows, progress. */
  private readonly columns: PacsColumns = new PacsColumns(this.face);
  /** The pulls and the series' badges. */
  private readonly badges: PacsBadges = new PacsBadges(this.face);
  /** The server strip. */
  private readonly strip: PacsServers = new PacsServers(this.face);
  /** PULL SHOWN and GATHER SHOWN. */
  private readonly shownActs: PacsShownActs = new PacsShownActs(this.face);
  /** The receipts: an export, the provenance, the waiting stage. */
  private readonly receipt: PacsReceipt = new PacsReceipt(this.face);
  private readonly root: HTMLElement;
  private readonly command: HTMLInputElement;
  private readonly results: HTMLElement;
  private readonly handlers: PacsPanelHandlers;
  /**
   * The series folders that currently have a viewer or a browser on THIS
   * surface's stage, by folder path — the live source for lighting the IMAGE
   * and DIR verbs. Set by `stage_lit` on every stage change; empty means
   * nothing of that series is open here.
   */
  private litFolders: Map<string, { viewer: boolean; browser: boolean }> = new Map();

  /** Each study's progress mount and the series it sums over. */
  private readonly studyTracks: Map<string, { mount: HTMLElement; uids: string[] }> = new Map();
  private readonly traits: ReadonlyArray<ListingTrait<SeriesRow>>;
  private readonly actions: ReadonlyArray<ListingAction<SeriesRow>>;
  private readonly studyTraits: ReadonlyArray<ListingTrait<StudyRow>>;
  private readonly patientActions: ReadonlyArray<ListingAction<PatientRow>>;
  private readonly studyActions: ReadonlyArray<ListingAction<StudyRow>>;
  private readonly patientTraits: ReadonlyArray<ListingTrait<PatientRow>>;
  /** The three levels, declared once into the listing façade. */
  private readonly listing: Listing<PatientRow>;
  /** Each patient's progress mount and the series it sums over. */
  private readonly patientTracks: Map<string, { mount: HTMLElement; uids: string[] }> = new Map();
  /**
   * Says when an answer was answered, when it was not answered just now.
   *
   * A readout rather than a capsule: it sits beside a real control, and a
   * capsule shape here would promise a press it cannot answer.
   */
  private readonly provenance: HTMLElement;
  /** QUERY, or RE-QUERY while a replayed answer is on stage. */
  private readonly run: HTMLElement;
  private model: PacsQueryModel | null = null;
  /** What this pane has sent and awaits, by the id of each submission. */
  private readonly submissions: Map<number, Submission> = new Map();
  /** The id the next submission takes. */
  private submissionNext: number = 1;
  /** The question that answered what is on stage, as this pane sent it; null when it came from elsewhere. */
  private answered: PaneQuery | null = null;
  /** The submission whose answer is on stage; null when it came from elsewhere. */
  private answeredId: number | null = null;
  /** The server the answer on stage says answered it. */
  private answeredServer: string = '';
  /** The export whose end the pane will say; null when none is out. */
  private exportId: number | null = null;
  /**
   * Each series' real UID, read from the path a row acts on, to the stand-in
   * a screen-safe answer drew for it. The pane keys its series by the real
   * UID (pull progress names it), and says the stand-in.
   */
  private readonly uidsShown: Map<string, string> = new Map();
  /** Whether the answer on stage came from a stored query. */
  /**
   * True while the pane stands in for what an answer says about a person.
   *
   * A pre-query mode, not a view: the substitution happens in the kernel,
   * so an answer already on stage was fetched one way or the other and
   * cannot be turned. Toggling therefore clears what is shown rather
   * than leaving rows whose state nobody could name.
   */
  private anon: boolean = false;

  /** True while the operator is looking at what they typed. */
  private revealed: boolean = false;

  private readonly anonPill: HTMLButtonElement;

  private readonly revealPill: HTMLButtonElement;

  private replayed: boolean = false;
  /** The cell that reads which servers are chosen, and unfolds the strip. */
  private readonly serverCell: HTMLElement;
  /** The strip of server segments, one per registered PACS. */
  private readonly serverStrip: HTMLElement;
  /** Every registered server, once the session has been asked. */
  private servers: ReadonlyArray<PacsServer> = [];
  /** The identifiers currently chosen. Empty means the session's own. */
  private readonly chosen: Set<string> = new Set<string>();

  /**
   * Follows a pull's progress on the series it moves, by the real UID its row acts on.
   *
   * @param args - The progress message.
   *
   * @example
   * ```ts
   * panel.progress_observe(message);
   * ```
   */
  public progress_observe(...args: Parameters<PacsBadges['progress_observe']>): void {
    this.badges.progress_observe(...args);
  }

  /**
   * Takes a pull job's end: the series it left without an answer are settled.
   *
   * @param args - The job's envelope.
   *
   * @example
   * ```ts
   * panel.jobEnd_observe(envelope);
   * ```
   */
  public jobEnd_observe(...args: Parameters<PacsBadges['jobEnd_observe']>): void {
    this.badges.jobEnd_observe(...args);
  }

  /**
   * Whether the server strip stands open.
   *
   * @returns Whether it does.
   *
   * @example
   * ```ts
   * if (panel.serverStrip_isOpen()) panel.serverStrip_close();
   * ```
   */
  public serverStrip_isOpen(): boolean {
    return this.strip.serverStrip_isOpen();
  }

  /**
   * Closes the server strip.
   *
   * @example
   * ```ts
   * panel.serverStrip_close();
   * ```
   */
  public serverStrip_close(): void {
    this.strip.serverStrip_close();
  }

  /**
   * The face the panel's owners reach it through: each read a getter over
   * the panel's field as it stands, each act its own method on it.
   *
   * @param screen - The panel.
   * @returns Its face.
   */
  private static face_make(screen: PacsPanel): PacsFace {
    return {
      get anon(): PacsFace['anon'] { return screen.anon; },
      answerOwner_set: (owned: OwnedAnswer | null): void => { screen.answerOwner_set(owned); },
      answerQuery_pin: (): PaneQuery | null => screen.answerQuery_pin(),
      get answered(): PacsFace['answered'] { return screen.answered; },
      get answeredId(): PacsFace['answeredId'] { return screen.answeredId; },
      get badges(): PacsFace['badges'] { return screen.badges; },
      get chosen(): PacsFace['chosen'] { return screen.chosen; },
      get columns(): PacsFace['columns'] { return screen.columns; },
      commandOption_set: (name: string, value: true | undefined): void => { screen.commandOption_set(name, value); },
      command_regenerate: (): void => { screen.command_regenerate(); },
      get exportId(): PacsFace['exportId'] { return screen.exportId; },
      set exportId(value: PacsFace['exportId']) { screen.exportId = value; },
      get handlers(): PacsFace['handlers'] { return screen.handlers; },
      get listing(): PacsFace['listing'] { return screen.listing; },
      get litFolders(): PacsFace['litFolders'] { return screen.litFolders; },
      get model(): PacsFace['model'] { return screen.model; },
      set model(value: PacsFace['model']) { screen.model = value; },
      get patientTracks(): PacsFace['patientTracks'] { return screen.patientTracks; },
      get provenance(): PacsFace['provenance'] { return screen.provenance; },
      query_submit: (kind: Submission['kind'], query: PaneQuery, source: number | null): void => { screen.query_submit(kind, query, source); },
      get replayed(): PacsFace['replayed'] { return screen.replayed; },
      set replayed(value: PacsFace['replayed']) { screen.replayed = value; },
      results_repaint: (): void => { screen.results_repaint(); },
      get root(): PacsFace['root'] { return screen.root; },
      get run(): PacsFace['run'] { return screen.run; },
      selected_refresh: (): void => { screen.selected_refresh(); },
      get serverCell(): PacsFace['serverCell'] { return screen.serverCell; },
      get serverStrip(): PacsFace['serverStrip'] { return screen.serverStrip; },
      get servers(): PacsFace['servers'] { return screen.servers; },
      set servers(value: PacsFace['servers']) { screen.servers = value; },
      get shownActs(): PacsFace['shownActs'] { return screen.shownActs; },
      get studyTracks(): PacsFace['studyTracks'] { return screen.studyTracks; },
      get uidsShown(): PacsFace['uidsShown'] { return screen.uidsShown; },
    };
  }

  /**
   * @param root - The `#pacs-workspace` element.
   * @param handlers - Host callbacks.
   */
  constructor(root: HTMLElement, handlers: PacsPanelHandlers) {
    this.root = root;
    this.handlers = handlers;
    this.command = element_input(root, '#pacs-command');
    this.results = element_query(root, '#pacs-results');
    this.traits = this.columns.traits_declare();
    this.actions = this.columns.actions_declare();
    this.studyTraits = this.columns.studyTraits_declare();
    this.patientActions = this.columns.patientActions_declare();
    this.studyActions = this.columns.studyActions_declare();
    this.patientTraits = this.columns.patientTraits_declare();
    // Three levels, one declaration each, one frame: the PATIENT caps head
    // the region; a patient's STUDY caps are minted inside it when it opens,
    // and a study's SERIES caps inside that. One filter strip reads down
    // the levels, one sort names its level, and the bar is written by the
    // façade through a composer that puts the answer's tally ahead of the
    // view's summary. The fold glyph is each folding row's own leading
    // cell, drawn by the stylesheet from the group's open state.
    this.listing = this.listing_make(root);
    // The form stands on the STUDY grid (a-form-stands-where-its-answer-will):
    // the workspace carries that level's template, computed by the façade.
    root.style.setProperty('--roster-cols', this.listing.template_get(1));
    // The frame is seated before the first query, so FILTER means something
    // the moment the pane is on stage rather than only after an answer.
    this.listing.rows_set([], { field: 'pacs' });

    for (const { id } of FORM_TERMS) {
      const field: HTMLInputElement = element_input(root, `#${id}`);
      field.addEventListener('input', (): void => this.command_regenerate());
      // Enter in any term runs the query. Filling a field and pressing
      // return is what a form means; making the operator reach for the
      // button afterwards is a step the gesture already stated.
      field.addEventListener('keydown', (event: KeyboardEvent): void => {
        if (event.key === 'Enter') {
          event.preventDefault();
          this.query_run();
        }
      });
    }
    this.serverCell = element_query(root, '#pacs-f-server');
    this.serverStrip = element_query(root, '#pacs-server-strip');
    this.serverCell.addEventListener('click', (): void => this.strip.serverStrip_toggle());
    this.strip.serverCell_sync();
    this.provenance = element_query(root, '#pacs-provenance');
    this.anonPill = element_query(root, '#pacs-anon') as HTMLButtonElement;
    this.revealPill = element_query(root, '#pacs-reveal') as HTMLButtonElement;
    this.anonPill.addEventListener('click', (): void => this.anon_set(!this.anon));
    this.revealPill.addEventListener('click', (): void => this.reveal_set(!this.revealed));
    this.run = element_query(root, '#pacs-run');
    // The control carries the intent; the line carries the command.
    this.run.addEventListener('click', (): void => this.query_run(this.replayed));
    this.command.addEventListener('keydown', (event: KeyboardEvent): void => {
      if (event.key === 'Enter') this.query_run();
    });
    element_query(root, '#pacs-export').addEventListener('click', (): void => this.receipt.answer_export());
    // GATHER acts on the FIELD, so it rides the frame that answers to the
    // field. What the listing is showing IS the filtered set, so filtering
    // to `sag` and pressing this gathers the sag series and nothing else.
    // It takes the SERIES the filter left standing, never the studies they
    // hang under: a study survives because a child matched, and sweeping
    // its other series in would gather exactly what the filter excluded.
    element_query(root, '#pacs-gather-shown').addEventListener('click', (): void => this.shownActs.shown_gather());
    // The frame's own verb: retrieve everything the listing is showing.
    element_query(root, '#pacs-pull-shown').addEventListener('click', (): void => this.shownActs.shown_pull());
  }

  /**
   * The answer's listing: three levels, one declaration each, one frame. The PATIENT caps head the region; a patient's
   * STUDY caps are minted inside it when it opens, and a study's SERIES caps inside that.
   *
   * @param root - The workspace, whose chrome the frame takes.
   * @returns The listing.
   */
  private listing_make(root: HTMLElement): Listing<PatientRow> {
    return new Listing<PatientRow>({
      mount: this.results,
      traits: this.patientTraits,
      key: (row: PatientRow): string => row.key,
      chrome: { root, prefix: 'pacs' },
      // A row's verbs live in the frame: a study's PULL STUDY and a
      // series' GATHER / IMAGE / DIR / PULL are drawn in the row zone the
      // façade mints into the listing's frame; no level reserves a track.
      // A patient is numbered in its own sequence (`@PAT001`) and hands a
      // verb every series of theirs; one the PACS answered nothing for has
      // nothing to hand and counts itself dim.
      address: (row: PatientRow): string | undefined => (row.studies.length > 0 ? patientAddress_format(row.patient) : undefined),
      // Navigating is not selecting: the fold cell folds, the row selects.
      // The fold reads what a press will do next (OPEN, CLOSE) in a
      // capsule; a patient with no studies has nothing to unfold, and a
      // control promising otherwise is one that cannot act, so it is bare.
      control: { width: PACS_LEAD_TRACKS.fold, face: 'fold', row_opens: (row: PatientRow): boolean => row.studies.length > 0 },
      actions: { of: (): ReadonlyArray<ListingAction<PatientRow>> => this.patientActions },
      row: {
        className: (): string => 'pacs-patient-row',
        groupClassName: (row: PatientRow): string =>
          row.patient.status === 'unasked' ? 'pacs-patient pacs-patient-unasked' : 'pacs-patient',
        decorate: (element: HTMLElement, row: PatientRow): void => {
          if (row.studies.length > 0) element.title = 'unfold this patient\'s studies (the patient keeps its place)';
        },
      },
      child: listingChild_declare(
        (row: PatientRow): ReadonlyArray<StudyRow> =>
          row.studies.map((study: PacsStudy, index: number): StudyRow => ({ study, key: study_key(study, index) })),
        {
          traits: this.studyTraits,
          key: (row: StudyRow): string => row.key,
          // A study is numbered in its own sequence (`@STD001`) and hands a
          // verb its series, as the row's own GATHER does.
          address: (row: StudyRow): string | undefined => row.study.vfsPath,
          // Two intents, two targets: the fold cell unfolds the series (no
          // selection, the field stays lit); the rest of the row indicates
          // the study and puts PULL STUDY in the frame, without folding.
          control: { width: PACS_LEAD_TRACKS.fold, face: 'fold' },
          actions: { of: (): ReadonlyArray<ListingAction<StudyRow>> => this.studyActions },
          row: {
            className: (): string => 'pacs-study-row',
            groupClassName: (): string => 'pacs-study',
            decorate: (element: HTMLElement): void => {
              element.title = 'unfold this study\'s series (the study keeps its place)';
            },
          },
          child: listingChild_declare(
            (row: StudyRow): ReadonlyArray<SeriesRow> =>
              row.study.series.map((series: PacsSeries): SeriesRow => ({ study: row.study, studyKey: row.key, series })),
            {
              traits: this.traits,
              key: (row: SeriesRow): string => row.series.seriesUID,
              // The kernel numbers a PACS answer by its SERIES, addressed
              // by VFS path; the patient and study levels above carry no
              // pill, because a number nothing answers to is a lie.
              address: (row: SeriesRow): string | undefined => row.series.vfsPath,
              // A series is a leaf: a click indicates it and its verbs
              // (gather it, open it, browse it, pull it) go to the frame;
              // activating it does nothing, since its verbs are the whole
              // of what it does.
              actions: { of: (): ReadonlyArray<ListingAction<SeriesRow>> => this.actions },
              row: {
                className: (): string => 'pacs-series',
                decorate: (element: HTMLElement, row: SeriesRow): void => {
                  element.dataset['seriesuid'] = row.series.seriesUID;
                },
              },
            },
          ),
        },
      ),
      state: (parts: ListingStateParts): string => this.stateLine_compose(parts),
      empty: (): HTMLElement => element_note('NO STUDIES FOUND'),
    });
  }

  /** The state a series is in, as a word: what STATE sorts and filters by. */
  private state_name(series: PacsSeries): string {
    if (series.pulled === true) return 'pulled';
    return this.badges.badgeStates.get(series.seriesUID)?.status ?? 'idle';
  }

  /** Regenerates the editable command line from the form's filled terms. */
  private command_regenerate(): void {
    const terms: string[] = [];
    for (const { id, term } of FORM_TERMS) {
      const value: string = element_input(this.root, `#${id}`).value.trim();
      if (value.length > 0) terms.push(`${term}:${value}`);
    }
    // One server is the session's context and needs no flag; several is a
    // fan-out, which the line must say so the operator can read what will
    // run before it runs.
    const options: Map<string, true | string> = new Map();
    if (this.anon) options.set('anon', true);
    if (this.chosen.size > 1) options.set('pacsserver', [...this.chosen].join(','));
    this.command.value = terms.length > 0 || this.chosen.size > 1
      ? paneQuery_line({ operands: terms.length > 0 ? [terms.join(',')] : [], options })
      : '';
  }

  /**
   * Arms or disarms standing in for what an answer says about a person.
   *
   * Three things move together, and they have to: the line gains the flag,
   * every field that names a person is masked — including the command line
   * itself, which carries what was typed and is as readable off a screen as
   * the form is — and the answer on stage is cleared. That last is not
   * tidiness. The substitution happens in the kernel, so rows already here
   * were fetched one way or the other; turning the pill cannot turn them,
   * and rows whose state nobody could name are worse than none.
   *
   * @param on - True to stand in.
   */
  private anon_set(on: boolean): void {
    if (on === this.anon) return;
    this.anon = on;
    this.revealed = false;
    this.anonPill.textContent = on ? 'ANON ON' : 'ANON OFF';
    this.anonPill.classList.toggle('pacs-capsule-off', !on);
    this.revealPill.hidden = !on;
    this.model = null;
    // What was sent under the other setting is no longer this pane's to draw.
    this.submissions.clear();
    this.answerOwner_set(null);
    this.listing.rows_set([], { field: 'pending' });
    this.receipt.provenance_show(undefined);
    this.commandOption_set('anon', on ? true : undefined);
    this.masking_apply();
  }

  /**
   * Shows or hides what is typed, while standing in is armed.
   *
   * Masking a field the operator is filling in hides their own typing
   * mistakes from them, and a query put to a hospital PACS for the wrong
   * record number is worse than a visible one. So the mask lifts on
   * request, the way a password field's does.
   *
   * @param on - True to show what was typed.
   */
  private reveal_set(on: boolean): void {
    this.revealed = on;
    this.revealPill.textContent = on ? 'HIDE' : 'REVEAL';
    this.revealPill.classList.toggle('pacs-capsule-off', !on);
    this.masking_apply();
  }

  /** Masks, or stops masking, every field that carries what was typed. */
  private masking_apply(): void {
    const mask: boolean = this.anon && !this.revealed;
    for (const id of IDENTIFYING_FIELDS) {
      element_input(this.root, `#${id}`).type = mask ? 'password' : 'text';
    }
    // The command line spells the same values back. It stays the line that
    // runs — the pane's claim is that what is shown is what runs — but it
    // is not readable from across a room.
    this.command.type = mask ? 'password' : 'text';
  }

  /** Whether the strip of servers is unfolded. */
  /**
   * The line that answered what is on stage, for a desktop replay: as it
   * ran, so a screen-safe answer replays screen-safe. Null when the pane
   * holds no answer, or one it did not ask for itself.
   *
   * @returns The line, or null.
   *
   * @example
   * ```ts
   * const query: string | null = panel.query_get(); // 'pacs query PatientID:… --anon'
   * ```
   */
  public query_get(): string | null {
    const pinned: PaneQuery | null = this.model === null ? null : this.answerQuery_pin();
    return pinned === null ? null : paneQuery_line(pinned);
  }

  /**
   * The answer on stage's question as a screen may show it: the pane's own
   * line, masked under ANON; else the question the answer names (which the
   * kernel stood in for when it was asked with `--anon`).
   *
   * @returns The line, or null when the pane holds no answer.
   *
   * @example
   * ```ts
   * const shown: string | null = panel.queryShown_get(); // 'pacs query PatientID:‹hidden› --anon'
   * ```
   */
  public queryShown_get(): string | null {
    if (this.model === null) return null;
    // Private when the pill says so, or when the question that answered it was.
    if (this.anon || this.answered?.options.has('anon') === true) return QUERY_LINE_HIDDEN;
    return this.answered === null ? `pacs query ${this.model.expression}` : paneQuery_line(this.answered);
  }

  /**
   * Runs the command line as edited.
   *
   * Only pressing RE-QUERY adds `--fresh`, and it is written into the
   * visible line before it runs. Enter on the command line runs the line
   * exactly as it reads — the pane's whole claim is that the line is what
   * runs, and silently appending a flag to it because the pane happens to
   * be showing a replay would make that claim false.
   *
   * @param fresh - True when the operator asked to bypass the stored answer.
   */
  private query_run(fresh: boolean = false): void {
    const typed: string = this.command.value.trim();
    if (typed.length === 0) return;
    // The line is read once into the pane's state, with the query's own
    // grammar, or nothing runs; the line that runs is written from that
    // state, ANON in force as an option straight after the verb.
    const read: PaneQuery | null = paneQuery_parse(typed);
    if (read === null) {
      this.handlers.note('query: the line does not read as one pacs query; write it as Key:Value terms and the query\'s own options');
      return;
    }
    // A patient list is named by an absolute path, so the question kept for
    // a replay or an export asks the same list wherever the session moves.
    if (!patients_areAbsolute(read)) {
      this.handlers.note('query: name the patient list by an absolute path (--patients @/home/…/list.txt), with no ~ or ..');
      return;
    }
    const anonymised: PaneQuery = this.anon ? paneQuery_set(read, 'anon', true) : read;
    const query: PaneQuery = fresh ? paneQuery_set(anonymised, 'fresh', true) : anonymised;
    this.command.value = paneQuery_line(query);
    this.model = null;
    this.listing.rows_set([], { field: 'pending' });
    this.listing.field_get()?.appendChild(this.receipt.waiting_build());
    this.query_submit('query', query, null);
  }

  /**
   * The question kept for the answer on stage, the server it asked written
   * in: a question that named none asked the session's, and a replay or an
   * export must ask that one, whichever the session holds by then. The
   * server is the one the answer says answered, verified against the list
   * CUBE gave the strip; one that cannot be verified pins nothing.
   *
   * @returns The question, or null when the server cannot be verified.
   */
  private answerQuery_pin(): PaneQuery | null {
    if (this.answered === null) return null;
    if (this.answered.options.has('pacsserver')) return this.answered;
    const listed: boolean = this.servers.some((server: PacsServer): boolean => server.identifier === this.answeredServer);
    return listed ? paneQuery_set(this.answered, 'pacsserver', this.answeredServer) : null;
  }

  /**
   * Asks a question this pane holds again, as a desktop replays it: read
   * into the pane's state, ANON taken on when the question was asked under
   * it, and sent as the pane's own, so its answer is drawn here.
   *
   * @param line - The question, as a desktop kept it.
   *
   * @example
   * ```ts
   * pacsPanel.query_replay('pacs query --anon PatientID:1234');
   * ```
   */
  public query_replay(line: string): void {
    const read: PaneQuery | null = paneQuery_parse(line);
    if (read === null) {
      this.handlers.note('query: the kept question does not read as one pacs query; it was not asked again');
      return;
    }
    if (read.options.has('anon')) this.anon_set(true);
    // The stricter wins, and says so: a question kept without ANON is asked under it.
    else if (this.anon) this.handlers.note('query: ANON in force: the kept question is asked anonymised');
    this.command.value = paneQuery_line(read);
    this.query_run();
  }

  /**
   * Sends a question, or an export, as this pane's own: echoed as the fixed
   * line while ANON is on, and owned by its submission's id, so only what
   * this submission answers is drawn as this pane's answer. A newer question
   * supersedes an older one.
   *
   * @param kind - What it is sent for.
   * @param query - The question.
   * @param source - For an export, the submission whose answer it writes.
   */
  private query_submit(kind: Submission['kind'], query: PaneQuery, source: number | null): void {
    const id: number = this.submissionNext++;
    if (kind === 'query') {
      for (const [held, one] of this.submissions) if (one.kind === 'query') this.submissions.delete(held);
    }
    this.submissions.set(id, { kind, query, source });
    if (kind === 'export') this.exportId = id;
    const line: string = paneQuery_line(query);
    const shown: string = this.anon || query.options.has('anon') ? QUERY_LINE_HIDDEN : line;
    void this.handlers.query_submit(line, shown).then(
      (envelopes: ReadonlyArray<WireEnvelope>): void => { this.submission_end(id, envelopes); },
      (): void => { this.submission_end(id, []); },
    );
  }

  /**
   * Takes what a submission came back with. It is over whatever came back:
   * a question with no answer (a failure, a refusal, a stop) says so where
   * the waiting stood; an answer is drawn as this pane's own, bound to the
   * question that asked it; an export says where its table went.
   *
   * @param id - The submission.
   * @param envelopes - What it answered; none when it failed outright.
   */
  private submission_end(id: number, envelopes: ReadonlyArray<WireEnvelope>): void {
    const submission: Submission | undefined = this.submissions.get(id);
    if (submission === undefined) return;
    this.submissions.delete(id);
    const model: PacsQueryModel | null = queryModel_find(envelopes);
    if (submission.kind === 'export') {
      this.receipt.exportEnd_show(id, submission, model);
      return;
    }
    if (model === null) {
      this.receipt.stageNote_show('NO ANSWER');
      return;
    }
    // Replayed, the question asks again, not afresh, of the server it asked;
    // the list that server is verified against is asked for when the strip
    // has none yet.
    this.results_render(model, { id, query: paneQuery_set(submission.query, 'fresh', undefined), server: model.pacsName });
    if (this.servers.length === 0) this.handlers.command_run('pacs list');
    if (model.written !== undefined) this.receipt.wrote_show(model.written);
  }

  /**
   * Binds the answer on stage to the submission that asked for it, or to
   * none: never inherited through a query id another line reused.
   *
   * @param owned - The submission and its question; null for an answer from elsewhere.
   */
  private answerOwner_set(owned: OwnedAnswer | null): void {
    const id: number | null = owned === null ? null : owned.id;
    // What an export wrote belongs to the answer it wrote: a new answer on
    // stage takes the receipt down, and no export out for the old one says
    // its end here.
    if (id !== this.answeredId || id === null) {
      this.receipt.wrote_clear();
      this.exportId = null;
    }
    this.answered = owned === null ? null : owned.query;
    this.answeredId = id;
    this.answeredServer = owned === null ? '' : owned.server;
  }

  /**
   * Sets, or takes away, one option of the line in the command field, read
   * as the query reads it. A line that does not read is left as it is: it
   * is refused when it is asked.
   *
   * @param name - The option's long name.
   * @param value - Its value; undefined to take it away.
   */
  private commandOption_set(name: string, value: true | undefined): void {
    const read: PaneQuery | null = paneQuery_parse(this.command.value.trim());
    if (read !== null) this.command.value = paneQuery_line(paneQuery_set(read, name, value));
  }

  /**
   * Settles an answer from elsewhere that is not to be drawn. A table
   * written from the answer on stage says only where it went: the answer,
   * and what stands behind it, stay. With ANON on, the one answer drawn is
   * this pane's own: while it awaits one, others are left; otherwise an
   * answer from elsewhere is hidden.
   *
   * @param model - The answer.
   * @returns True when it was settled without drawing it.
   */
  private foreign_settle(model: PacsQueryModel): boolean {
    // A receipt from elsewhere is never said: a receipt is this pane's own
    // export's, by its id, and a query id says nothing of who wrote.
    if (model.written !== undefined && this.model?.queryId === model.queryId) return true;
    if (!this.anon) return false;
    const awaiting: boolean = [...this.submissions.values()].some((one: Submission): boolean => one.kind === 'query');
    if (!awaiting) this.receipt.stageNote_show('ANSWER HIDDEN WHILE ANONYMISED');
    return true;
  }

  /**
   * Observes envelopes; a `pacs.query` model repaints the results.
   *
   * @param envelope - Any envelope crossing the session.
   *
   * @example
   * ```ts
   * pacsPanel.envelope_observe(envelope);
   * ```
   */
  public envelope_observe(envelope: WireEnvelope): void {
    if (envelope.model?.kind === PACS_SERVERS_MODEL_KIND) {
      // What `pacs list` says, whoever asked it: the operator typing it in
      // the console fills the strip exactly as the strip's own ask does.
      const listed = pacsServersModelSchema.safeParse(envelope.model.data);
      if (listed.success) this.strip.servers_take(listed.data.servers);
      return;
    }
    if (envelope.model?.kind !== PACS_QUERY_MODEL_KIND) return;
    const parsed = pacsQueryModelSchema.safeParse(envelope.model.data);
    if (!parsed.success) return;
    const model: PacsQueryModel = parsed.data;
    if (this.foreign_settle(model)) return;
    this.results_render(model, null);
  }

  /**
   * Keys an answer's series by their real UIDs, read from the paths its rows
   * act on, keeping each stand-in it drew to say. An answer that drew real
   * UIDs is left as it is.
   *
   * @param model - The answer, as the pane will hold it.
   */
  private uidsReal_take(model: PacsQueryModel): void {
    for (const study of model.studies) {
      for (const series of study.series) {
        const real: string | null = seriesUid_read(series.vfsPath);
        if (real === null || real === series.seriesUID) continue;
        this.uidsShown.set(real, series.seriesUID);
        series.seriesUID = real;
      }
    }
  }

  /**
   * Resets the expanded rows and badge states for a fresh query, auto-opening
   * a lone patient or lone study so an accession query costs no extra gesture.
   *
   * @param model - The decoded answer.
   */
  private freshQuery_open(model: PacsQueryModel): void {
    this.listing.open_clear();
    this.badges.badgeStates.clear();
    // A level holding one row opens itself, at every level: an accession
    // query costs no extra gesture while a cohort still arrives folded.
    const patients: PatientRow[] = this.columns.patientRows_build(model);
    const lone: PatientRow | undefined = patients.length === 1 ? patients[0] : undefined;
    if (lone !== undefined && lone.studies.length > 0) {
      this.listing.open_set(0, [lone.key]);
    }
    if (model.studies.length === 1) {
      this.listing.open_set(1, [study_key(model.studies[0] as PacsStudy, 0)]);
    }
  }

  /**
   * Reconciles one series' badge and progress with the query answer: what the
   * wire reported since the query outranks the answer, except when the answer
   * finds the series home in CUBE after a failed pull.
   *
   * @param series - The series from the query answer.
   * @param sameQuery - Whether this answer repeats the query already on stage.
   */
  private seriesBadge_seed(series: PacsSeries, sameQuery: boolean): void {
    const held: BadgeState | undefined = this.badges.badgeStates.get(series.seriesUID);
    if (held !== undefined && answer_outranksBadge(series, held)) {
      this.badges.badgeState_set(series.seriesUID, { status: 'done', ...(series.pulledFiles !== undefined ? { total: series.pulledFiles } : {}) });
      return;
    }
    if (sameQuery && held !== undefined) return;
    this.badges.seriesProgress.set(series.seriesUID, progress_deriveFromSeries(series));
  }

  /**
   * Takes a query's answer: seeds what is known, then paints.
   *
   * The same query's model can arrive more than once, and a repeat must not
   * undo what the operator has done since the first — a study they unfolded
   * stays unfolded, a retrieve in flight keeps its count. Only a NEW query
   * (a different id, or a query just sent) resets the pane.
   *
   * @param model - The decoded answer.
   * @param owned - The submission of this pane's that answered it, and its question; null for an answer from elsewhere.
   */
  private results_render(model: PacsQueryModel, owned: OwnedAnswer | null): void {
    const sameQuery: boolean = this.model !== null && this.model.queryId === model.queryId;
    this.uidsReal_take(model);
    // Bound to the question that produced THIS answer, never inherited
    // through a query id another line reused.
    this.answerOwner_set(owned);
    this.model = model;
    this.receipt.provenance_show(model.provenance);
    if (!sameQuery) this.freshQuery_open(model);
    for (const study of model.studies) {
      for (const series of study.series) {
        this.seriesBadge_seed(series, sameQuery);
      }
    }
    this.results_repaint();
  }

  /**
   * Puts the answer on stage: one block of patients, keyed by the query, so
   * a repeat of the same answer is the same field and a new query is not.
   * The levels beneath — a patient's studies, a study's series — are the
   * façade's to draw from the child declarations; the tracks their cells
   * register are cleared first, since the rows are rebuilt. The badge
   * registry needs no clearing: it drops elements as it finds them gone,
   * and it holds other panes' badges as well as this one's.
   */
  private results_repaint(): void {
    const model: PacsQueryModel | null = this.model;
    this.studyTracks.clear();
    this.patientTracks.clear();
    if (model === null) {
      this.listing.rows_set([], { field: 'pacs' });
      return;
    }
    this.listing.rows_set(
      [{ key: String(model.queryId), rows: this.columns.patientRows_build(model) }],
      { field: String(model.queryId) },
    );
  }

  /**
   * Composes the bar: the answer's tally ahead of the view's summary.
   *
   * A listing that reports on a set says what happened to every member of
   * it: found, none, and could-not-ask are three answers, not two. The
   * counts describe the answer; the façade's summary describes the view.
   *
   * @param parts - The façade's parts.
   * @returns The line.
   */
  private stateLine_compose(parts: ListingStateParts): string {
    // The state line is composed on every repaint, which is exactly when
    // the frame's GATHER block has to say a new number: a filter narrowing
    // the field narrows what that block would take.
    queueMicrotask((): void => { this.shownActs.shownGather_render(); this.shownActs.shownPull_render(); });
    const words: string[] = [];
    const patients: ReadonlyArray<PacsPatient> = this.model?.patients ?? [];
    if (patients.length > 0) {
      const tally = (state: PacsPatient['status']): number =>
        patients.filter((patient: PacsPatient): boolean => patient.status === state).length;
      words.push(`FOUND ${tally('found')} · NONE ${tally('none')} · UNASKED ${tally('unasked')}`);
    }
    if (parts.filter !== '') words.push(parts.filter);
    return words.join('  ·  ');
  }

  /**
   * Shows or hides the results filter strip (the drawer's FILTER).
   *
   * @example
   * ```ts
   * this.listing.filter_toggle(open);
   * ```
   */
  public filter_toggle(open?: boolean): void {
    this.listing.filter_toggle(open);
  }

  /**
   * Records which series folders have a viewer or a browser on stage and
   * re-lights the rows' verbs to match — called by the surface on every stage
   * change (a pane opened or closed, a regard written, a domain entered, a
   * desktop restored). A verb lights when its result is present and goes dark
   * when it leaves, so the row's verbs read as a live trace of what is open.
   *
   * @param litFolders - Folder path to whether a viewer/browser regards it.
   *
   * @example
   * ```ts
   * pacsPanel.stage_lit(lit);
   * ```
   */
  public stage_lit(litFolders: Map<string, { viewer: boolean; browser: boolean }>): void {
    this.litFolders = litFolders;
    this.selected_refresh();
  }

  /**
   * Re-derives the lit hue on the indicated series' verbs from the live
   * stage (IMAGE/DIR) and the cohort (GATHER): the verbs in the frame are
   * redrawn from their `selected` predicates, and the listing itself never
   * re-renders or jogs.
   */
  private selected_refresh(): void {
    this.listing.indication_refresh();
  }
}
