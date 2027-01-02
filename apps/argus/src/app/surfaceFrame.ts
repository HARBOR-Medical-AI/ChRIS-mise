/**
 * @file The surface's frame, wired in the order it always has been: the console's focus, the keys and the router, the pane modules, the gutter, the language host and its palette, the terminal.
 *
 * Key components:
 * - `surfaceFocus_wire`, `surfaceRoutes_wire`, `surfaceModules_wire`, `surfaceGutter_wire`, `surfaceGutterDomains_wire`, `surfaceHost_wire`, `surfacePaletteWords_wire`, `surfacePaletteKeys_wire`, `surfaceTerminal_wire`: the parts, in their order.
 *
 * Typical usage:
 * ```ts
 * surfaceFocus_wire(surface);
 * ```
 *
 * Dependencies: the surface's record (`surfaceState.ts`); called by `surface_wire` (`main.ts`).
 *
 * @module
 */
import type { PacsSeriesListModel, PacsStudiesModel, WireEnvelope } from '@fnndsc/menu';

import { capacityPane_wire } from './capacityPane.js';
import { consoleZoom_toggle } from './consoleDrawer.js';
import { argusHost_build } from './consoleHost.js';
import { editor_wire } from './editor.js';
import { gamesPane_wire } from './gamesPane.js';
import { domainHere_is } from './gutterSeat.js';
import { helpPane_wire } from './helpPane.js';
import { keys_wire } from './keys.js';
import { landing_isLauncher } from './landingStore.js';
import { notesPane_wire } from './notesPane.js';
import { paneFactory_register, paneInstance_dispose, paneInstance_get, type PaneInstance, type PaneKind } from './panes.js';
import { readingHost_wire } from './readingHost.js';
import { scriptScreen_wire } from './scriptScreen.js';
import { sound_play } from './sounds.js';
import { stalePage_watch } from './stalePage.js';
import type { SurfaceState } from './surfaceState.js';
import { tdController_wire } from './tdController.js';
import { trekBridge_wire } from './trekBridge.js';
import { vmController_wire } from './vmController.js';
import type { ExecuteOutcome } from '../calypso/client.js';
import { chrisRoutes_install } from '../compositions/chris/routes.js';
import { consolePalette_publish } from '../console/ansi.js';
import { argusLine_run, type ArgusHost, trekLine_isGame } from '../console/argusLang.js';
import { ArgusTerminal } from '../console/terminal.js';
import { DagPanel } from '../features/dag/panel.js';
import { EmptyPanel } from '../features/empty/panel.js';
import { FilesPanel } from '../features/files/panel.js';
import { ImagePanel } from '../features/image/panel.js';
import { PacsPanel } from '../features/pacs/panel.js';
import { TagsPanel } from '../features/tags/panel.js';
import { UniversePanel } from '../features/universe/panel.js';
import { element_require, template_stamp } from '../frame/dom.js';
import { ModelRouter, type PaneClaim } from '../frame/modelRouter.js';

const LANG_SUBJECT_WORDS: string[] = [
  'pane', 'view', 'runs', 'node', 'dag', 'file', 'pacs', 'header', 'console', 'back', 'desktop', 'argus', 'help', 'notes', 'capacity',
];
const LANG_FOLLOWERS: Record<string, string[]> = {
  pane: ['split', 'zoom', 'close', 'bind', 'claim', 'focus', 'flip', 'resize'],
  resize: ['left', 'right', 'up', 'down'],
  help: ['keys', 'verbs'],
  notes: ['pane'],
  capacity: ['pane'],
  focus: ['left', 'right', 'up', 'down', 'last'],
  view: ['files', 'runs', 'pacs'],
  runs: ['enter', 'sort', 'filter'],
  node: ['enter', 'immerse', 'back', 'clear'],
  dag: ['layout', 'projection', 'scale', 'hue', 'draw', 'pulse', 'census', 'gravity', 'select', 'enter', 'physics', 'refresh'],
  draw: ['spheres', 'stars'],
  pulse: ['on', 'off'],
  census: ['on', 'off'],
  gravity: ['on', 'off'],
  physics: ['charge', 'link', 'collide', 'gravity', 'reset'],
  file: ['home', 'back', 'download', 'delete', 'sort', 'filter', 'follow', 'root', 'list', 'cards', 'preview'],
  // The session owns most of `pacs`; the surface claims sort and filter.
  pacs: ['sort', 'filter', 'connect', 'disconnect', 'list', 'query', 'pull', 'status'],
  header: ['stats', 'dag', 'away', 'restore'],
  console: ['open', 'close', 'toggle', 'zoom', 'height'],
  desktop: ['save', 'load', 'show', 'list', 'delete', 'clear', 'share'],
  split: ['left', 'right', 'above', 'below'],
  bind: ['unlinked', 'fs', 'viewer'],
  claim: ['files', 'runs', 'pacs'],
  layout: ['ranked', 'molecule'],
  projection: ['2d', '3d'],
  scale: ['time', 'size'],
  hue: ['status', 'compute'],
  argus: ['verbs'],
};

/**
 * The language pill, and the words the palette completes.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfacePaletteWords_wire(surface);
 * ```
 */
export function surfacePaletteWords_wire(s: Pick<SurfaceState, 'langPill' | 'palette' | 'palette_close' | 'palette_open'>): void {
  // LCARS has no keyboard: the gutter given is a show/remove toggle, and
  // it wears a lit dress while the line is on stage.
  s.langPill.addEventListener('click', (): void => {
    if (s.palette.hidden) s.palette_open();
    else s.palette_close();
  });
}

/**
 * Whether the console holds the keys, the drawers and mode frames closed, and the document's click.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceFocus_wire(surface);
 * ```
 */
export function surfaceFocus_wire(s: Pick<SurfaceState, 'consoleFocused' | 'consoleFocused_set' | 'drawers_close' | 'modeFrames_close' | 'pacsPanel'>): void {

  // Keyboard machinery, tmux-shaped: Ctrl-B is the prefix — it opens the
  // focused pane's drawer with keyboard focus on its first verb (Tab walks,
  // Enter fires); Esc closes any open drawer before anything else claims it.
  // Focus citizenship: the console is a pane for the prefix key's
  // purposes. The operator's last touch decides — console area in,
  // workspace tree out.
  s.consoleFocused = false;
  s.consoleFocused_set = (value: boolean): void => { s.consoleFocused = value; };
  for (const eventName of ['click', 'focusin'] as const) {
    document.addEventListener(eventName, (event: Event): void => {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest('#drawer') !== null) s.consoleFocused = true;
      else if (event.target.closest('#layout-root') !== null) s.consoleFocused = false;
    });
  }

  s.drawers_close = (): boolean => {
    let closed: boolean = false;
    for (const drawer of document.querySelectorAll<HTMLElement>('.pane-drawer:not([hidden])')) {
      drawer.hidden = true;
      closed = true;
    }
    return closed;
  };
  // The mode frame is transient chrome like a drawer: a frame that got out
  // of the way leaves a strip; the strip brings it back; the field (or
  // Esc) sends it away again. One retraction grammar, header and pane: the
  // band's field hosts its own frame (`data-frame-host`) and retracts with
  // the panes' — Esc once left the cohort row standing lit in the band
  // while every pane's row stood down.
  s.modeFrames_close = (): boolean => {
    let closed: boolean = false;
    for (const pane of document.querySelectorAll<HTMLElement>('.workspace-pane[data-modes="open"], [data-frame-host][data-modes="open"]')) {
      delete pane.dataset['modes'];
      closed = true;
    }
    // The PACS server strip is the same gesture wearing the form's clothes:
    // a band that unfolds from a cell and retracts to the field or to Esc.
    // It retracts with the frames so there is one grammar, not two.
    if (s.pacsPanel.serverStrip_isOpen()) {
      s.pacsPanel.serverStrip_close();
      closed = true;
    }
    return closed;
  };
  document.addEventListener('click', (event: Event): void => {
    if (!(event.target instanceof Element)) return;
    // A block inside the bar acts; the bar's plain fill (or the spine
    // itself, open) retracts it.
    if (event.target.closest('.mode-frame') !== null && event.target.closest('.mode-fill') === null) return;
    // The server cell and its strip act on their own clicks; letting the
    // document's retraction see them would close the strip with the very
    // press that opened it.
    if (event.target.closest('#pacs-server-strip') !== null
      || event.target.closest('#pacs-f-server') !== null) return;
    // A row of a listing whose verbs ride the frame is the frame's other
    // half: touching one puts its verbs there and opens the frame, and
    // the field's retraction must not close what the same press opened.
    // The façade retracts it when the row stands down. A question on the pane is not the field either.
    if (event.target.closest('.listing-framed .listing-row, .ask-bar') !== null) return;
    const strip: HTMLElement | null = event.target.closest<HTMLElement>('.mode-strip');
    const pane: HTMLElement | null = strip?.closest<HTMLElement>('.workspace-pane, [data-frame-host]') ?? null;
    const wasOpen: boolean = pane?.dataset['modes'] === 'open';
    const closedAny: boolean = s.modeFrames_close();
    if (strip !== null && pane !== null && !wasOpen) {
      pane.dataset['modes'] = 'open';
      sound_play('audio3');
      return;
    }
    if (closedAny) sound_play('audio3');
  });
}

/**
 * The keys, the model router and its claims, and an empty pane replaced by what claims it.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceRoutes_wire(surface);
 * ```
 */
export function surfaceRoutes_wire(s: Pick<SurfaceState, 'argusHost' | 'asks' | 'binView' | 'chris' | 'cohortModule' | 'consoleFocused' | 'consoleFocused_set' | 'context' | 'dagPanel' | 'domain_enter' | 'drawers_close' | 'image_open' | 'instance_spawn' | 'layout' | 'modeFrames_close' | 'nodeOverlay' | 'orphans_dispose' | 'pacsPanel' | 'palette' | 'palette_close' | 'palette_open' | 'paneBar_note' | 'pane_claim' | 'pane_flip' | 'pane_replace' | 'pane_resize' | 'panels' | 'router' | 'stageDesktop_capture' | 'terminal'>): void {
  /**
   * The keys the stage answers (app/keys.ts): Esc one level a press, the
   * prefix chords, the prefix itself. The command line, the errand, the
   * dives and the chrome are its hooks; the ones declared further down are
   * read when a key is pressed.
   */
  keys_wire(s.context, {
    palette_isOpen: (): boolean => !s.palette.hidden,
    palette_open: (): void => s.palette_open(),
    palette_close: (): void => s.palette_close(),
    errand_abandon: (): boolean => s.asks.errand_abandon(),
    dive_leave: (): boolean => s.binView.dive_leave(),
    overlay_escape: (): boolean => s.nodeOverlay.escape(),
    drawers_close: s.drawers_close,
    modeFrames_close: s.modeFrames_close,
    consoleFocused: (): boolean => s.consoleFocused,
    console_release: (): void => s.consoleFocused_set(false),
    verbs: { bar_note: s.paneBar_note, flip: s.pane_flip, resize: s.pane_resize },
    host: (): ArgusHost => s.argusHost,
    stage_alone: (paneId: string): void => {
      s.stageDesktop_capture();
      s.layout.tree_set({ pane: paneId });
      s.orphans_dispose();
    },
    element_require,
  });

  // A claimed empty pane becomes what its command projected.
  // Where a model goes: the frame's router, filled by the session's
  // composition (ChRIS: RUNS, the universe, PACS, DICOM images and tags).
  s.router = new ModelRouter();
  /** Turns an empty pane into a new pane of a kind. */
  s.pane_replace = (emptyId: string, kind: PaneKind): PaneInstance => {
    const instance: PaneInstance = s.instance_spawn(kind);
    s.layout.leaf_replace(emptyId, instance.id);
    paneInstance_dispose(emptyId);
    s.layout.mount_remove(emptyId);
    return instance;
  };
  // A listing claims an empty pane as files: the frame's own.
  s.router.claim_add('fs.listing', 'files');
  if (s.chris) chrisRoutes_install(s.router, {
    dag_target: (): DagPanel => {
      const focused: string | null = s.layout.focused_get();
      return focused !== null && s.panels.has('dag', focused) ? (s.panels.get('dag', focused) as DagPanel) : s.dagPanel;
    },
    dags: (): DagPanel[] => [s.dagPanel, ...s.panels.values('dag')],
    universes: (): UniversePanel[] => s.panels.values('universe'),
    studies_present: (model: PacsStudiesModel): void => { s.domain_enter('studies'); s.panels.get('studies', 'studies')?.studies_present(model); s.layout.focus_set('studies'); },
    series_present: (model: PacsSeriesListModel): void => { s.domain_enter('studies'); s.panels.get('studies', 'studies')?.series_present(model); s.layout.focus_set('studies'); },
    pacs: (): PacsPanel => s.pacsPanel,
    pacs_present: (): void => {
      s.layout.preset_apply('pacs');
      s.orphans_dispose();
    },
    image_open: (path: string, force: boolean): void => {
      void s.image_open(s.layout.focused_get(), path, force ? { force: true } : {})
        .then((line: string): void => s.terminal.line_note(line));
    },
    pane_replace: (emptyId: string, kind: 'dag' | 'image' | 'tags'): string => s.pane_replace(emptyId, kind).id,
    cohort_adopt: (envelope: WireEnvelope): void => s.cohortModule.envelope_observe(envelope),
    dag_get: (id: string): DagPanel | undefined => s.panels.get('dag', id),
    image_get: (id: string): ImagePanel | undefined => s.panels.get('image', id),
    tags_get: (id: string): TagsPanel | undefined => s.panels.get('tags', id),
  });

  s.pane_claim = (emptyId: string, kind: PaneKind, envelopes: WireEnvelope[]): void => {
    const claimer: PaneClaim | undefined = s.router.claimer_get(kind);
    if (claimer !== undefined) {
      claimer(emptyId, envelopes);
      return;
    }
    const instance: PaneInstance = s.pane_replace(emptyId, kind);
    const panel: FilesPanel | undefined = s.panels.get('files', instance.id);
    for (const envelope of envelopes) {
      panel?.envelope_observe(envelope);
    }
  };
}

/**
 * The pane modules (help, games, trek, the controllers, notes, capacity, the editor) and every pane factory.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceModules_wire(surface);
 * ```
 */
export function surfaceModules_wire(s: Pick<SurfaceState, 'birth_record' | 'capacityPane' | 'client' | 'clusterNames_seen' | 'context' | 'desktop' | 'editorModule' | 'errandHost_find' | 'filesInstance_build' | 'gamesPane' | 'helpPane' | 'help_open' | 'image_open' | 'instance_spawn' | 'launcher_yield' | 'layout' | 'notesPane' | 'paneHooks' | 'pane_claim' | 'panels' | 'process_open' | 'promptHome' | 'reading' | 'router' | 'scriptScreen' | 'staged' | 'studies_show' | 'tdController' | 'terminal' | 'trekBridge' | 'vfsUrl_build' | 'viewInstance_build' | 'vmController' | 'vmNames_seen'>): void {

  // The HELP pane and the editor: modules of their own (app/helpPane.ts, app/editor.ts).
  s.paneHooks = { instance_spawn: s.instance_spawn, birth_record: s.birth_record, launcher_yield: s.launcher_yield, launcher_active: (): boolean => s.layout.activePreset_get() === 'launcher', template_stamp };
  s.helpPane = helpPane_wire(s.context, s.paneHooks);
  s.help_open = s.helpPane.open;
  s.gamesPane = gamesPane_wire(s.context, s.paneHooks);
  // trek takes the screen: a program over ARGUS, given back when the game ends.
  s.trekBridge = trekBridge_wire(s.context);
  // A study takes the screen to be read, and gives it back to the study list.
  s.reading = readingHost_wire(s.context, {
    url_resolve: (path: string): string => s.vfsUrl_build(path),
    home_get: (): string | null => s.promptHome,
    studies_show: (): void => { s.studies_show(); },
    image_open: (folder: string): void => { void s.image_open('studies', folder).then((line: string): void => { s.terminal.line_note(line); }); },
    process_open: (folder: string): void => { s.process_open('studies', { input: folder, feed: null, node: null }); },
  });
  s.tdController = tdController_wire(s.context, (names: string[]): void => s.clusterNames_seen(names));
  // `scripts` in a stratus session takes the screen as the script screen, over the library or one script (app/scriptScreen.ts, D17).
  s.scriptScreen = scriptScreen_wire(s.context);
  s.vmController = vmController_wire(s.context, (names: string[]): void => s.vmNames_seen(names), (name: string, onNew: boolean): void => { void s.tdController.open(name, onNew); });
  s.notesPane = notesPane_wire(s.context, { ...s.paneHooks, line_ask: (line: string): Promise<ExecuteOutcome> => s.client.line_execute(line, { silent: true }) });
  // CAPACITY: what the region has free, as a pane (app/capacityPane.ts, #1284).
  s.capacityPane = capacityPane_wire(s.context, { ...s.paneHooks, line_ask: (line: string): Promise<ExecuteOutcome> => s.client.line_execute(line, { silent: true }) });
  s.editorModule = editor_wire(s.context, { ...s.paneHooks, replayPlace_get: s.desktop.replayPlace_get, errandHost_find: s.errandHost_find, saved: (): void => { for (const dag of s.panels.values('dag')) dag.marks_refresh(); } });
  paneFactory_register('files', (id: string): PaneInstance => s.filesInstance_build(id, false));
  paneFactory_register('catalogue', (id: string): PaneInstance => s.filesInstance_build(id, false, true));
  paneFactory_register('view', s.viewInstance_build);
  paneFactory_register('help', s.helpPane.instance_build);
  paneFactory_register('games', s.gamesPane.instance_build);
  paneFactory_register('notes', s.notesPane.instance_build);
  paneFactory_register('capacity', s.capacityPane.instance_build);
  paneFactory_register('edit', s.editorModule.instance_build);
  for (const [kind, build] of s.staged.factories) paneFactory_register(kind, build);
  paneFactory_register('empty', (id: string): PaneInstance => {
    const mount: HTMLElement = template_stamp('tpl-pane-empty');
    new EmptyPanel(mount, {
      execute: (line: string): Promise<ExecuteOutcome> =>
        s.client.line_execute(line, { silent: true, observe: false }),
      claim: (kind: PaneKind, envelopes: WireEnvelope[]): void => s.pane_claim(id, kind, envelopes),
      claimKind_find: (modelKind: string): PaneKind | undefined => s.router.claimKind_find(modelKind),
    });
    return { id, kind: 'empty', mount };
  });
}

/**
 * The gutter: away and back, a domain pressed, FILES, and RUNS shown with a filter.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceGutter_wire(surface);
 * ```
 */
export function surfaceGutter_wire(s: Pick<SurfaceState, 'consoleFocused_set' | 'dagPanel' | 'dagShown' | 'domainPress' | 'domain_enter' | 'gutterAway_set' | 'home_apply' | 'layout' | 'runs_show'>): void {

  // The left gutter dismisses from its own edge, as the header does from the
  // top: a press on the domain ALREADY shown sends the gutter off stage left
  // (data-gutter='away'), handing its width to the workspace — a focus of the
  // whole field, distinct from a single-pane zoom. A press that would NAVIGATE
  // stays deterministic (the gutter law); only a press on the current domain
  // toggles the chrome away. The pulsing left strip, or Esc, restores it.
  s.gutterAway_set = (away: boolean): void => {
    if (away) document.body.dataset['gutter'] = 'away';
    else delete document.body.dataset['gutter'];
    sound_play('audio3');
  };
  s.domainPress = (preset: string, navigate: () => void): void => {
    // Already there means the domain's own pane is on stage, not only that
    // its preset was the last applied: KEYS opened from the dashboard
    // stands in home's place, and FILES-02 then sent the gutter away
    // instead of bringing the files back. The hollow seat reads the same
    // question (gutterSeat.ts), so the seat drawn as here is the one whose
    // press sends the gutter away.
    if (domainHere_is(s.layout, preset)) {
      s.gutterAway_set(true);
      return;
    }
    if (document.body.dataset['gutter'] === 'away') delete document.body.dataset['gutter'];
    navigate();
  };
  element_require('gutter-restore').addEventListener('click', (): void => s.gutterAway_set(false));
  window.addEventListener('keydown', (event: KeyboardEvent): void => {
    // Esc restores the gutter, after a zoom but before the header (one layer
    // per press): the gutter is the middle chrome layer.
    if (event.key === 'Escape' && document.body.dataset['gutter'] === 'away' && document.body.dataset['zoom'] === undefined) {
      s.gutterAway_set(false);
    }
  });

  // FILES-01: home. RUNS-02: home + the feed chooser. PACS-03: toggles the
  // PACS tree against home.
  element_require('gutter-files').addEventListener('click', (): void => {
    // A gutter press is a preset declaration and must be deterministic:
    // FILES-01 always yields the full files pane. The DAG rejoins home only
    // when a feed next comes into view (the summon), never as leftovers.
    s.domainPress('files', (): void => {
      s.dagShown = false;
      s.home_apply();
      s.layout.focus_set('files');
      s.consoleFocused_set(false);
    });
  });
  /**
   * RUNS-02's gesture, as a function: the DAG takes the whole workspace and
   * lands on the feed list, a graph retained from an earlier visit dismissed
   * before the roster paints. With a filter, the roster opens filtered.
   *
   * @param filter - A roster filter to apply, or none.
   */
  s.runs_show = (filter: string = ''): void => {
    s.domain_enter('dag');
    s.dagPanel.stage_returned(); // the device's feed memory again (a-feed-has-one-view)
    s.dagPanel.list_reset();
    s.dagPanel.roster_filter(filter);
    s.dagPanel.feedsChooser_request();
    s.layout.focus_set('dag');
    s.consoleFocused_set(false);
  };
}

/**
 * The gutter's other domains: UNIVERSE, RUNS, the console, tools, the dashboard and PANES.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceGutterDomains_wire(surface);
 * ```
 */
export function surfaceGutterDomains_wire(s: Pick<SurfaceState, 'consoleFocused_set' | 'domainPress' | 'domain_enter' | 'launcher_enter' | 'layout' | 'panels' | 'panesPanel' | 'runs_show' | 'studies_show' | 'terminal' | 'universe_show'>): void {
  // The UNIVERSE takes the stage: its own preset, its one primary pane,
  // raised whole and asked for the space. Never the RUNS pane: that stays
  // a feed viewer.
  s.universe_show = (): void => {
    s.domain_enter('universe');
    const panel: UniversePanel | undefined = s.panels.get('universe', 'universe');
    if (panel !== undefined && !panel.shown_get()) panel.request();
    panel?.stage_returned(); // inside a feed, the device's memory again (a-feed-has-one-view)
    s.layout.focus_set('universe');
    s.consoleFocused_set(false);
  };
  s.studies_show = (): void => {
    s.domain_enter('studies');
    s.panels.get('studies', 'studies')?.stage_enter();
    s.layout.focus_set('studies');
    s.consoleFocused_set(false);
  };
  element_require('gutter-runs').addEventListener('click', (): void => s.domainPress('dag', (): void => s.runs_show()));
  // CONSOLE-05: a given always renders its target — the console open with
  // the prompt live; never a toggle (the lid and the drawer's CLOSE retract).
  element_require('gutter-console').addEventListener('click', (): void => {
    if (element_require('drawer').classList.contains('drawer-closed')) {
      element_require('drawer-toggle').click();
    }
    s.terminal.focus_take();
    s.consoleFocused_set(true);
  });
  element_require('gutter-tools').addEventListener('click', (): void => {
    // Navigating to PACS is deterministic; pressing it while already there
    // sends the gutter away (the field focus), not a re-render.
    s.domainPress('pacs', (): void => {
      s.domain_enter('pacs');
      s.layout.focus_set('pacs');
      s.consoleFocused_set(false);
    });
  });
  element_require('gutter-dashboard').addEventListener('click', (): void => {
    // DASHBOARD-04 is the way back to where a session begins. Pressing it
    // while already there sends the gutter away, as every domain does.
    s.domainPress('launcher', s.launcher_enter);
  });
  element_require('gutter-panes').addEventListener('click', (): void => {
    // Opening PANES captures the current arrangement as a desktop card (the
    // chokepoint), free and recoverable, then draws the grid. Pressing PANES
    // while already there sends the gutter away instead.
    s.domainPress('panes', (): void => {
      s.domain_enter('panes');
      s.panesPanel.render();
      s.layout.focus_set('panes');
      s.consoleFocused_set(false);
    });
  });
}

/**
 * The language host the console's words act through, and the command palette opened and closed.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceHost_wire(surface);
 * ```
 */
export function surfaceHost_wire(s: Pick<SurfaceState, 'argusHost' | 'browser' | 'capacityPane' | 'context' | 'dagPanel' | 'drawers_close' | 'elevate_ask' | 'help_open' | 'image_open' | 'langPill' | 'launcher_enter' | 'manageTier' | 'notesPane' | 'palette' | 'paletteInput' | 'paletteResult' | 'palette_close' | 'palette_open' | 'paneKind_get' | 'pane_flip' | 'pane_move' | 'pane_resize' | 'panels' | 'promptIdentity' | 'reading' | 'rootedListing_show' | 'series_ask' | 'stageDesktop_capture' | 'tagsPane_open' | 'trekBridge'>): void {

  // ------------------------------------------------------------ the language
  // Every gesture as a sentence (docs/aegis.adoc: the argus language). The
  // host hands the language the same controls the mouse uses.
  s.paneKind_get = (id: string): PaneKind | null => paneInstance_get(id)?.kind ?? null;
  /**
   * The console language's host (app/consoleHost.ts): what a typed sentence
   * may do to the stage, built from the same controls the mouse uses.
   */
  s.argusHost = argusHost_build(s.context, {
    verbs: { move: s.pane_move, flip: s.pane_flip, resize: s.pane_resize },
    help_open: s.help_open,
    notes_open: s.notesPane.open,
    capacity_open: s.capacityPane.open,
    launcher_enter: s.launcher_enter,
    // `trek` on the command line (either console): the bridge takes the screen and gives it back when the game ends.
    manage_is: (): boolean | null => s.manageTier,
    elevate_ask: s.elevate_ask,
    trek_open: (line: string): string => {
      if (s.trekBridge.active_is()) return 'trek: the bridge is already up';
      void s.trekBridge.open(line);
      return 'trek: the bridge takes the screen (Esc or LEAVE BRIDGE gives it back)';
    },
    study_open: (folder: string): string => s.reading.study_open(folder),
    identity_get: (): string | null => s.promptIdentity,
    consoleZoom_toggle,
    feed_enter: (feedId: number): void => s.dagPanel.feed_enter(feedId),
    indicated_download: s.browser.indicated_download,
    stage_keep: (): void => s.stageDesktop_capture(),
    files_open: (paneId: string, path: string): boolean => {
      const panel: FilesPanel | undefined = s.panels.get('files', paneId);
      if (panel === undefined) return false;
      s.browser.follow_set(paneId, false);
      s.rootedListing_show(paneId, panel, path);
      return true;
    },
    image_open: (paneId: string | null, path: string, options: { force?: boolean }): Promise<string> => s.image_open(paneId, path, options),
    series_ask: s.series_ask,
    tagsPane_open: s.tagsPane_open,
  });

  // The command line: prefix-: (tmux tradition) or the LANG capsule. One
  // floating line; sentences run client-side, anything else falls through
  // to the session console with full echo.
  s.palette = element_require('lang-palette');
  s.paletteInput = element_require('lang-input') as HTMLInputElement;
  s.paletteResult = element_require('lang-result');
  s.langPill = element_require('lang-pill');
  s.palette_open = (): void => {
    s.drawers_close();
    s.palette.hidden = false;
    s.langPill.classList.add('lang-live');
    s.paletteResult.textContent = '';
    s.paletteInput.value = '';
    s.paletteInput.focus();
    sound_play('audio3');
  };
  s.palette_close = (): void => {
    s.palette.hidden = true;
    s.langPill.classList.remove('lang-live');
    s.paletteResult.textContent = '';
  };
}

/**
 * The palette's keys, and the dashboard the page lands on.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfacePaletteKeys_wire(surface);
 * ```
 */
export function surfacePaletteKeys_wire(s: Pick<SurfaceState, 'argusHost' | 'launcherPanel' | 'layout' | 'paletteInput' | 'paletteResult' | 'palette_close' | 'reading' | 'scriptScreen' | 'tdController' | 'terminal' | 'trekBridge' | 'vmController'>): void {
  s.paletteInput.addEventListener('keydown', (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      s.palette_close();
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      const words: string[] = s.paletteInput.value.split(/\s+/);
      const prefix: string = words[words.length - 1] ?? '';
      const context: string = words.length <= 1 ? '' : (words[words.length - 2] ?? '');
      const pool: string[] = words.length <= 1
        ? LANG_SUBJECT_WORDS
        : LANG_FOLLOWERS[context] ?? LANG_FOLLOWERS[words[0] ?? ''] ?? [];
      const match: string | undefined = pool.find((word: string): boolean => word.startsWith(prefix.toLowerCase()));
      if (match !== undefined) {
        words[words.length - 1] = match;
        s.paletteInput.value = `${words.join(' ')} `;
      }
      return;
    }
    if (event.key === 'Enter') {
      const line: string = s.paletteInput.value.trim();
      if (line.length === 0) { s.palette_close(); return; }
      void argusLine_run(s.argusHost, line).then((result: string | null): void => {
        if (result !== null && (s.trekBridge.active_is() || s.reading.active_is() || s.tdController.active_is() || s.scriptScreen.active_is() || s.vmController.active_is())) {
          // The sentence gave the screen to a program (trek's bridge): the command line
          // stands down, or its Esc would take the one meant for the bridge.
          s.terminal.output_write('data', `: ${line}\n${result}\n`);
          s.palette_close();
        } else if (result !== null) {
          s.paletteResult.textContent = result;
          s.terminal.output_write('data', `: ${line}\n${result}\n`);
          s.paletteInput.value = '';
          s.paletteInput.select();
        } else {
          // Not an argus sentence: the session console takes it, visibly.
          s.palette_close();
          s.terminal.line_run(line);
        }
      });
    }
  });

  // Boot: the launcher for a browser that has never chosen otherwise (a
  // first screen that answers where am I, what can I do, what next), else
  // the arrangement this browser last had.
  if (landing_isLauncher()) {
    s.layout.preset_apply('launcher');
    s.launcherPanel.render();
  } else {
    // A preset this composition has not got (RUNS, last seen under ChRIS) is home.
    const saved: string | null = s.layout.savedPreset_get();
    s.layout.preset_apply(saved !== null && s.layout.preset_has(saved) ? saved : 'files');
  }
}

/**
 * The drawer's status line, and the console terminal with what it hands the surface.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceTerminal_wire(surface);
 * ```
 */
export function surfaceTerminal_wire(s: Pick<SurfaceState, 'argusHost' | 'client' | 'consoleModels_take' | 'drawerStatus' | 'mode_show' | 'progress' | 'statusBar' | 'terminal' | 'trekBridge'>): void {

  s.drawerStatus = element_require('drawer-status');
  s.mode_show = (mode: string): void => {
    s.drawerStatus.textContent = `MODE: [${mode}]`;
  };

  // The browser wears the console's listing colours by token; the console
  // says what they are.
  consolePalette_publish(document.documentElement);
  s.terminal = new ArgusTerminal(
    element_require('terminal'),
    async (line: string): Promise<void> => {
      // The argus language claims its reserved subjects client-side; the
      // sentence never touches the wire.
      // `clear` empties the transcript, as clear(1) empties a terminal.
      if (line.trim() === 'clear') {
        s.terminal.clear();
        s.terminal.prompt_draw();
        s.mode_show('READY');
        return;
      }
      const local: string | null = await argusLine_run(s.argusHost, line);
      if (local !== null) {
        s.terminal.output_write('data', `${local}\n`);
        // No wire round-trip means no promptline push: the console must
        // unlock itself or every following line queues forever.
        s.terminal.prompt_draw();
        s.mode_show('READY');
        return;
      }
      // A game of trek takes the screen: the bridge runs the command and
      // answers its questions; the transcript keeps the game's text.
      if (trekLine_isGame(line)) {
        s.mode_show('BUSY');
        s.terminal.line_note('trek: the bridge takes the screen (Esc or LEAVE BRIDGE gives it back)');
        await s.trekBridge.open(line);
        s.mode_show('READY');
        s.terminal.prompt_draw();
        return;
      }
      s.mode_show('BUSY');
      const startedAt: number = performance.now();
      try {
        const outcome: ExecuteOutcome = await s.client.line_execute(line);
        s.terminal.outcome_write(outcome);
        s.consoleModels_take(outcome.envelopes);
      } catch (error: unknown) {
        const reason: string = error instanceof Error ? error.message : String(error);
        s.terminal.output_write('err', `\x1b[31m${reason}\x1b[0m\n`);
      }
      s.progress.clear();
      s.statusBar.activity_clear();
      // The felt latency, measured: command round-trip in the MODE strip.
      s.mode_show(`READY ${Math.round(performance.now() - startedAt)}ms`);
      s.terminal.prompt_draw();
    },
    (prefix: string) => s.client.line_complete(prefix),
  );

  // A page older than the build it is served from says so, once, when it
  // asks for a chunk the server no longer has.
  stalePage_watch((line: string): void => s.terminal.line_note(line));
}
