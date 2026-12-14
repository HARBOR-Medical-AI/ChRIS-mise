/**
 * @file The surface's host, wired in the order it always has been: the composition, the host context, the browser and the catalogue, the openers, RUN, the cohort.
 *
 * Key components:
 * - `surfaceComposition_wire`, `surfaceContext_make`, `surfaceBrowser_wire`, `surfaceOpeners_wire`, `surfaceRecents_wire`, `surfaceRun_wire`, `surfaceCohort_wire`: the parts, in their order.
 *
 * Typical usage:
 * ```ts
 * surfaceComposition_wire(surface);
 * ```
 *
 * Dependencies: the surface's record (`surfaceState.ts`); called by `surface_wire` (`main.ts`).
 *
 * @module
 */
import { ansi_strip, ANSWER_MODEL_KINDS, elements_read, pluginInstanceRowSchema, runScheduledSchema, type WireEnvelope } from '@fnndsc/menu';

import { binView_wire } from './binView.js';
import { browser_wire } from './browser.js';
import { cohort_wire } from './cohort.js';
import type { CatalogueBinding, Desktop, ReplayPlace } from './desktop.js';
import { DormantRegistry } from './dormant.js';
import { LaneInstrument } from './laneInstrument.js';
import { LayoutManager } from './layout.js';
import { consoleRaise_ask, raiseAsk_make } from './lineRun.js';
import { paneInstance_dispose, paneInstance_get, PanelRoster, type PaneInstance, type PaneKind } from './panes.js';
import { sound_play } from './sounds.js';
import { StatusBar } from './status.js';
import { SubjectBus, type RegardValue } from './subjects.js';
import type { SurfaceState } from './surfaceState.js';
import { themePill } from './themePill.js';
import { ArgusClient, type ExecuteOutcome, type SurfaceAsk } from '../calypso/client.js';
import { vfsUrl_build as routeVfsUrl_build, downloadUrl_build as routeDownloadUrl_build } from '../calypso/routes.js';
import { chrisDicom_make } from '../compositions/chris/dicom.js';
import { chrisLanguage, type ChrisLangHost } from '../compositions/chris/lang.js';
import { chrisSignals_make } from '../compositions/chris/signals.js';
import { stratusLanguage, type StratusLangHost } from '../compositions/stratus/lang.js';
import { language_extend } from '../console/argusLang.js';
import { ArgusTerminal } from '../console/terminal.js';
import type { PaneAskRequest } from '../features/ask/paneAsk.js';
import { DagPanel } from '../features/dag/panel.js';
import { extension_isImage } from '../features/files/entries.js';
import { FilesPanel } from '../features/files/panel.js';
import { runLine_compose, runLine_executable, runLine_hasTitle, runLine_titleAppend } from '../features/files/runLine.js';
import type { GatherSeries } from '../features/gather/panel.js';
import { PacsPanel } from '../features/pacs/panel.js';
import { more_wire } from '../features/roster/more.js';
import { RAISE_CONFIRM_WORD, raiseBy_get } from '../features/takeover/raise.js';
import { UniversePanel } from '../features/universe/panel.js';
import { ViewerPanel } from '../features/view/panel.js';
import { element_require, template_stamp, pane_find } from '../frame/dom.js';

/** How many executables the catalogue leads with, and how far back it looks for them. */
const RECENT_SHOWN: number = 5;
const RECENT_LOOKBACK: number = 40;

/**
 * The composition the backend decides: the status bar, the signals and lane, the panels, the languages, the subject bus and what a regard writes.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceComposition_wire(surface);
 * ```
 */
export function surfaceComposition_wire(s: Pick<SurfaceState, 'argusHost' | 'backend' | 'chris' | 'client' | 'consoleMode' | 'dagPanel' | 'laneInstrument' | 'pacsPanel' | 'pacsStage_relight' | 'panels' | 'runs_show' | 'scriptScreen' | 'signals' | 'statusBar' | 'subjects' | 'tdController' | 'terminal' | 'vmController'>): void {
  // Which console the page shows (consoleMode.ts): wired once attached, read
  // by the questions that have no pane to stand on.
  s.consoleMode = null;
  // Which backend the session runs over decides the composition: ChRIS's
  // panes, words, tiles and instruments, or the frame alone. Asked before
  // anything is built; a daemon older than the question is ChRIS.
  s.chris = s.backend === 'chris';
  // One declaration on the body: what a composition owns in the page's own
  // markup (its gutter domains, its header band and instrument) stands only
  // under that composition.
  document.body.dataset['composition'] = s.backend;
  // The theme follows the session: the cloud's own look and its own remembered choice, never ChRIS's.
  themePill?.session_set(s.backend === 'stratus' ? 'stratus' : 'chris');
  s.statusBar = new StatusBar(document);
  // The composition's share of the session's signals: the index instrument,
  // and RUNS, the universe and PACS (compositions/chris/signals.ts).
  s.signals = !s.chris ? { promptContext_take: (): void => undefined, telemetry_take: (): void => undefined, progress_take: (): void => undefined } : chrisSignals_make(element_require('index-instrument'), {
    dag_primary: (): DagPanel => s.dagPanel,
    dag_instances: (): DagPanel[] => s.panels.values('dag'),
    universes: (): UniversePanel[] => s.panels.values('universe'),
    pacs: (): PacsPanel => s.pacsPanel,
    runs_show: (filter: string): void => s.runs_show(filter),
  });
  // A joblet's STOP is a line at the console, `kill %N`, as typed there.
  s.laneInstrument = new LaneInstrument(element_require('lane-instrument'), undefined, (line: string): void => { void s.terminal.line_run(line); });
  // The beat's age moves on the surface's own clock, not only on beats.
  window.setInterval((): void => s.laneInstrument.tick(), 500);

  // Panel roster: every live controller by pane id, for routing —
  // targeted progress, and the claim rule for console-issued models.
  s.panels = new PanelRoster();
  // The composition's words in the language (compositions/chris/lang.ts):
  // installed before any pane's chrome reads the chords.
  if (s.chris) language_extend(chrisLanguage((): ChrisLangHost => s.argusHost));
  // `cluster` takes the screen as the controller (compositions/stratus/lang.ts).
  if (s.backend === 'stratus') language_extend(stratusLanguage((): StratusLangHost => ({ ...s.argusHost, controller_open: (name: string): Promise<string> => s.tdController.open(name), script_open: (path: string): Promise<string> => s.scriptScreen.open(path), vm_open: (name: string): Promise<string> => s.vmController.open(name) })));

  // The subject bus: pane linkage as hub-and-spoke subjects. Every regard
  // write also flows to the daemon as session truth (the two-layer model).
  s.subjects = new SubjectBus();
  s.subjects.writeObserver_set((value: RegardValue, groupId: string): void => {
    s.client.regard_send({
      address: value.address,
      ...(value.modelKind !== undefined ? { modelKind: value.modelKind } : {}),
      groupId,
      paneId: value.paneId,
    });
    // A pane's regard just changed — re-light the PACS rows' verbs to match.
    s.pacsStage_relight();
  });
}

/**
 * The cloud door's tier and its elevation, and the host context every module is wired with.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceContext_make(surface);
 * ```
 */
export function surfaceContext_make(s: Pick<SurfaceState, 'client' | 'consoleClosedSet' | 'consoleMode' | 'context' | 'dormant' | 'elevate_ask' | 'elevationOffered' | 'layout' | 'manageTier' | 'panels' | 'scriptScreen' | 'statusBar' | 'subjects' | 'tdController' | 'terminal' | 'vmController'>): void {

  /**
   * The host as its modules read it (app/hostContext.ts). The layout, the
   * dormant groups, the terminal and the client are made further down; a
   * module reads them when it is called, never at wiring.
   */
  /** The cloud door's answer, known once the session is attached; null outside a stratus session. */
  s.manageTier = null;
  /** Whether the daemon was given a door to check a password at, so a READ session can be raised. */
  s.elevationOffered = false;
  /**
   * Raises this session to MANAGE for a line that would act: the person's
   * password asked once, in the frame, where the line was pressed (the
   * takeover's strip, or the console's own input line), checked by the
   * daemon at the door they logged in by, and every stratus screen redrawn
   * with the answer (D14). Nothing floats over the surface.
   */
  s.elevate_ask = async (line: string): Promise<boolean> => {
    if (s.manageTier === true) return true;
    if (!s.elevationOffered) { s.terminal.line_note(`${line}: entered as READ, and this session cannot be raised: it was started without a door to ask`); return false; }
    const confirming: boolean = raiseBy_get() === 'confirm';
    const message: string = confirming
      ? `MANAGE · for: ${line} · this session was entered as READ; YES makes it MANAGE until you leave it, so it may change the cloud and bill (you are this machine's own user: no password is asked); NO, or nothing, keeps READ`
      : `MANAGE · your password, for: ${line} · this session was entered as READ; your password, checked at the door you logged in by, makes it MANAGE until you leave it (it crosses once, kept nowhere); NO, or nothing, keeps READ`;
    // Marked as this page's own where it is made: only this question is drawn as the door, never one the session sends.
    const request: SurfaceAsk = raiseAsk_make(line, message);
    const said: string | null = s.tdController.active_is() ? await s.tdController.ask(request)
      : s.vmController.active_is() ? await s.vmController.ask(request)
        : s.scriptScreen.active_is() ? await s.scriptScreen.ask(request)
          : await consoleRaise_ask(s, line, message);
    // At a local door only a yes raises (the bar's YES · MANAGE, the console's y); anything else keeps READ.
    const password: string | null = confirming ? (/^y(es)?$/i.test((said ?? '').trim()) ? RAISE_CONFIRM_WORD : null) : said;
    if (password === '' || password === null) return false;
    const answer: { granted: boolean; reason?: string } = await s.client.elevate(password);
    if (!answer.granted) { s.terminal.line_note(`MANAGE refused: ${answer.reason ?? 'the door said no'}`); return false; }
    s.manageTier = true;
    s.statusBar.mode_show(true);
    s.tdController.mode_refresh();
    s.scriptScreen.mode_refresh();
    s.vmController.mode_refresh();
    s.terminal.line_note('MODE MANAGE: this session may build, tear down and spend, each after its own question, until you leave it');
    return true;
  };
  s.context = {
    get layout(): LayoutManager { return s.layout; },
    panels: s.panels,
    paneInstance_get,
    subjects: s.subjects,
    get dormant(): DormantRegistry { return s.dormant; },
    sound: sound_play,
    get terminal(): ArgusTerminal { return s.terminal; },
    get client(): ArgusClient { return s.client; },
    manage_is: (): boolean | null => s.manageTier,
    elevation_is: (): boolean => s.elevationOffered,
    elevate_ask: s.elevate_ask,
  };
}

/**
 * The /bin view and the browser, the session's user as the prompt names it, and the catalogue bindings.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceBrowser_wire(surface);
 * ```
 */
export function surfaceBrowser_wire(s: Pick<SurfaceState, 'askOnPane_await' | 'binEntry_show' | 'binView' | 'browser' | 'catalogueBindings' | 'cohort_gather' | 'context' | 'directory_make' | 'fileText_fetch' | 'filesBody_stamp' | 'filesInstance_build' | 'files_deliver' | 'image_open' | 'listing_refresh' | 'previewProvider' | 'process_open' | 'promptHome' | 'promptIdentity' | 'promptUser' | 'rootedListing_show' | 'rowVerbs_build' | 'run_press' | 'token' | 'verbLine_run' | 'vfsUrl_build'>): void {

  /** Builds the byte route for a path, from where this page was served. */
  /**
   * A /bin entry as the graph it is (app/binView.ts): a pipeline's nodes or
   * a plugin's one, the dive into a node, the form a bound catalogue makes
   * of it. The catalogue bindings and RUN are its hooks.
   */
  s.binView = binView_wire(s.context, {
    catalogue_find: (paneId: string): CatalogueBinding | undefined => s.catalogueBindings.get(paneId),
    run_press: (paneId: string, executable: string, kind: 'plugin' | 'pipeline'): void => { void s.run_press(paneId, executable, kind); },
  });
  s.binEntry_show = s.binView.entry_show;

  /**
   * The browser (app/browser.ts): the files pane as this host builds it,
   * its readers, its rooted listings and history, its binding to the cwd,
   * its row and selection verbs. The host's routes, opens, asks, cohort and
   * /bin view are its hooks, read when called.
   */
  s.vfsUrl_build = (path: string): string => routeVfsUrl_build(path, s.token);
  s.browser = browser_wire(s.context, {
    vfsUrl_build: s.vfsUrl_build,
    downloadUrl_build: (path: string): string => routeDownloadUrl_build(path, s.token),
    image_open: (fromId: string, path: string): Promise<string> => s.image_open(fromId, path),
    process_open: (fromId: string, binding: CatalogueBinding): void => s.process_open(fromId, binding),
    run_press: (paneId: string, executable: string, kind: 'plugin' | 'pipeline'): void => { void s.run_press(paneId, executable, kind); },
    cohort_gather: (entries: ReadonlyArray<GatherSeries>): void => s.cohort_gather(entries),
    verbLine_run: (paneId: string, line: string): void => s.verbLine_run(paneId, line),
    askOnPane_await: (paneId: string, request: PaneAskRequest): Promise<string | null> => s.askOnPane_await(paneId, request),
    binEntry_show: s.binEntry_show,
    catalogue_find: (paneId: string): CatalogueBinding | undefined => s.catalogueBindings.get(paneId),
    promptUser: (): string | null => s.promptUser,
    promptHome_get: (): string | null => s.promptHome,
    template_stamp,
    pane_find,
  });
  ({ previewProvider: s.previewProvider, fileText_fetch: s.fileText_fetch, rootedListing_show: s.rootedListing_show, listing_refresh: s.listing_refresh, directory_make: s.directory_make, files_deliver: s.files_deliver, filesBody_stamp: s.filesBody_stamp, rowVerbs_build: s.rowVerbs_build } = s.browser);
  s.filesInstance_build = s.browser.instance_build;

  /** The session's user, as the prompt context last named it; null before the first. */
  s.promptUser = null;
  /** The session's home, as the prompt context names it; null before the first, or when the backend names none. */
  s.promptHome = null;
  /** The session's identity (user and CUBE), as the prompt last named it. */
  s.promptIdentity = null;

  /** What a bound catalogue processes: the input, and where a run of it lands. */
  s.catalogueBindings = new Map();
}

/**
 * The pane builders of the composition, and PROCESS: a catalogue opened beside a pane, bound to what it acts on.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceOpeners_wire(surface);
 * ```
 */
/**
 * Spawns a pane of `kind` and splits it beside `host` using the current replay placement, disposing on failure.
 *
 * @param s - The surface state subset.
 * @param kind - The pane kind to spawn.
 * @param host - The host pane id to split.
 * @param inheritFrom - The optional pane id to inherit link group from.
 * @returns The spawned pane id, or null when the split failed.
 */
function splitPane_spawn(
  s: Pick<SurfaceState, 'birth_record' | 'desktop' | 'instance_spawn' | 'layout'>,
  kind: PaneKind,
  host: string,
  inheritFrom?: string,
): string | null {
  const spawned: PaneInstance = s.instance_spawn(kind, inheritFrom);
  if (!s.layout.leaf_split(host, s.desktop.replayPlace_get()?.dir ?? 'col', spawned.id, s.desktop.replayPlace_get()?.before ?? false)) {
    paneInstance_dispose(spawned.id);
    s.layout.mount_remove(spawned.id);
    return null;
  }
  s.birth_record(spawned.id, host, s.desktop.replayPlace_get()?.dir ?? 'col', s.desktop.replayPlace_get()?.before ?? false);
  return spawned.id;
}

/**
 * Collects distinct recent plugin names for the current user from a single `pluginInstanceList` envelope.
 *
 * @param data - The envelope model data.
 * @param promptUser - The current session username, or null.
 * @param names - The accumulator of distinct plugin names.
 */
function recentEnvelope_collect(data: unknown, promptUser: string | null, names: string[]): void {
  for (const row of elements_read(data, pluginInstanceRowSchema).kept) {
    if (promptUser !== null && row.owner !== undefined && row.owner !== promptUser) continue;
    if (row.pluginName === 'pl-dircopy') continue;
    const name: string = `${row.pluginName}-v${row.pluginVersion}`;
    if (!names.includes(name)) names.push(name);
    if (names.length >= RECENT_SHOWN) return;
  }
}

/**
 * Extracts up to `RECENT_SHOWN` distinct recent plugin names for the current user from a `plugininstance list` outcome.
 *
 * @param outcome - The execution outcome.
 * @param promptUser - The current session username, or null.
 * @returns The recent plugin names, or null when none.
 */
function recentNames_extract(outcome: ExecuteOutcome, promptUser: string | null): string[] | null {
  const names: string[] = [];
  for (const envelope of outcome.envelopes) {
    if (envelope.model?.kind !== ANSWER_MODEL_KINDS.pluginInstanceList) continue;
    recentEnvelope_collect(envelope.model.data, promptUser, names);
  }
  return names.length === 0 ? null : names;
}

/**
 * Resolves the initial command line for a catalogue RUN before any feed-title prompt.
 *
 * @param panel - The catalogue files panel.
 * @param binding - The catalogue binding.
 * @param executable - The executable name.
 * @returns The existing or newly composed command line.
 */
function catalogueInitialLine_resolve(panel: FilesPanel, binding: CatalogueBinding, executable: string): string {
  const line: string = panel.commandLine_get();
  if (line === '' || runLine_executable(line) !== executable) return runLine_compose(binding.input, executable);
  return line;
}

/**
 * Prompts on `id` for a new feed title and appends it to `line`.
 *
 * @param s - The surface state subset.
 * @param id - The catalogue pane id.
 * @param binding - The catalogue binding.
 * @param line - The base command line.
 * @returns The command line with title appended, or null when the prompt was cancelled.
 */
async function catalogueTitleLine_ask(
  s: Pick<SurfaceState, 'askOnPane_await'>,
  id: string,
  binding: CatalogueBinding,
  line: string,
): Promise<string | null> {
  const suggested: string = binding.input.split('/').filter(Boolean).pop() ?? 'feed';
  const title: string | null = await s.askOnPane_await(id, { message: 'Feed title: ', kind: 'text', suggest: suggested, commit: 'RUN' });
  const wanted: string = (title ?? '').trim();
  if (wanted === '') return null;
  return runLine_titleAppend(line, wanted);
}

/**
 * Applies the outcome of a catalogue RUN to the terminal and catalogue panel.
 *
 * @param s - The surface state subset.
 * @param panel - The catalogue files panel.
 * @param outcome - The command execution outcome.
 */
function catalogueOutcome_apply(
  s: Pick<SurfaceState, 'client' | 'terminal'>,
  panel: FilesPanel,
  outcome: ExecuteOutcome,
): void {
  s.terminal.outcome_write(outcome);
  if (outcome.envelopes.some((envelope): boolean => envelope.model?.kind === 'fs.cwd')) {
    void s.client.line_execute('ls', { silent: true });
  }
  const scheduled: WireEnvelope | undefined = outcome.envelopes.find(
    (envelope: WireEnvelope): boolean => envelope.model?.kind === 'run.scheduled' || envelope.model?.kind === 'pipeline.scheduled',
  );
  const landed = runScheduledSchema.safeParse(scheduled?.model?.data);
  if (landed.success) {
    panel.run_show(landed.data.feedId);
    return;
  }
  const refusal: string = ansi_strip(outcome.envelopes.map((envelope: WireEnvelope): string => envelope.renderedErr ?? '').join(' ')).trim().split('\n')[0] ?? '';
  const indicated: string | null = panel.indicated_get();
  if (indicated !== null) panel.rowReadout_show(indicated, refusal === '' ? 'NOT SCHEDULED' : refusal.toUpperCase().slice(0, 80));
}

/**
 * Wires the DICOM panes and the PROCESS catalogue opener onto the surface.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceOpeners_wire(surface);
 * ```
 */
export function surfaceOpeners_wire(s: Pick<SurfaceState, 'birth_record' | 'catalogueBindings' | 'client' | 'desktop' | 'errandHost_find' | 'feed_open' | 'imageInstance_build' | 'imagePane_resolve' | 'image_open' | 'instance_spawn' | 'launcher_yield' | 'layout' | 'panels' | 'process_open' | 'recent_lead' | 'rootedListing_show' | 'series_ask' | 'subfolders_ask' | 'subjects' | 'tagsInstance_build' | 'tagsPane_follow' | 'tagsPane_open' | 'tags_ask' | 'terminal' | 'vfsUrl_build'>): void {

  // The DICOM panes: a series or volume, and its instance's tags
  // (compositions/chris/dicom.ts), bound to this surface.
  ({ imageInstance_build: s.imageInstance_build, tagsInstance_build: s.tagsInstance_build, tags_ask: s.tags_ask, tagsPane_follow: s.tagsPane_follow, tagsPane_open: s.tagsPane_open, series_ask: s.series_ask, subfolders_ask: s.subfolders_ask, imagePane_resolve: s.imagePane_resolve, image_open: s.image_open } = chrisDicom_make({
    client: (): ArgusClient => s.client,
    terminal: (): ArgusTerminal => s.terminal,
    panels: (): PanelRoster => s.panels,
    subjects: (): SubjectBus => s.subjects,
    layout: (): LayoutManager => s.layout,
    desktop: (): Desktop => s.desktop,
    instance_spawn: (kind: PaneKind, inheritFrom?: string): PaneInstance => s.instance_spawn(kind, inheritFrom),
    errandHost_find: (): string | null => s.errandHost_find(),
    launcher_yield: (): void => s.launcher_yield(),
    birth_record: (childId: string, parent: string, dir: 'row' | 'col', before: boolean, binding?: string): void =>
      s.birth_record(childId, parent, dir, before, binding),
    vfsUrl_build: (path: string): string => s.vfsUrl_build(path),
  }));

  /**
   * Opens a series' own CFS folder as a file browser, joined to the series'
   * group so the browser and its viewer are one restorable group. A browser
   * already showing this folder is reused; a viewer on stage for the series
   * lends its group, else the browser anchors the group on the folder.
   */
  /**
   * PROCESS: opens `/bin` as a catalogue bound to an input, right of the pane
   * the verb was pressed in and joined to its group, so the operator picks
   * what to run from a listing — the same gesture as every other choice.
   *
   * @param fromId - The pane PROCESS was pressed in.
   * @param binding - The input, and the feed/node a run of it lands in.
   */
  s.process_open = (fromId: string, binding: CatalogueBinding): void => {
    s.launcher_yield();
    const shown: Set<string> = new Set(s.layout.panes_shown());
    for (const [id, bound] of s.catalogueBindings) {
      if (shown.has(id) && bound.input === binding.input) { s.layout.focus_set(id); return; }
    }
    const host: string = shown.has(fromId) ? fromId : (s.errandHost_find() ?? fromId);
    const spawnedId: string | null = splitPane_spawn(s, 'catalogue', host, fromId);
    if (spawnedId === null) return;
    s.catalogueBindings.set(spawnedId, binding);
    const panel: FilesPanel | undefined = s.panels.get('files', spawnedId);
    if (panel === undefined) return;
    const nodeSuffix: string = binding.node === null ? '' : ` · node ${binding.node}`;
    panel.binding_set({
      input: binding.input,
      place: binding.feed === null ? 'new feed' : `feed ${binding.feed}${nodeSuffix}`,
    });
    panel.feedOpen_declare((feedId: number): void => s.feed_open(spawnedId, feedId));
    s.rootedListing_show(spawnedId, panel, '/bin');
    s.recent_lead(panel);
    s.layout.focus_set(spawnedId);
  };

}

/**
 * The recent runs a catalogue leads with, and a feed opened as its graph beside a pane.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceRecents_wire(surface);
 * ```
 */
export function surfaceRecents_wire(s: Pick<SurfaceState, 'birth_record' | 'client' | 'desktop' | 'errandHost_find' | 'feed_open' | 'instance_spawn' | 'launcher_yield' | 'layout' | 'panels' | 'promptUser' | 'recent_lead'>): void {

  /**
   * Leads a catalogue with what this operator ran lately: the kernel's own
   * instance listing (newest first, as a model), reduced to the distinct
   * executables of the operator's runs, the feed root's copy left out.
   *
   * @param panel - The catalogue.
   */
  s.recent_lead = (panel: FilesPanel): void => {
    const fields: string = 'id,plugin_name,plugin_version,owner_username';
    void s.client.line_execute(`plugininstance list --limit ${RECENT_LOOKBACK} --fields ${fields}`, { silent: true, observe: false })
      .then((outcome: ExecuteOutcome): void => {
        panel.recent_set(recentNames_extract(outcome, s.promptUser));
      })
      .catch((): void => { /* no history is no block */ });
  };

  /**
   * Opens a feed's graph in a runs pane beside the pane that asks, joined to
   * its group — what a run's FEED capsule does.
   *
   * @param fromId - The pane asking.
   * @param feedId - The feed.
   */
  s.feed_open = (fromId: string, feedId: number): void => {
    s.launcher_yield();
    const shown: Set<string> = new Set(s.layout.panes_shown());
    for (const [id, panel] of s.panels.entries('dag')) {
      if (id !== 'dag' && shown.has(id) && panel.feed_get() === feedId) { s.layout.focus_set(id); return; }
    }
    const host: string = shown.has(fromId) ? fromId : (s.errandHost_find() ?? fromId);
    const spawnedId: string | null = splitPane_spawn(s, 'dag', host, fromId);
    if (spawnedId === null) return;
    s.panels.get('dag', spawnedId)?.feed_enter(feedId);
  };
}

/**
 * RUN: a catalogue's line run on its input, the feed it lands in followed.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceRun_wire(surface);
 * ```
 */
export function surfaceRun_wire(s: Pick<SurfaceState, 'askOnPane_await' | 'catalogueBindings' | 'client' | 'panels' | 'run_press' | 'terminal'>): void {

  s.run_press = async (id: string, executable: string, kind: 'plugin' | 'pipeline'): Promise<void> => {
    const binding: CatalogueBinding | undefined = s.catalogueBindings.get(id);
    const panel: FilesPanel | undefined = s.panels.get('files', id);
    if (binding === undefined || panel === undefined) return;
    const refuse = (reason: string): void => {
      s.terminal.output_write('err', `\x1b[31m${reason}\x1b[0m\n`);
      const indicated: string | null = panel.indicated_get();
      if (indicated !== null) panel.rowReadout_show(indicated, reason.toUpperCase().slice(0, 80));
    };
    if (kind === 'pipeline' && binding.node === null) {
      refuse(`${executable}: a pipeline runs on a node — PROCESS a node of a feed`);
      return;
    }
    let line: string = catalogueInitialLine_resolve(panel, binding, executable);
    if (binding.feed === null && !runLine_hasTitle(line)) {
      const titled: string | null = await catalogueTitleLine_ask(s, id, binding, line);
      if (titled === null) return;
      line = titled;
    }
    panel.commandLine_set(line);
    s.terminal.line_echo(line);
    let outcome: ExecuteOutcome;
    try {
      outcome = await s.client.line_execute(line, { silent: true });
    } catch (error: unknown) {
      refuse(error instanceof Error ? error.message : String(error));
      return;
    }
    catalogueOutcome_apply(s, panel, outcome);
  };
}

/**
 * A folder opened in a browser, the cohort and its GATHER panes, and a slaved viewer's pane.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceCohort_wire(surface);
 * ```
 */
export function surfaceCohort_wire(s: Pick<SurfaceState, 'askOnPane_await' | 'birth_record' | 'cohortModule' | 'cohort_gather' | 'context' | 'desktop' | 'dir_open' | 'errandHost_find' | 'feed_open' | 'fileText_fetch' | 'gatherInstance_build' | 'gather_open' | 'home_apply' | 'image_open' | 'instance_spawn' | 'launcher_yield' | 'layout' | 'orphans_dispose' | 'pacsStage_relight' | 'panels' | 'process_open' | 'rootedListing_show' | 'subjects' | 'vfsUrl_build' | 'viewInstance_build'>): void {

  s.dir_open = (folderPath: string): void => {
    s.launcher_yield();
    const shown: Set<string> = new Set(s.layout.panes_shown());
    for (const [id] of s.panels.entries('files')) {
      if (shown.has(id) && s.subjects.regard_get(id)?.address === folderPath) { s.layout.focus_set(id); return; }
    }
    const inheritFrom: string | undefined = s.panels.entries('image').find(
      ([id, panel]): boolean => shown.has(id) && (s.subjects.regard_get(id)?.address === folderPath || panel.state_get()?.path === folderPath),
    )?.[0];
    const host: string | null = s.errandHost_find();
    if (host === null) return;
    const spawnedId: string | null = splitPane_spawn(s, 'files', host, inheritFrom);
    if (spawnedId === null) return;
    if (inheritFrom === undefined) s.subjects.regard_write(spawnedId, { address: folderPath, modelKind: 'dicom.series' });
    const panel: FilesPanel | undefined = s.panels.get('files', spawnedId);
    if (panel !== undefined) s.rootedListing_show(spawnedId, panel, folderPath);
  };

  /**
   * The GATHER pane: a cohort as a listing, born beside the PACS workspace
   * and joined to its group. Its rows' IMAGE and PROCESS open into that
   * group; DISMISS closes the pane (the cohort is forgotten on the surface
   * only — a saved manifest is a file in ~/gather).
   *
   * @param id - The pane id.
   * @returns The instance.
   */
  /**
   * The session's cohort (app/cohort.ts): one per session, the band's and
   * the GATHER pane's alike. The host's open verbs, asks and stage are its
   * hooks; the ones declared further down are read when called.
   */
  s.cohortModule = cohort_wire(s.context, {
    image_open: (fromId: string, path: string): Promise<string> => s.image_open(fromId, path),
    process_open: (fromId: string, binding: CatalogueBinding): void => s.process_open(fromId, binding),
    feed_open: (fromId: string, feedId: number): void => s.feed_open(fromId, feedId),
    askOnPane_await: (id: string, request: PaneAskRequest): Promise<string | null> => s.askOnPane_await(id, request),
    errandHost_find: (): string | null => s.errandHost_find(),
    instance_spawn: (kind: PaneKind, inheritFrom?: string): PaneInstance => s.instance_spawn(kind, inheritFrom),
    birth_record: (childId: string, parent: string, dir: 'row' | 'col', before: boolean): void => s.birth_record(childId, parent, dir, before),
    replayPlace_get: (): ReplayPlace | null => s.desktop.replayPlace_get(),
    stage_relight: (): void => s.pacsStage_relight(),
    home_apply: (): void => s.home_apply(),
    orphans_dispose: (): void => s.orphans_dispose(),
    template_stamp,
    pane_find,
    element_require,
  });
  s.gatherInstance_build = s.cohortModule.instance_build;
  s.cohort_gather = s.cohortModule.gather;
  s.gather_open = s.cohortModule.open;

  s.viewInstance_build = (id: string): PaneInstance => {
    const mount: HTMLElement = template_stamp('tpl-pane-view');
    // The viewer's body scrolls a long text or a tall picture, and says so.
    more_wire(pane_find(mount, '.view-body'));
    const panel: ViewerPanel = new ViewerPanel(
      pane_find(mount, '.view-body'),
      pane_find(mount, '.view-title'),
      {
        content_fetch: async (path: string): Promise<string> => (await s.fileText_fetch(path)).text,
        imageUrl_build: s.vfsUrl_build,
        path_isImage: extension_isImage,
      },
    );
    s.panels.set('view', id, panel);
    return {
      id,
      kind: 'view',
      mount,
      dispose: (): void => {
        s.panels.delete(id);
        s.subjects.pane_leave(id);
      },
    };
  };
}
