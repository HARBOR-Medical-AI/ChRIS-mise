/**
 * @file What the surface holds while it wires: every part `surface_wire` builds, in one record private to the surface, each part reading and writing only the members it names.
 *
 * Key components:
 * - `SurfaceState`: every part the surface builds.
 * - `surfaceState_make`: the empty record the surface fills.
 *
 * Typical usage:
 * ```ts
 * const surface: SurfaceState = surfaceState_make();
 * ```
 *
 * Dependencies: none of its own; `surface_wire` (`main.ts`) and its parts (`surface*.ts`) share it.
 *
 * @module
 */
import type { DicomSeriesModel, DicomTagsModel, WireEnvelope } from '@fnndsc/menu';

import type { Asks } from './asks.js';
import type { BinView } from './binView.js';
import type { Browser } from './browser.js';
import type { BuildWatch } from './buildMatch.js';
import type { CapacityPaneModule } from './capacityPane.js';
import type { CohortModule } from './cohort.js';
import type { ConnectionWatch } from './connection.js';
import type { ConsoleModeControl } from './consoleMode.js';
import { PipelineCycler } from './cycler.js';
import type { CatalogueBinding, Desktop } from './desktop.js';
import { DormantRegistry } from './dormant.js';
import type { EditorModule } from './editor.js';
import type { FeedVerbs } from './feedRows.js';
import type { GamesPaneModule } from './gamesPane.js';
import type { HelpPaneHooks, HelpPaneModule } from './helpPane.js';
import type { HostContext } from './hostContext.js';
import { LaneInstrument } from './laneInstrument.js';
import { LayoutManager, type LayoutNode } from './layout.js';
import type { LinkLanding } from './link.js';
import type { FileText, NodeOverlay } from './nodeOverlay.js';
import type { NotesPaneModule } from './notesPane.js';
import { PanelRoster, type PaneInstance, type PaneKind } from './panes.js';
import type { ReadingHostModule } from './readingHost.js';
import type { RestartControl } from './restart.js';
import type { ScriptScreenModule } from './scriptScreen.js';
import type { Side } from './sides.js';
import { StatusBar } from './status.js';
import { SubjectBus } from './subjects.js';
import type { TdControllerModule } from './tdController.js';
import type { TrekBridgeModule } from './trekBridge.js';
import type { VmControllerModule } from './vmController.js';
import { ArgusClient, type SurfaceAsk, type AttachedSession, type ClientHandlers } from '../calypso/client.js';
import type { ChrisLangHost } from '../compositions/chris/lang.js';
import type { ChrisPanes } from '../compositions/chris/panes.js';
import type { ChrisSignals } from '../compositions/chris/signals.js';
import type { ChrisStage } from '../compositions/chris/stage.js';
import { ArgusProgress } from '../console/progress.js';
import { ArgusTerminal } from '../console/terminal.js';
import type { TerminalScreen } from '../console/terminalScreen.js';
import type { PaneAskRequest } from '../features/ask/paneAsk.js';
import { DagPanel } from '../features/dag/panel.js';
import type { FsListingEntry } from '../features/files/entries.js';
import type { PreviewProvider } from '../features/files/entries.js';
import { FilesPanel } from '../features/files/panel.js';
import type { GatherSeries } from '../features/gather/panel.js';
import { ImagePanel } from '../features/image/panel.js';
import { LauncherPanel, type LauncherTile } from '../features/launcher/panel.js';
import { PacsPanel } from '../features/pacs/panel.js';
import { PanesPanel } from '../features/panes/panel.js';
import type { ListingAction } from '../features/roster/row.js';
import { ModelRouter } from '../frame/modelRouter.js';

/**
 * What the surface holds while it wires: every part it builds, read and written by the parts that need it.
 *
 * @example
 * ```ts
 * const surface: SurfaceState = surfaceState_make();
 * ```
 */
export interface SurfaceState {
  /** The surface's token. */
  token: string;
  /** The surface's held. */
  held: AttachedSession;
  /** The surface's backend. */
  backend: string;
  /** Which console the page shows (consoleMode.ts): wired once attached, read */
  consoleMode: ConsoleModeControl | null;
  /** Which backend the session runs over decides the composition: ChRIS's */
  chris: boolean;
  /** The surface's statusBar. */
  statusBar: StatusBar;
  /** The composition's share of the session's signals: the index instrument, */
  signals: ChrisSignals;
  /** A joblet's STOP is a line at the console, `kill %N`, as typed there. */
  laneInstrument: LaneInstrument;
  /** Panel roster: every live controller by pane id, for routing — */
  panels: PanelRoster;
  /** The subject bus: pane linkage as hub-and-spoke subjects. Every regard */
  subjects: SubjectBus;
  /** The host as its modules read it (app/hostContext.ts). The layout, the */
  manageTier: boolean | null;
  /** Whether the daemon was given a door to check a password at, so a READ session can be raised. */
  elevationOffered: boolean;
  /** Raises this session to MANAGE for a line that would act: the person's */
  elevate_ask: (line: string) => Promise<boolean>;
  /** The surface's context. */
  context: HostContext;
  /** Builds the byte route for a path, from where this page was served. */
  binView: BinView;
  /** The surface's binEntry_show. */
  binEntry_show: (id: string, panel: FilesPanel, path: string, kind: "plugin" | "pipeline") => void;
  /** The browser (app/browser.ts): the files pane as this host builds it, */
  vfsUrl_build: (path: string) => string;
  /** The surface's browser. */
  browser: Browser;
  /** The surface's previewProvider. */
  previewProvider: PreviewProvider;
  /** The surface's fileText_fetch. */
  fileText_fetch: (path: string) => Promise<FileText>;
  /** The surface's rootedListing_show. */
  rootedListing_show: (id: string, panel: FilesPanel, path: string) => void;
  /** The surface's listing_refresh. */
  listing_refresh: (id: string, place: string) => void;
  /** The surface's directory_make. */
  directory_make: (id: string, place: string) => void;
  /** The surface's files_deliver. */
  files_deliver: (id: string, place: string, chosen: File[]) => Promise<void>;
  /** The surface's filesBody_stamp. */
  filesBody_stamp: () => HTMLElement;
  /** The surface's rowVerbs_build. */
  rowVerbs_build: (id: string, entry: FsListingEntry, path: string) => ReadonlyArray<ListingAction<FsListingEntry>>;
  /** The surface's filesInstance_build. */
  filesInstance_build: (id: string, primary: boolean, catalogue?: boolean) => PaneInstance;
  /** The session's user, as the prompt context last named it; null before the first. */
  promptUser: string | null;
  /** The session's home, as the prompt context names it; null before the first, or when the backend names none. */
  promptHome: string | null;
  /** The session's identity (user and CUBE), as the prompt last named it. */
  promptIdentity: string | null;
  /** What a bound catalogue processes: the input, and where a run of it lands. */
  catalogueBindings: Map<string, CatalogueBinding>;
  /** Builds one viewer pane instance: a slaved projection of its group's */
  imageInstance_build: (id: string) => PaneInstance;
  /** Builds one viewer pane instance: a slaved projection of its group's */
  tagsInstance_build: (id: string) => PaneInstance;
  /** Builds one viewer pane instance: a slaved projection of its group's */
  tags_ask: (path: string) => Promise<DicomTagsModel | null>;
  /** Builds one viewer pane instance: a slaved projection of its group's */
  tagsPane_follow: (id: string, path: string) => void;
  /** Builds one viewer pane instance: a slaved projection of its group's */
  tagsPane_open: (imageId: string) => string;
  /** Builds one viewer pane instance: a slaved projection of its group's */
  series_ask: (path: string) => Promise<DicomSeriesModel | null>;
  /** Builds one viewer pane instance: a slaved projection of its group's */
  subfolders_ask: (path: string) => Promise<string[]>;
  /** Builds one viewer pane instance: a slaved projection of its group's */
  imagePane_resolve: (fromId: string | null, anchor?: { address: string; modelKind: string; }) => ImagePanel | null;
  /** Builds one viewer pane instance: a slaved projection of its group's */
  image_open: (fromId: string | null, path: string, options?: { force?: boolean; }, onOpen?: (id: string) => void) => Promise<string>;
  /** Opens a series' own CFS folder as a file browser, joined to the series' */
  process_open: (fromId: string, binding: CatalogueBinding) => void;
  /** Leads a catalogue with what this operator ran lately: the kernel's own */
  recent_lead: (panel: FilesPanel) => void;
  /** Opens a feed's graph in a runs pane beside the pane that asks, joined to */
  feed_open: (fromId: string, feedId: number) => void;
  /** RUN: runs an executable on the catalogue's input. The line the strip */
  run_press: (id: string, executable: string, kind: 'plugin' | 'pipeline') => Promise<void>;
  /** The surface's dir_open. */
  dir_open: (folderPath: string) => void;
  /** The GATHER pane: a cohort as a listing, born beside the PACS workspace */
  cohortModule: CohortModule;
  /** The surface's gatherInstance_build. */
  gatherInstance_build: (id: string) => PaneInstance;
  /** The surface's cohort_gather. */
  cohort_gather: (entries: ReadonlyArray<GatherSeries>) => void;
  /** The surface's gather_open. */
  gather_open: (entries: ReadonlyArray<GatherSeries>, host?: string) => string | null;
  /** The surface's viewInstance_build. */
  viewInstance_build: (id: string) => PaneInstance;
  /** Inside a node: the rooted browser over the canvas once the camera has */
  nodeOverlay: NodeOverlay;
  /** The surface's nodeOverlay_open. */
  nodeOverlay_open: (id: string, vfsPath: string) => void;
  /** The surface's nodeOverlay_close. */
  nodeOverlay_close: (id: string, onDone?: () => void) => void;
  /** A feed's tags, name and access: TAG, RENAME, SHARE and the marks' ×, each a visible line (app/tags.ts, app/access.ts). */
  feedVerbs: FeedVerbs;
  /** The ChRIS composition's own panes: RUNS and the UNIVERSE (compositions/chris/panes.ts). */
  chrisPanes: ChrisPanes;
  /** The primary instances carry the preset ids the gutter's trees name. */
  filesPrimary: PaneInstance;
  /** The composition's stage: RUNS, the UNIVERSE and PACS raised whole, their */
  stage: ChrisStage;
  /** Built either way (the frame's closures reach RUNS and PACS), put on the */
  staged: ChrisStage;
  /** PANES is a gutter domain like FILES/RUNS/PACS: its mount is a primary the */
  launcherMount: HTMLElement;
  /** The surface's panesMount. */
  panesMount: HTMLElement;
  /** The surface's filesPanel. */
  filesPanel: FilesPanel;
  /** The surface's dagPanel. */
  dagPanel: DagPanel;
  /** The surface's cycler. */
  cycler: PipelineCycler;
  /** A pane on stage to open an errand beside. */
  consoleClosedSet: ((closed: boolean) => void) | null;
  /** Where a question stands (app/asks.ts): on the pane that provoked it, */
  asks: Asks;
  /** The surface's errandHost_find. */
  errandHost_find: () => string | null;
  /** The surface's errand_open. */
  errand_open: (request: SurfaceAsk) => Promise<string | null>;
  /** The surface's verbLine_run. */
  verbLine_run: (id: string, line: string) => void;
  /** The surface's askOnPane_await. */
  askOnPane_await: (id: string, request: PaneAskRequest) => Promise<string | null>;
  /** The surface's pacsPanel. */
  pacsPanel: PacsPanel;
  /** Lights the PACS rows' verbs from the live stage: a folder gets a viewer */
  pacsStage_relight: () => void;
  /** The tiling tree: presets are the gutter's trees; a feed in view varies */
  layout: LayoutManager;
  /** The surface's dagShown. */
  dagShown: boolean;
  /** The surface's homeTree. */
  homeTree: () => LayoutNode;
  /** Disposes split-born instances the current tree no longer holds; the */
  pillPane_spawn: (parentId: string, binding: 'view' | 'fs' | 'empty', dir: 'row' | 'col', before: boolean) => string | null;
  /** The surface's dormant. */
  dormant: DormantRegistry;
  /** The desktop: the stage captured as a script of console lines, and */
  desktop: Desktop;
  /** The surface's birth_record. */
  birth_record: (childId: string, parent: string, dir: "row" | "col", before: boolean, binding?: string) => void;
  /** The surface's domain_enter. */
  domain_enter: (preset: string) => void;
  /** The surface's orphans_dispose. */
  orphans_dispose: () => void;
  /** The surface's stageDesktop_capture. */
  stageDesktop_capture: () => void;
  /** The surface's group_restore. */
  group_restore: (id: string) => Promise<void>;
  /** The surface's home_apply. */
  home_apply: () => void;
  /** The launcher is the EMPTY state, so the moment anything opens it is no */
  launcher_enter: () => void;
  /** The dashboard alone on the screen steps aside for the full surface. */
  landing_leave: (quiet?: boolean) => void;
  /** The surface's launcher_yield. */
  launcher_yield: () => void;
  /** Whether the daemon's own code on disk has moved since it started (the */
  daemonStale: boolean;
  /** The surface's launcherTiles_build. */
  launcherTiles_build: () => Promise<ReadonlyArray<LauncherTile>>;
  /** The surface's launcherPanel. */
  launcherPanel: LauncherPanel;
  /** The surface's panesPanel. */
  panesPanel: PanesPanel;
  /** The surface's dag_summon. */
  dag_summon: () => void;
  /** Creates a fresh pane instance, registered and chromed for the tree. A */
  instance_spawn: (kind: PaneKind, inheritFrom?: string) => PaneInstance;
  /** Wires one pane's chrome under the machinery-behind-the-frame rule: at */
  paneBar_note: (paneId: string, text: string) => void;
  /** Wires one pane's chrome under the machinery-behind-the-frame rule: at */
  pane_move: (paneId: string, side: Side) => string;
  /** Wires one pane's chrome under the machinery-behind-the-frame rule: at */
  pane_flip: (paneId: string) => string;
  /** Wires one pane's chrome under the machinery-behind-the-frame rule: at */
  pane_resize: (paneId: string, side: Side, step: number) => string;
  /** Wires one pane's chrome under the machinery-behind-the-frame rule: at */
  chordKeys_format: (selector: string, move: boolean) => string;
  /** A pane's chrome (app/paneChrome.ts): the drawer behind its handle and */
  pane_chrome_wire: (id: string, kind: string, mount: HTMLElement) => void;
  /** Keyboard machinery, tmux-shaped: Ctrl-B is the prefix — it opens the */
  consoleFocused: boolean;
  /** The surface's consoleFocused_set. */
  consoleFocused_set: (value: boolean) => void;
  /** The surface's drawers_close. */
  drawers_close: () => boolean;
  /** The mode frame is transient chrome like a drawer: a frame that got out */
  modeFrames_close: () => boolean;
  /** A claimed empty pane becomes what its command projected. */
  router: ModelRouter;
  /** Turns an empty pane into a new pane of a kind. */
  pane_replace: (emptyId: string, kind: PaneKind) => PaneInstance;
  /** The surface's pane_claim. */
  pane_claim: (emptyId: string, kind: PaneKind, envelopes: WireEnvelope[]) => void;
  /** The HELP pane and the editor: modules of their own (app/helpPane.ts, app/editor.ts). */
  paneHooks: HelpPaneHooks;
  /** The surface's helpPane. */
  helpPane: HelpPaneModule;
  /** The surface's help_open. */
  help_open: () => string;
  /** The surface's gamesPane. */
  gamesPane: GamesPaneModule;
  /** trek takes the screen: a program over ARGUS, given back when the game ends. */
  trekBridge: TrekBridgeModule;
  /** The reading screen: one imaging study over the page, given back on STUDIES (app/readingHost.ts). */
  reading: ReadingHostModule;
  /** `cluster` in a stratus session takes the screen as the controller, given back on LEAVE (app/tdController.ts). */
  clusterNames_seen: (names: string[]) => void;
  /** The surface's tdController. */
  tdController: TdControllerModule;
  /** `scripts` in a stratus session takes the screen as the script screen, over the library or one script (app/scriptScreen.ts, D17). */
  scriptScreen: ScriptScreenModule;
  /** `vm` in a stratus session takes the screen as the VM controller, over one machine or a new one (app/vmController.ts, D17 revised). */
  vmNames_seen: (names: string[]) => void;
  /** The surface's vmController. */
  vmController: VmControllerModule;
  /** The surface's notesPane. */
  notesPane: NotesPaneModule;
  /** CAPACITY: what the region has free, as a pane (app/capacityPane.ts, #1284). */
  capacityPane: CapacityPaneModule;
  /** The surface's editorModule. */
  editorModule: EditorModule;
  /** The left gutter dismisses from its own edge, as the header does from the */
  gutterAway_set: (away: boolean) => void;
  /** The surface's domainPress. */
  domainPress: (preset: string, navigate: () => void) => void;
  /** RUNS-02's gesture, as a function: the DAG takes the whole workspace and */
  runs_show: (filter?: string) => void;
  /** The UNIVERSE takes the stage: its own preset, its one primary pane, */
  universe_show: () => void;
  /** Raises the STUDIES stage and brings its list up to date. */
  studies_show: () => void;
  /** ------------------------------------------------------------ the language */
  paneKind_get: (id: string) => PaneKind | null;
  /** The console language's host (app/consoleHost.ts): what a typed sentence */
  argusHost: ChrisLangHost;
  /** The command line: prefix-: (tmux tradition) or the LANG capsule. One */
  palette: HTMLElement;
  /** The surface's paletteInput. */
  paletteInput: HTMLInputElement;
  /** The surface's paletteResult. */
  paletteResult: HTMLElement;
  /** The surface's langPill. */
  langPill: HTMLElement;
  /** The surface's palette_open. */
  palette_open: () => void;
  /** The surface's palette_close. */
  palette_close: () => void;
  /** The surface's drawerStatus. */
  drawerStatus: HTMLElement;
  /** The surface's mode_show. */
  mode_show: (mode: string) => void;
  /** The surface's terminal. */
  terminal: ArgusTerminal;
  /** Progress describes a running command, so nothing it draws may outlive */
  progress: ArgusProgress;
  /** The surface's restart. */
  restart: RestartControl;
  /** The watch over the page's connection: says when it goes, and attaches again. */
  connection: ConnectionWatch;
  /** The surface's buildWatch. */
  buildWatch: BuildWatch;
  /** The console as a terminal (#1125): built once the daemon says it offers */
  consoleScreen: TerminalScreen | null;
  /** What a console command's answers move beyond the console: `say` speaks, */
  consoleModels_take: (envelopes: ReadonlyArray<WireEnvelope>) => void;
  /** The surface's attached. */
  attached: AttachedSession;
  /** The handlers, all of them in place. What the session said since it acknowledged the attach is still held: */
  handlersLive: ClientHandlers;
  /** A question the session puts to the surface, answered where it belongs. */
  handlersAsk: ClientHandlers;
  /** What the session tells the surface: edits, the prompt, telemetry, lines, other surfaces, staleness, closing, watches, numbering. */
  handlersSession: ClientHandlers;
  /** Every envelope seen, and the connection lost. */
  handlersObserve: ClientHandlers;
  /** The surface's client. */
  client: ArgusClient;
  /** The splash is the composition's: ChRIS's brain, stratus's TD mark, or */
  stratus: boolean;
  /** The console joins the drawer grammar: its header is a handle, its */
  consoleDrawer: HTMLElement;
  /** A link (`url` in chell, LINK on a graph) lands where it points, once: */
  viewed: string | null;
  /** The surface's landing. */
  landing: LinkLanding | null;
}

/**
 * An empty record for the surface to fill as it wires, in the order it always has.
 *
 * @returns The record.
 *
 * @example
 * ```ts
 * const surface: SurfaceState = surfaceState_make();
 * ```
 */
export function surfaceState_make(): SurfaceState {
  return {} as SurfaceState;
}
