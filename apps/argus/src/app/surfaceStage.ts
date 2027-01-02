/**
 * @file The surface's stage, wired in the order it always has been: the panes, the mounts, the PACS pane, the layout, the desktop, the dashboard, the spawn and every primary's chrome.
 *
 * Key components:
 * - `surfacePanes_wire`, `surfaceMounts_wire`, `surfacePacs_wire`, `surfaceLayout_wire`, `surfaceDesktop_wire`, `surfaceLanding_wire`, `surfaceLauncher_wire`, `surfaceSpawn_wire`: the parts, in their order.
 *
 * Typical usage:
 * ```ts
 * surfacePanes_wire(surface);
 * ```
 *
 * Dependencies: the surface's record (`surfaceState.ts`); called by `surface_wire` (`main.ts`).
 *
 * @module
 */
import { type SessionNotes, type WireEnvelope, path_quote, path_write } from '@fnndsc/menu';

import { asks_wire } from './asks.js';
import { imagery_is, TABLE_FILE_PATTERN } from './browser.js';
import { seriesCohort_make } from './cohort.js';
import { consoleZoom_set } from './consoleDrawer.js';
import { PipelineCycler } from './cycler.js';
import { dashboardTiles_build } from './dashboardTiles.js';
import { desktop_wire, type CatalogueBinding, type ReplayPlace } from './desktop.js';
import { DormantRegistry, DORMANT_CAP, localKeyStore, type GroupSnapshot } from './dormant.js';
import { feedVerbs_wire, type FeedVerbs } from './feedRows.js';
import { gutterSeats_mark } from './gutterSeat.js';
import { headerHeight_track } from './headerChrome.js';
import type { HostContext } from './hostContext.js';
import { DASHBOARD_TICK_MS, landing_isLauncher, landing_set } from './landingStore.js';
import { LayoutManager, type LayoutNode } from './layout.js';
import { nodeOverlay_wire, type NodeOverlay } from './nodeOverlay.js';
import { paneChrome_wire } from './paneChrome.js';
import { paneInstance_adopt, paneInstance_create, paneInstance_dispose, PanelRoster, paneInstances_list, type PaneInstance, primary_register, type PaneKind } from './panes.js';
import { paneVerbs_wire } from './paneVerbs.js';
import { SubjectBus, type RegardValue } from './subjects.js';
import type { SurfaceState } from './surfaceState.js';
import { CONTROLLER_MIN_WIDTH } from './tdController.js';
import { ArgusClient, type ExecuteOutcome } from '../calypso/client.js';
import { door_isPresent } from '../calypso/routes.js';
import { chrisPanes_make } from '../compositions/chris/panes.js';
import { chrisStage_make } from '../compositions/chris/stage.js';
import { chrisTiles_make } from '../compositions/chris/tiles.js';
import { stratusTiles_make } from '../compositions/stratus/tiles.js';
import { ArgusTerminal } from '../console/terminal.js';
import type { PaneAskRequest } from '../features/ask/paneAsk.js';
import { DagPanel } from '../features/dag/panel.js';
import { FilesPanel } from '../features/files/panel.js';
import type { GatherSeries } from '../features/gather/panel.js';
import { LauncherPanel } from '../features/launcher/panel.js';
import { PacsPanel } from '../features/pacs/panel.js';
import { PanesPanel } from '../features/panes/panel.js';
import { more_wire } from '../features/roster/more.js';
import { element_require, template_stamp, pane_find } from '../frame/dom.js';

/**
 * The node overlay, the feed verbs, the composition's panes, the primaries and the staged domains.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfacePanes_wire(surface);
 * ```
 */
export function surfacePanes_wire(s: Pick<SurfaceState, 'askOnPane_await' | 'binEntry_show' | 'chris' | 'chrisPanes' | 'client' | 'cohortModule' | 'context' | 'dagPanel' | 'dag_summon' | 'dir_open' | 'feedVerbs' | 'fileText_fetch' | 'filesBody_stamp' | 'filesInstance_build' | 'filesPrimary' | 'gatherInstance_build' | 'imageInstance_build' | 'image_open' | 'layout' | 'nodeOverlay' | 'nodeOverlay_close' | 'nodeOverlay_open' | 'panels' | 'previewProvider' | 'process_open' | 'promptUser' | 'reading' | 'rootedListing_show' | 'rowVerbs_build' | 'runs_show' | 'stage' | 'staged' | 'subjects' | 'tagsInstance_build' | 'terminal' | 'vfsUrl_build'>): void {

  /**
   * Inside a node: the rooted browser over the canvas once the camera has
   * flown into a sphere (app/nodeOverlay.ts). The host's files body, rooted
   * listing, row verbs and file readers are its hooks.
   */
  s.nodeOverlay = nodeOverlay_wire(s.context, {
    filesBody_stamp: s.filesBody_stamp,
    rootedListing_show: s.rootedListing_show,
    rowVerbs_build: s.rowVerbs_build,
    image_open: (fromId: string, path: string): Promise<string> => s.image_open(fromId, path),
    imagery_is,
    tableFile_is: (path: string): boolean => TABLE_FILE_PATTERN.test(path),
    vfsUrl_build: s.vfsUrl_build,
    fileText_fetch: s.fileText_fetch,
    previewProvider: s.previewProvider,
  });
  s.nodeOverlay_open = s.nodeOverlay.open;
  s.nodeOverlay_close = s.nodeOverlay.close;


  // A feed's tags, name and access: TAG, RENAME, SHARE and the marks' ×, each a visible line (app/tags.ts, app/access.ts).
  s.feedVerbs = feedVerbs_wire(s.context, { askOnPane_await: (paneId, request) => s.askOnPane_await(paneId, request), changed: (): void => { for (const dag of s.panels.values('dag')) { dag.roster_ask(); dag.marks_refresh(); dag.indicated_refresh(); } } });
  // The ChRIS composition's own panes: RUNS and the UNIVERSE (compositions/chris/panes.ts).
  s.chrisPanes = chrisPanes_make({
    client: (): ArgusClient => s.client,
    terminal: (): ArgusTerminal => s.terminal,
    panels: (): PanelRoster => s.panels,
    subjects: (): SubjectBus => s.subjects,
    context: (): HostContext => s.context,
    feedVerbs: (): FeedVerbs => s.feedVerbs,
    nodeOverlay: (): NodeOverlay => s.nodeOverlay,
    nodeOverlay_open: (paneId: string, root: string): void => s.nodeOverlay_open(paneId, root),
    process_open: (fromId: string, binding: CatalogueBinding): void => s.process_open(fromId, binding),
    promptUser: (): string | null => s.promptUser,
    runs_show: (): void => s.runs_show(),
    dag_primary: (): DagPanel => s.dagPanel,
    study_open: (folderPath: string): void => { s.reading.study_open(folderPath); },
    dir_open: (folderPath: string): void => { s.dir_open(folderPath); },
    pane_isShown: (id: string): boolean => s.layout.panes_shown().includes(id),
    seriesCohort_get: () => seriesCohort_make(s.cohortModule),
    binEntry_show: (paneId: string, panel: FilesPanel, path: string, kind: 'plugin' | 'pipeline'): void => s.binEntry_show(paneId, panel, path, kind),
    dag_summon: (): void => s.dag_summon(),
  });
  // The primary instances carry the preset ids the gutter's trees name.
  s.filesPrimary = s.filesInstance_build('files', true);
  paneInstance_adopt(s.filesPrimary);
  // The composition's stage: RUNS, the UNIVERSE and PACS raised whole, their
  // presets, and the panes it splits in (compositions/chris/stage.ts).
  s.stage = chrisStage_make({
    panes: s.chrisPanes,
    dicom: { imageInstance_build: s.imageInstance_build, tagsInstance_build: s.tagsInstance_build },
    gather_build: s.gatherInstance_build,
    pacsMount: element_require('pacs-workspace'),
  });
  // Built either way (the frame's closures reach RUNS and PACS), put on the
  // stage only under the ChRIS composition: the frame alone has none of them.
  s.staged = s.chris ? s.stage : { primaries: [], domains: [], presets: [], factories: [] };
  for (const primary of s.staged.primaries) paneInstance_adopt(primary);
  for (const domain of s.staged.domains) primary_register(domain);
}

/**
 * The dashboard and PANES mounts, the pipeline cycler, the console's lid, and the asks.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceMounts_wire(surface);
 * ```
 */
export function surfaceMounts_wire(s: Pick<SurfaceState, 'askOnPane_await' | 'asks' | 'birth_record' | 'client' | 'consoleClosedSet' | 'consoleMode' | 'context' | 'cycler' | 'dagPanel' | 'desktop' | 'errandHost_find' | 'errand_open' | 'filesPanel' | 'instance_spawn' | 'launcherMount' | 'panels' | 'panesMount' | 'rootedListing_show' | 'verbLine_run'>): void {
  // PANES is a gutter domain like FILES/RUNS/PACS: its mount is a primary the
  // layout can raise, its card grid wired once the dormant set and restore
  // exist below.
  s.launcherMount = template_stamp('tpl-pane-launcher');
  paneInstance_adopt({ id: 'launcher', kind: 'launcher', mount: s.launcherMount });
  s.panesMount = template_stamp('tpl-pane-panes');
  paneInstance_adopt({ id: 'panes', kind: 'panes', mount: s.panesMount });
  s.filesPanel = s.panels.get('files', 'files') as FilesPanel;
  s.dagPanel = s.panels.get('dag', 'dag') as DagPanel;

  s.cycler = new PipelineCycler(
    element_require('pipeline-cycler'),
    element_require('pipeline-cycler-name'),
    (line: string): void => {
      void s.client.line_execute(line, { silent: true });
    },
  );


  /**
   * A pane on stage to open an errand beside.
   *
   * The focused pane when it is in the current tree, otherwise the tree's
   * first leaf: an errand has to land somewhere the operator can see, and
   * the alternative is a question asked of nobody.
   *
   * @returns A pane id in the current tree, or null when there is no tree.
   */
  /** Opens or retracts the console drawer; set once the drawer is wired. */
  s.consoleClosedSet = null;

  /**
   * Where a question stands (app/asks.ts): on the pane that provoked it,
   * as an errand beside it, or on the console when no pane can carry it.
   */
  s.asks = asks_wire(s.context, {
    instance_spawn: (kind: PaneKind, inheritFrom?: string): PaneInstance => s.instance_spawn(kind, inheritFrom),
    birth_record: (childId: string, parent: string, dir: 'row' | 'col', before: boolean): void => s.birth_record(childId, parent, dir, before),
    replayPlace_get: (): ReplayPlace | null => s.desktop.replayPlace_get(),
    rootedListing_show: s.rootedListing_show,
    console_expose: (): void => s.consoleClosedSet?.(false),
    questionSheet_ask: (request: PaneAskRequest): Promise<string | null> | null =>
      s.consoleMode !== null && s.consoleMode.terminal_is() ? s.consoleMode.question_sheet(request) : null,
  });
  ({ errandHost_find: s.errandHost_find, errand_open: s.errand_open, verbLine_run: s.verbLine_run, askOnPane_await: s.askOnPane_await } = s.asks);

  // The PACS workspace scrolls whole when its levels outgrow a short leaf,
  // and says what it holds in rows (#pacs-workspace).
  more_wire(element_require('pacs-workspace'), { rows: '.listing-row' });
}

/**
 * The PACS pane and what it asks of the host.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfacePacs_wire(surface);
 * ```
 */
export function surfacePacs_wire(s: Pick<SurfaceState, 'client' | 'cohortModule' | 'cohort_gather' | 'dir_open' | 'home_apply' | 'image_open' | 'pacsPanel' | 'process_open' | 'terminal'>): void {
  s.pacsPanel = new PacsPanel(element_require('pacs-workspace'), {
    command_run: (line: string): void => {
      // The claim rule: a pane's own request resolves to it alone. The
      // DAG pane's own commands already come back this way, and the PACS
      // pane needs the same — asking the session for the registered
      // servers is worth nothing if the answer goes nowhere.
      // A query or a retrieve is a big, auditable action the operator took
      // through a button, so it is echoed into the console — the transcript
      // is the whole story of the session, not only of what was typed —
      // then run silently so a long retrieve never locks the prompt. The
      // incidental probes (`pacs list`, `mkdir -p ~/gather`) are not echoed.
      // The operator's own acts run as theirs, not as instrument traffic: a
      // pull may need to ask (keep waiting on a silent PACS?).
      // A retrieve comes as a joblet (`pull … &`): the answer is its start
      // notice, and its badges follow its progress on the bus (#1273).
      const operatorAct: boolean = /^(pacs query|pull )/.test(line);
      if (operatorAct) s.terminal.line_echo(line);
      void s.client.line_execute(line, { silent: true, operator: operatorAct }).then((outcome: ExecuteOutcome): void => {
        for (const envelope of outcome.envelopes) s.pacsPanel.envelope_observe(envelope);
      });
    },
    command_show: (line: string): void => {
      s.terminal.line_run(line);
    },
    // A query or an export the pane asks for itself: echoed as the pane says
    // (the fixed line while ANON is on), run as the operator's act, and
    // answered to the pane, which owns the answer by its submission.
    query_submit: async (line: string, shown: string): Promise<ReadonlyArray<WireEnvelope>> => {
      s.terminal.line_echo(shown);
      // Claimed by the pane alone: the shared observers never see it, so its
      // answer is drawn only where it was asked for.
      const outcome: ExecuteOutcome = await s.client.line_execute(line, { silent: true, operator: true, observe: false });
      return outcome.envelopes;
    },
    // A pull pressed for is the operator's act, echoed into the transcript
    // and the console's history (the up arrow brings it back, as it did when
    // PULL N ran through the console), then run silently as a joblet; its
    // start notice (`[1] pull … &`) or its refusal is said in the console as
    // a shell says it, and handed back to the pane, which holds the press
    // until the joblet's end.
    pull_run: async (line: string, shown: string): Promise<ReadonlyArray<WireEnvelope>> => {
      // Under ANON the pane hands a fixed line: echoed as that, kept out of
      // the history, and the start notice (which names the path) not said.
      const screened: boolean = shown !== line;
      s.terminal.line_echo(shown, !screened);
      const outcome: ExecuteOutcome = await s.client.line_execute(line, { silent: true, operator: true });
      for (const envelope of outcome.envelopes) {
        const said: string = `${envelope.rendered}${envelope.renderedErr ?? ''}`.trim();
        if (said !== '' && !screened) s.terminal.line_note(said);
        s.pacsPanel.envelope_observe(envelope);
      }
      return outcome.envelopes;
    },
    note: (text: string): void => s.terminal.line_note(text),
    image_open: (folderPath: string): void => {
      void s.image_open(null, folderPath).then((line: string): void => s.terminal.line_note(line));
    },
    dir_open: (folderPath: string): void => s.dir_open(folderPath),
    // PROCESS on a series or a study: a catalogue bound to its folder,
    // beside the PACS workspace. A PACS folder is outside any feed.
    process_open: (folderPath: string): void => s.process_open('pacs', { input: folderPath, feed: null, node: null }),
    // GATHER: the cohort is a pane beside the workspace, not a tray under it.
    // The cohort is the session's, in the band: gathering takes a series
    // wherever the operator is standing, and never moves the workspace.
    gather_add: (entry: GatherSeries): void => s.cohort_gather([entry]),
    gathered_is: (seriesUID: string): boolean => s.cohortModule.has(seriesUID),
    workspace_close: (): void => s.home_apply(),
  });
}

/**
 * The PACS rows relit with the stage, the layout and its presets, and what each render redraws.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceLayout_wire(surface);
 * ```
 */
export function surfaceLayout_wire(s: Pick<SurfaceState, 'dagShown' | 'filesPrimary' | 'homeTree' | 'launcherMount' | 'layout' | 'pacsPanel' | 'pacsStage_relight' | 'paneKind_get' | 'panels' | 'panesMount' | 'staged' | 'subjects'>): void {

  /**
   * Lights the PACS rows' verbs from the live stage: a folder gets a viewer
   * bit when a shown image pane regards it, a browser bit when a shown files
   * pane regards it. Called on every stage change, so a series' IMAGE and DIR
   * light when their panes open and go dark when they leave — a restore lights
   * them for free as the panes come back.
   */
  s.pacsStage_relight = (): void => {
    const shown: Set<string> = new Set(s.layout.panes_shown());
    const lit: Map<string, { viewer: boolean; browser: boolean }> = new Map();
    for (const instance of paneInstances_list()) {
      if (!shown.has(instance.id)) continue;
      const raw: string | undefined = s.subjects.regard_get(instance.id)?.address;
      if (raw === undefined) continue;
      const kind: string | null = s.paneKind_get(instance.id);
      if (kind !== 'image' && kind !== 'files') continue;
      // A viewer anchors on the folder with its trailing slash stripped; a
      // browser keeps it — normalise so both light the same series row.
      const address: string = raw.replace(/\/$/, '');
      const entry = lit.get(address) ?? { viewer: false, browser: false };
      if (kind === 'image') entry.viewer = true;
      else entry.browser = true;
      lit.set(address, entry);
    }
    s.pacsPanel.stage_lit(lit);
  };

  // The tiling tree: presets are the gutter's trees; a feed in view varies
  // home by materializing the DAG pane (files left, DAG right); splits
  // carve the current tree until the next preset resets to givens.
  s.layout = new LayoutManager(
    element_require('layout-root'),
    new Map([
      ...s.staged.primaries.map((primary: PaneInstance): [string, HTMLElement] => [primary.id, primary.mount]),
      ['files', s.filesPrimary.mount],
      ['launcher', s.launcherMount],
      ['panes', s.panesMount],
    ]),
  );
  s.dagShown = false;
  s.homeTree = (): LayoutNode =>
    s.dagShown
      ? {
          dir: 'col',
          ratio: 0.45,
          first: { pane: 'files' },
          second: { pane: 'dag' },
        }
      : { pane: 'files' };
  s.layout.preset_register('files', s.homeTree);
  for (const [name, tree] of s.staged.presets) s.layout.preset_register(name, tree);
  // PANES-06 is a full-workspace preset too: the grid of dormant groups.
  s.layout.preset_register('panes', (): LayoutNode => ({ pane: 'panes' }));
  // The launcher owns the stage as well: it is where a session begins, and
  // what it says is the whole of what is on screen.
  s.layout.preset_register('launcher', (): LayoutNode => ({ pane: 'launcher' }));
  // Any geometry change (split, close, claim, preset, a settled divider
  // drag) refits the measured canvases once the DOM has settled; a
  // reparented WebGL canvas otherwise keeps its old pixel size.
  s.layout.renderObserver_set((): void => {
    // A pane alone on the screen lasts only while it holds the stage:
    // closed, or displaced by a gutter, a numeral or a typed verb, it gives
    // the full surface back. The console is no pane of the tree.
    const zoomed: string | undefined = document.body.dataset['zoom'];
    if (zoomed !== undefined && zoomed !== 'console' && !s.layout.panes_shown().includes(zoomed)) consoleZoom_set(null);
    // The seat you are on is read from the stage after every change to it, never set by the press that asked.
    gutterSeats_mark(s.layout, document);
    window.requestAnimationFrame((): void => {
      for (const panel of s.panels.values('dag')) {
        panel.size_fit();
      }
    });
  });
}

/**
 * A drawer-born pane, the dormant set, the desktop and home.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceDesktop_wire(surface);
 * ```
 */
export function surfaceDesktop_wire(s: Pick<SurfaceState, 'birth_record' | 'catalogueBindings' | 'context' | 'dagPanel' | 'desktop' | 'dir_open' | 'domain_enter' | 'dormant' | 'editorModule' | 'feed_open' | 'gather_open' | 'group_restore' | 'home_apply' | 'image_open' | 'instance_spawn' | 'layout' | 'orphans_dispose' | 'pacsPanel' | 'pacsStage_relight' | 'panels' | 'pillPane_spawn' | 'process_open' | 'rootedListing_show' | 'stageDesktop_capture' | 'subjects'>): void {

  // Disposes split-born instances the current tree no longer holds; the
  // primaries (the presets' panes) always survive offstage.
  // Groups that have left the stage are not gone: a snapshot of each is kept
  // dormant so the PANES view can bring it back. Rehydrated from the surface's
  // own storage on load — dormant, never onto the stage.
  /**
   * Re-runs the drawer SPLIT pill's spawn: a pane of `binding` split from
   * `parentId` at `dir`/`before`, an `fs` binding wired to follow the parent's
   * regard at the directory level. The one code path the pill and a desktop
   * replay share, so a pill-born pane returns exactly as it was made.
   *
   * @returns The new pane's id, or null when the split failed.
   */
  s.pillPane_spawn = (parentId: string, binding: 'view' | 'fs' | 'empty', dir: 'row' | 'col', before: boolean): string | null => {
    const spawned: PaneInstance = binding === 'view' ? s.instance_spawn('view', parentId)
      : binding === 'fs' ? s.instance_spawn('files', parentId)
      : s.instance_spawn('empty');
    if (!s.layout.leaf_split(parentId, dir, spawned.id, before)) {
      paneInstance_dispose(spawned.id);
      s.layout.mount_remove(spawned.id);
      return null;
    }
    s.birth_record(spawned.id, parentId, dir, before, binding);
    if (binding === 'fs') {
      const browser_show = (value: RegardValue): void => {
        const panel: FilesPanel | undefined = s.panels.get('files', spawned.id);
        if (panel === undefined) return;
        const dirPath: string = value.modelKind === 'fs.file' ? (value.address.replace(/\/[^/]*$/, '') || '/') : value.address;
        s.rootedListing_show(spawned.id, panel, dirPath);
      };
      s.subjects.regard_subscribe(spawned.id, browser_show);
      const current: RegardValue | null = s.subjects.regard_get(parentId);
      if (current !== null) browser_show(current);
    }
    return spawned.id;
  };
  s.dormant = new DormantRegistry(DORMANT_CAP, localKeyStore());
  // The dormant set is read (and, at slice 3, restored) by the PANES view.
  // Exposed for verification until that view exists.
  Object.assign(globalThis as Record<string, unknown>, {
    __argusDormant: {
      list: (): GroupSnapshot[] => s.dormant.list(),
      get: (id: string): GroupSnapshot | undefined => s.dormant.get(id),
      dismiss: (id: string): boolean => s.dormant.dismiss(id),
    },
  });

  /**
   * The desktop: the stage captured as a script of console lines, and
   * replayed (app/desktop.ts). The host's open verbs are its hooks.
   */
  s.desktop = desktop_wire(s.context, {
    image_open: s.image_open,
    dir_open: s.dir_open,
    process_open: s.process_open,
    gather_open: s.gather_open,
    feed_open: s.feed_open,
    edit_open: (path: string): string | null => s.editorModule.edit_open(path),
    pillPane_spawn: s.pillPane_spawn,
    pacsQuery_get: (): string | null => s.pacsPanel.query_get(),
    pacsQuery_replay: (line: string): void => { s.pacsPanel.query_replay(line); },
    catalogue_find: (paneId: string): CatalogueBinding | undefined => s.catalogueBindings.get(paneId),
    catalogueIds: (): string[] => [...s.catalogueBindings.keys()],
    stage_relight: (): void => s.pacsStage_relight(),
  });
  ({ birth_record: s.birth_record, domain_enter: s.domain_enter, orphans_dispose: s.orphans_dispose } = s.desktop);
  s.stageDesktop_capture = s.desktop.capture;
  s.group_restore = s.desktop.restore;

  s.home_apply = (): void => {
    s.domain_enter('files');
    s.dagPanel.size_fit();
  };
}

/**
 * The dashboard entered, left and yielded, and whether the daemon is stale.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceLanding_wire(surface);
 * ```
 */
export function surfaceLanding_wire(s: Pick<SurfaceState, 'consoleClosedSet' | 'daemonStale' | 'dagShown' | 'domain_enter' | 'home_apply' | 'landing_leave' | 'launcherPanel' | 'launcher_enter' | 'launcher_yield' | 'layout'>): void {

  /**
   * The launcher is the EMPTY state, so the moment anything opens it is no
   * longer the truth: content arriving (a viewer, a browser, a catalogue)
   * takes the stage back to home, where a pane has somewhere to live. A
   * pane spawned against a stage that holds only the launcher has no host
   * and lands nowhere, which reads as a press that did nothing.
   */
  /** Opens the launcher: the domain a session begins in, and returns to. */
  s.launcher_enter = (): void => {
    s.domain_enter('launcher');
    s.launcherPanel.render();
    s.layout.focus_set('launcher');
    // The dashboard stands alone on the screen: no header, no gutter, no
    // console, until a press opens something to frame.
    consoleZoom_set('launcher');
  };

  /** The dashboard alone on the screen steps aside for the full surface. */
  /**
   * The dashboard alone on the screen steps aside. A press on a block opens
   * only what it names: the gutter comes back, the header stays folded away
   * and the console closed — most people never need either, and the strip
   * and CONSOLE-05 are there for those who do (the CONSOLE block opens it).
   * Esc, the operator's own way out, gives the whole surface back.
   *
   * @param quiet - True for a block's press: header away, console closed.
   */
  s.landing_leave = (quiet: boolean = false): void => {
    if (document.body.dataset['zoom'] !== 'launcher') return;
    consoleZoom_set(null);
    if (!quiet) return;
    const header: HTMLElement | null = document.querySelector<HTMLElement>('.wrap:not(#gap)');
    if (header !== null) headerHeight_track(header, document.body);
    document.body.dataset['header'] = 'away';
    s.consoleClosedSet?.(true);
  };

  s.launcher_yield = (): void => {
    s.landing_leave();
    if (s.layout.activePreset_get() !== 'launcher') return;
    s.dagShown = false;
    s.home_apply();
  };

  /**
   * What the launcher's blocks say, asked of the kernel at paint time.
   *
   * Cache-resident reads only: the roster the RUNS pane already keeps, a
   * listing of home, and the dormant set the surface holds itself. A first
   * screen that costs a visit to CUBE is a first screen that opens slowly.
   *
   * @returns The blocks, the one with most to say first.
   */
  // Whether the daemon's own code on disk has moved since it started (the
  // attach ack says, and the push after): the dashboard's WHAT'S NEW block
  // then reads AFTER RESTART, since the notes it shows are the running daemon's.
  s.daemonStale = false;
}

/**
 * The dashboard's tiles and panel, its clock, and the PANES panel.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceLauncher_wire(surface);
 * ```
 */
export function surfaceLauncher_wire(s: Pick<SurfaceState, 'backend' | 'capacityPane' | 'chris' | 'client' | 'clusterNames_seen' | 'daemonStale' | 'dagShown' | 'domain_enter' | 'dormant' | 'group_restore' | 'help_open' | 'home_apply' | 'image_open' | 'landing_leave' | 'launcherMount' | 'launcherPanel' | 'launcherTiles_build' | 'layout' | 'notesPane' | 'pacsPanel' | 'panels' | 'panesMount' | 'panesPanel' | 'reading' | 'runs_show' | 'scriptScreen' | 'studies_show' | 'tdController' | 'terminal' | 'universe_show' | 'vmController' | 'vmNames_seen'>): void {
  // A window too narrow for the screen: the line that reads the same thing runs in the console, which answers in text.
  const takeover_open = (line: string, open: () => Promise<string>): void => {
    if (window.innerWidth >= CONTROLLER_MIN_WIDTH) { void open(); return; }
    element_require('gutter-console').click();
    s.terminal.line_run(line);
  };
  s.launcherTiles_build = dashboardTiles_build({
    line_ask: (line: string): Promise<ExecuteOutcome> => s.client.line_execute(line, { silent: true, observe: false }),
    home_open: (): void => { s.dagShown = false; s.home_apply(); s.layout.focus_set('files'); },
    home_cd: (path: string): void => { s.dagShown = false; s.home_apply(); s.terminal.line_run(`cd ${path_quote(path)}`); },
    desktops: (): GroupSnapshot[] => s.dormant.list(),
    desktop_restore: (id: string): void => { void s.group_restore(id); },
    panes_open: (): void => { s.domain_enter('panes'); s.panesPanel.render(); s.layout.focus_set('panes'); },
    keys_open: (): void => { s.help_open(); },
    notes_open: (): void => { s.notesPane.open(); },
    notes_latest: (): Promise<SessionNotes | null> => s.notesPane.latest(),
    daemon_stale: (): boolean => s.daemonStale,
    console_open: (): void => element_require('gutter-console').click(),
    // ANALYSES, PACS and the UNIVERSE: the composition's tiles (compositions/chris/tiles.ts).
    ...(!s.chris ? {} : { contribution: chrisTiles_make({
      line_ask: (line: string): Promise<ExecuteOutcome> => s.client.line_execute(line, { silent: true, observe: false }),
      universe_show: (): void => s.universe_show(),
      studies_show: (): void => { s.studies_show(); },
      study_open: (folderPath: string): void => { s.studies_show(); s.reading.study_open(folderPath); },
      tiles_repaint: (): void => { s.launcherPanel.render(); },
      runs_show: (filter?: string): void => s.runs_show(filter),
      feed_enter: (feedId: number): void => { s.runs_show(); s.panels.get('dag', 'dag')?.feed_enter(feedId); },
      line_offer: (line: string): void => s.terminal.line_offer(line),
      pacs_query: (): string => s.pacsPanel.queryShown_get() ?? '',
      pacs_open: (): void => { s.domain_enter('pacs'); s.layout.focus_set('pacs'); },
      // CLOUD runs the console's own line, so the door asks the same question pressed or typed.
      cloud_enter: door_isPresent(window.location.search) ? (): void => { element_require('gutter-console').click(); s.terminal.line_run('stratus oci'); } : null,
    }) }),
    // TRUSTED DOMAINS and SCRIPTS before FILES, CAPACITY after: the stratus composition's tiles (compositions/stratus/tiles.ts).
    ...(s.backend !== 'stratus' ? {} : { contribution: stratusTiles_make({
      line_ask: (line: string): Promise<ExecuteOutcome> => s.client.line_execute(line, { silent: true, observe: false }),
      cluster_open: (name: string): void => { void s.tdController.open(name); },
      script_open: (path: string): void => { takeover_open(path === '' ? 'scripts' : `play ${path_write(path)} --status`, (): Promise<string> => s.scriptScreen.open(path)); },
      vm_open: (name: string): void => { takeover_open(name === '' ? 'vm' : `vm ${path_write(name)}`, (): Promise<string> => s.vmController.open(name)); },
      home_open: (): void => { s.dagShown = false; s.home_apply(); s.layout.focus_set('files'); },
      line_run: (line: string): void => { element_require('gutter-console').click(); s.terminal.line_run(line); },
      capacity_open: (family: string): void => { s.capacityPane.open(family); },
      names_seen: (names: string[]): void => s.clusterNames_seen(names),
      vmNames_seen: (names: string[]): void => s.vmNames_seen(names),
      repaint: (): void => s.launcherPanel.render(),
    }) }),
  });

  s.launcherPanel = new LauncherPanel(s.launcherMount, {
    tiles: s.launcherTiles_build,
    leave: (): void => s.landing_leave(true),
    startHere_get: landing_isLauncher,
    startHere_set: landing_set,
  });
  // A dashboard read once is a dashboard that lies by the time it is read.
  // It re-asks on its own beat while it is the thing on screen, and asks
  // nothing at all when it is not — the roster's own rule, and the defect
  // the roster was carrying this morning.
  setInterval((): void => {
    if (s.layout.activePreset_get() !== 'launcher') return;
    if (!s.launcherMount.isConnected || document.visibilityState !== 'visible') return;
    s.launcherPanel.render();
  }, DASHBOARD_TICK_MS);

  // The desktop cards scroll without a scrollbar and say what they hold.
  more_wire(pane_find(s.panesMount, '.panes-body'), { rows: '.panes-card', measures: true });
  s.panesPanel = new PanesPanel(s.panesMount, {
    list: (): GroupSnapshot[] => s.dormant.list(),
    restore: (id: string): void => { void s.group_restore(id); },
    dismiss: (id: string): void => { s.dormant.dismiss(id); },
  });
}

/**
 * The RUNS pane summoned, a pane spawned, the pane verbs, and every primary's chrome.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceSpawn_wire(surface);
 * ```
 */
export function surfaceSpawn_wire(s: Pick<SurfaceState, 'browser' | 'chordKeys_format' | 'context' | 'dagShown' | 'dag_summon' | 'filesPrimary' | 'home_apply' | 'instance_spawn' | 'launcherMount' | 'layout' | 'nodeOverlay' | 'orphans_dispose' | 'paneBar_note' | 'pane_chrome_wire' | 'pane_flip' | 'pane_move' | 'pane_resize' | 'panels' | 'panesMount' | 'pillPane_spawn' | 'process_open' | 'staged' | 'subjects' | 'tagsPane_follow'>): void {
  s.dag_summon = (): void => {
    const preset: string = s.layout.activePreset_get();
    // A preset that owns the whole workspace is the operator's own choice,
    // and the launcher owns it as PACS and RUNS do: a feed coming into view
    // must not paint a graph over the screen they are reading.
    if (preset === 'pacs' || preset === 'dag' || preset === 'studies' || preset === 'launcher') {
      // A full-workspace preset is the operator's choice; the summon only
      // notes that home should include the DAG when they return to it.
      s.dagShown = true;
      return;
    }
    if (s.dagShown && preset === 'files') return;
    s.dagShown = true;
    s.home_apply();
  };

  // Creates a fresh pane instance, registered and chromed for the tree. A
  // pane spawned from another's drawer inherits the parent's link group —
  // the semantic tracing; otherwise it starts a group of its own. A viewer
  // marks itself and subscribes here, after joining, so the retained cell
  // replays immediately.
  s.instance_spawn = (kind: PaneKind, inheritFrom?: string): PaneInstance => {
    const instance: PaneInstance = paneInstance_create(kind);
    s.subjects.pane_join(
      instance.id,
      inheritFrom !== undefined ? s.subjects.group_resolve(inheritFrom) : instance.id,
    );
    if (kind === 'tags') {
      s.subjects.regard_subscribe(instance.id, (value: RegardValue): void => {
        if (value.modelKind === 'dicom.instance') s.tagsPane_follow(instance.id, value.address);
      });
    }
    if (kind === 'view') {
      s.subjects.viewer_mark(instance.id);
      s.subjects.regard_subscribe(instance.id, (value: RegardValue): void => {
        // A DICOM instance is the tags pane's regard; a text viewer would
        // only cat its bytes.
        if (value.modelKind === 'dicom.instance') return;
        s.panels.get('view', instance.id)?.regard_show(value);
      });
    }
    s.layout.mount_register(instance.id, instance.mount);
    s.pane_chrome_wire(instance.id, kind, instance.mount);
    return instance;
  };

  // Wires one pane's chrome under the machinery-behind-the-frame rule: at
  // rest the pane shows only work and state; clicking the header (the
  // frame) toggles the pane drawer, which holds the layout verbs and the
  // kind's semantic children (docs/aegis.adoc).
  /** The timers of controls' answers holding a pane's bar, by bar. */
  // The verbs on a pane as a thing on the stage, wired to this host (app/paneVerbs.ts).
  ({ bar_note: s.paneBar_note, move: s.pane_move, flip: s.pane_flip, resize: s.pane_resize, chordKeys_format: s.chordKeys_format } = paneVerbs_wire(s.context));
  /**
   * A pane's chrome (app/paneChrome.ts): the drawer behind its handle and
   * the children its kind adds. The pane verbs, the browser, the pill
   * spawn, the opens and the home are its hooks.
   */
  s.pane_chrome_wire = paneChrome_wire(s.context, {
    verbs: { move: s.pane_move, chordKeys_format: s.chordKeys_format },
    browser: s.browser,
    pillPane_spawn: s.pillPane_spawn,
    process_open: (fromId: string, binding: CatalogueBinding): void => s.process_open(fromId, binding),
    overlay_back: (paneId: string): void => s.nodeOverlay.back(paneId),
    home_apply: (): void => s.home_apply(),
    orphans_dispose: (): void => s.orphans_dispose(),
    dag_dismiss: (): void => { s.dagShown = false; },
  });
  s.pane_chrome_wire('files', 'files', s.filesPrimary.mount);
  for (const primary of s.staged.primaries) s.pane_chrome_wire(primary.id, primary.kind, primary.mount);
  s.pane_chrome_wire('launcher', 'launcher', s.launcherMount);
  s.pane_chrome_wire('panes', 'panes', s.panesMount);
}
