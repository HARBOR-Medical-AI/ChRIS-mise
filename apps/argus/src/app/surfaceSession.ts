/**
 * @file The surface's session, wired in the order it always has been: the instruments, the session's handlers, the attach applied, the session begun, a link landed.
 *
 * Key components:
 * - `surfaceInstruments_wire`, `surfaceStreams_wire`, `surfaceAsks_wire`, `surfaceTells_wire`, `surfaceObserve_wire`, `surfaceAttach_apply`, `surfaceSession_begin`, `surfaceLinks_land`: the parts, in their order.
 *
 * Typical usage:
 * ```ts
 * surfaceAttach_apply(surface);
 * ```
 *
 * Dependencies: the surface's record (`surfaceState.ts`); called by `surface_wire` (`main.ts`).
 *
 * @module
 */
import type { ClosingCause, PromptContext, WireEnvelope, WatchState, LaneTelemetry, CubeTelemetry, JobsStateTelemetry } from '@fnndsc/menu';
import { gamesChimeSchema, gamesShowSchema } from '@fnndsc/menu';

import { buildMatch_wire } from './buildMatch.js';
import { connection_wire } from './connection.js';
import { consoleZoom_set, consoleZoomSet_install, consoleZoom_toggle, drawer_wire, zoom_wire } from './consoleDrawer.js';
import { consoleMode_wire } from './consoleMode.js';
import { consoleStop_wire } from './consoleStop.js';
import { cyclerNames_seed } from './cycler.js';
import { SPLASH_BRAIN, SPLASH_TD, TD_FAVICON, FRAME_FAVICON, favicon_set, SURFACE_NAME, aboutFace_fill } from './frameMarks.js';
import { greeting_ask } from './greeting.js';
import { cohortStage_install, voice_say, cascade } from './headerChrome.js';
import { landing_isDomains, linkLanding_parse } from './link.js';
import { paneInstance_get } from './panes.js';
import { restart_wire, type SurfaceSeen } from './restart.js';
import { shareSheet_open, viewLink_parse, viewScript_compose } from './shareView.js';
import { sound_play, panelSounds_wire } from './sounds.js';
import type { SurfaceState } from './surfaceState.js';
import { askOwner_find } from './vmController.js';
import type { AttachInfo, OutputChannel, ProgressMessage, SurfaceAsk, SurfaceEdit } from '../calypso/client.js';
import { argusLine_run, argusLineRun_make, claims_list, relayedAnswer_make, viewScript_run, type ArgusLineRun, type RelayedAnswer } from '../console/argusLang.js';
import { ArgusProgress } from '../console/progress.js';
import { promptHome_take } from '../console/promptBar.js';
import type { TerminalScreen } from '../console/terminalScreen.js';
import { listingNumbering_set } from '../features/roster/numbering.js';
import { raiseBy_set } from '../features/takeover/raise.js';
import { element_require } from '../frame/dom.js';

/**
 * The progress pill, RESTART, the build match, the console screen and the models it takes.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceInstruments_wire(surface);
 * ```
 */
export function surfaceInstruments_wire(s: Pick<SurfaceState, 'attached' | 'buildWatch' | 'client' | 'consoleMode' | 'consoleModels_take' | 'consoleScreen' | 'gamesPane' | 'held' | 'panels' | 'progress' | 'restart' | 'statusBar' | 'terminal'>): void {

  // Progress describes a running command, so nothing it draws may outlive
  // one; the submit handler clears the region once the command settles.
  s.progress = new ArgusProgress(
    s.terminal.progressRegion_get(),
    (text: string): void => s.terminal.output_write('err', text),
  );
  s.restart = restart_wire({ unsaved: (): string[] => editsUnsaved_list(s) });
  s.buildWatch = buildMatch_wire(s.statusBar, (line: string): void => s.terminal.line_note(line), s.restart.ask);
  // The console as a terminal (#1125): built once the daemon says it offers
  // one and this device chose it (consoleMode.ts).
  s.consoleScreen = null;
  /**
   * What a console command's answers move beyond the console: `say` speaks,
   * a showpiece or game opens the GAMES pane, a moved working directory
   * re-lists the panel slaved to it. The transcript's own commands, and in
   * terminal mode the ones typed in this page's terminal (their echoes).
   *
   * @param envelopes - The command's envelopes.
   */
  s.consoleModels_take = (envelopes: ReadonlyArray<WireEnvelope>): void => {
    for (const envelope of envelopes) {
      // `say`: a surface with a voice speaks the words (games shelf, #892).
      if (envelope.model?.kind === 'games.say') voice_say(envelope.model.data);
      // A showpiece or a game: a terminal console plays it in place (its
      // chell takes the screen); `--pane`, or the transcript, which has no
      // screen to play on, runs it in the GAMES pane.
      if (envelope.model?.kind === 'games.show') {
        // Only a show that reads is played: what the pane is handed is what was read.
        const read = gamesShowSchema.safeParse(envelope.model.data);
        if (!read.success) s.terminal.line_note('games: the show answered does not read');
        else if (read.data.pane === true || s.consoleMode === null || !s.consoleMode.terminal_is()) s.terminal.line_note(s.gamesPane.show(read.data));
      }
    }
    // The panel is slaved to the working directory: any command that
    // moved it (an fs.cwd model) triggers a silent listing refresh,
    // whose fs.listing envelope repaints the panel on observation.
    if (envelopes.some((envelope): boolean => envelope.model?.kind === 'fs.cwd')) {
      void s.client.line_execute('ls', { silent: true });
    }
  };
  s.attached = s.held;
}

/**
 * The handlers for what the session streams: output, events, terminals, progress.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceStreams_wire(surface);
 * ```
 */
export function surfaceStreams_wire(s: Pick<SurfaceState, 'consoleScreen' | 'handlersLive' | 'progress' | 'scriptScreen' | 'signals' | 'statusBar' | 'tdController' | 'terminal' | 'trekBridge' | 'vmController'>): void {
  // The handlers, all of them in place. What the session said since it acknowledged the attach is still held:
  // it is handed over once this wiring is done (surfaceStart_run), the client bound and the attach's facts applied.
  // What the session streams: output, events, terminals, progress.
  s.handlersLive = {
    output_receive: (channel: OutputChannel, chunk: string): void => {
      s.terminal.output_write(channel, chunk);
      if (channel === 'data' && s.trekBridge.active_is()) s.trekBridge.output_take(chunk);
      if (channel !== 'status' && s.tdController.running_is()) s.tdController.output_take(chunk);
      if (channel !== 'status' && s.scriptScreen.running_is()) s.scriptScreen.output_take(chunk);
      if (channel !== 'status' && s.vmController.running_is()) s.vmController.output_take(chunk);
    },
    event_receive: (id: string, kind: string, data: unknown): void => {
      if (s.trekBridge.active_is()) s.trekBridge.event_take(kind, data);
      s.tdController.event_take(kind, data);
      // The line's id goes with its event: a step belongs to the run that sent it.
      s.vmController.event_take(id, kind, data);
    },
    terminalOpened_receive: (terminalId: string, replay: string, refused: string | undefined): void => s.consoleScreen?.opened(terminalId, replay, refused),
    terminalData_receive: (terminalId: string, data: string): void => s.consoleScreen?.data(terminalId, data),
    terminalExit_receive: (terminalId: string, code: number): void => s.consoleScreen?.exited(terminalId, code),
    progress_receive: (message: ProgressMessage): void => {
      s.progress.write(message);
      s.statusBar.progress_observe(message);
      cascade?.progress_observe(message);
      s.signals.progress_take(message);
    },
    /**
     * A question the session put to this surface.
     *
     * Every kind is answered in the console for now — where the session
     * speaks, and where the scrollback keeps what was asked. A `path`
     * additionally deserves an instrument to walk, which is the next
     * slice; until then it is answerable rather than refused, which is
     * what matters.
     */
  };
}

/**
 * Routes a question to an owning takeover screen (by `executeId`, active state, or running state) when applicable.
 *
 * @param s - The surface state subset.
 * @param request - The surface ask request.
 * @returns The takeover screen's answer promise, or null when no takeover screen claims the ask.
 */
function takeoverAsk_route(
  s: Pick<SurfaceState, 'scriptScreen' | 'tdController' | 'trekBridge' | 'vmController'>,
  request: SurfaceAsk,
): Promise<string | null> | null {
  const owner = askOwner_find(request.executeId, [s.scriptScreen, s.vmController]);
  if (owner !== null) return owner.ask(request);
  if (s.trekBridge.active_is()) return s.trekBridge.ask(request);
  if (s.tdController.running_is()) return s.tdController.ask(request);
  if (request.executeId === undefined && s.scriptScreen.running_is()) return s.scriptScreen.ask(request);
  if (request.executeId === undefined && s.vmController.running_is()) return s.vmController.ask(request);
  if (s.scriptScreen.active_is()) return s.scriptScreen.ask(request);
  if (s.vmController.active_is()) return s.vmController.ask(request);
  return null;
}

/**
 * Answers a non-path question on the provoking pane, the terminal question sheet, or the console prompt.
 *
 * @param s - The surface state subset.
 * @param request - The surface ask request.
 * @returns The operator's answer or null.
 */
function nonPathAsk_answer(
  s: Pick<SurfaceState, 'askOnPane_await' | 'asks' | 'consoleClosedSet' | 'consoleMode' | 'terminal'>,
  request: SurfaceAsk,
): Promise<string | null> {
  const kind: 'secret' | 'confirm' | 'text' = request.kind === 'secret' ? 'secret' : request.kind === 'confirm' ? 'confirm' : 'text';
  const suggest = request.suggest === undefined ? {} : { suggest: request.suggest };
  const provoker: string | null = s.asks.askingPane_take();
  if (provoker !== null && paneInstance_get(provoker) !== undefined) {
    return s.askOnPane_await(provoker, { message: request.message, kind, ...suggest });
  }
  if (s.consoleMode !== null && s.consoleMode.terminal_is()) {
    return s.consoleMode.question_sheet({ message: request.message, kind, ...suggest });
  }
  s.consoleClosedSet?.(false);
  return s.terminal.ask_open({ message: request.message, kind: request.kind, ...suggest });
}

/**
 * The handler for a question the session puts to the surface.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceAsks_wire(surface);
 * ```
 */
export function surfaceAsks_wire(s: Pick<SurfaceState, 'askOnPane_await' | 'asks' | 'consoleClosedSet' | 'consoleMode' | 'errand_open' | 'handlersAsk' | 'scriptScreen' | 'tdController' | 'terminal' | 'trekBridge' | 'vmController'>): void {
  // A question the session puts to the surface, answered where it belongs.
  s.handlersAsk = {
    ask_receive: async (request: SurfaceAsk): Promise<string | null> => {
      const takeoverAnswer: Promise<string | null> | null = takeoverAsk_route(s, request);
      if (takeoverAnswer !== null) return takeoverAnswer;
      if (request.kind !== 'path') return nonPathAsk_answer(s, request);
      const noted: (answer: string | null) => void = s.terminal.ask_note(request.message);
      const answer: string | null = await s.errand_open(request);
      noted(answer);
      return answer;
    },
  };
}

/**
 * The handlers for what the session tells the surface.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceTells_wire(surface);
 * ```
 */
export function surfaceTells_wire(s: Pick<SurfaceState, 'connection' | 'argusHost' | 'buildWatch' | 'consoleModels_take' | 'consoleScreen' | 'daemonStale' | 'editorModule' | 'filesPanel' | 'handlersSession' | 'laneInstrument' | 'pacsPanel' | 'panels' | 'promptHome' | 'promptIdentity' | 'promptUser' | 'restart' | 'router' | 'scriptScreen' | 'signals' | 'statusBar' | 'terminal' | 'vmController'>): void {
  // What the session tells the surface: edits, the prompt, telemetry, lines, other surfaces, staleness, closing, watches, numbering.
  s.handlersSession = {
    edit_receive: (request: SurfaceEdit): boolean => s.editorModule.edit_receive(request), // `edit` opens a pane here
    promptline_receive: (context: PromptContext): void => {
      s.promptUser = context.user;
      s.promptHome = promptHome_take(context);
      // The prompt's own two facts, in the shape every attach line takes.
      s.promptIdentity = context.uri === '' ? context.user : `${context.user}@${context.uri}`;
      // The smoke suite is argus's only executable verification — there
      // is no unit level here — so the surface exposes the last context
      // it was handed, and a way to re-show one. Read-only to the page.
      Object.assign(globalThis as Record<string, unknown>, {
        __argusPromptContext: context,
        __argusPromptContext_show: (replacement: PromptContext): void =>
          s.statusBar.promptContext_show(replacement),
      });
      s.terminal.promptContext_set(context);
      s.statusBar.promptContext_show(context);
      cascade?.promptContext_observe(context);
      s.signals.promptContext_take(context);
      for (const panel of s.panels.values('files')) panel.home_set(s.promptHome);
    },
    telemetry_receive: (index: { jobs: number; feeds: number }, extra?: { lane?: LaneTelemetry; cube?: CubeTelemetry; state?: JobsStateTelemetry; surfaces?: SurfaceSeen[] }): void => {
      s.signals.telemetry_take(index, extra);
      s.laneInstrument.telemetry_show(extra ?? {});
      s.statusBar.questions_show(extra?.lane?.questions ?? []);
      s.restart.telemetry_take(extra);
      cascade?.index_observe(index);
    },
    // A line typed in a chell (a terminal console, or a shell elsewhere on
    // the session) whose subject this language claims: run here, answered there.
    surfaceLine_receive: async (line: string): Promise<RelayedAnswer> => {
      // Relayed: run here, answered there, and never opening the door on this page.
      const run: ArgusLineRun = argusLineRun_make('relayed');
      const answer: string | null = await argusLine_run(s.argusHost, line, undefined, run);
      if (answer === null) throw new Error('not a line of this surface');
      return relayedAnswer_make(answer, run);
    },
    session_receive: (surface: string, envelope: WireEnvelope, from?: string): void => {
      s.terminal.session_write(surface, envelope);
      // A line typed in this page's own terminal is this console's command.
      if (from !== undefined && from === s.consoleScreen?.terminalId_get()) s.consoleModels_take([envelope]);
    },
    // The sampler's refreshed models: every DAG pane showing that feed
    // repaints in place; nothing pins, nothing reaches the transcript.
    ambient_receive: (envelope: WireEnvelope): void => {
      // A chime (timer, leave): noted in the console, and spoken.
      if (envelope.model?.kind === 'games.chime') {
        const chime = gamesChimeSchema.safeParse(envelope.model.data);
        if (chime.success) { s.terminal.line_note(`🔔 ${chime.data.text}`); voice_say({ text: chime.data.text }); }
        return;
      }
      // A task's end, or a joblet's (`[1]+ Done  pull …`), or a joblet
      // waiting on an answer: a line in the console, as a shell prints it.
      if (envelope.model?.kind === 'tasks.job' || envelope.model?.kind === 'joblet.waiting') {
        const text: string = envelope.rendered.trim();
        if (text !== '') s.terminal.line_note(text);
        // A step's task ending is what the script screen's seats wait on;
        // a pull's joblet ending gives every series its press queued an end.
        if (envelope.model.kind === 'tasks.job') { s.scriptScreen.task_ended(); s.vmController.task_ended(); s.pacsPanel.jobEnd_observe(envelope); }
        return;
      }
      if (envelope.model?.kind === 'fs.listing') {
        // A stale listing's refresh: every Files pane showing that path
        // swaps it in and drops its STALE readout.
        s.filesPanel.ambient_observe(envelope);
        for (const panel of s.panels.values('files')) panel.ambient_observe(envelope);
        return;
      }
      s.router.route('ambient', envelope);
    },
    stale_receive: (stale: boolean): void => { s.daemonStale = stale; s.buildWatch.stale_take(stale); },
    closing_receive: (cause: ClosingCause): void => { s.connection.closing_take(); s.restart.closing_take(cause); },
    watched_receive: (subject: string, state: WatchState): void => s.router.watched(subject, state),
    // Which listing the session's numbers count. Every listing's index
    // pills repaint from it, so the rows wearing a number are exactly the
    // rows `@N` reaches — on whichever pane happens to hold them.
    numbered_receive: (numbering: { id: number; source: string; rows: number; handles: Array<{ kind: string; ordinal: number; address: string }> }): void => {
      listingNumbering_set({ source: numbering.source, handles: numbering.handles });
    },
  };
}

/**
 * Refreshes every open file browser's listing after a filesystem mutation (`fs.rm`, `fs.mv`, `fs.cp`).
 *
 * @param s - The surface state subset.
 */
function fsMutationListings_refresh(
  s: Pick<SurfaceState, 'listing_refresh' | 'panels'>,
): void {
  for (const [paneId, panel] of s.panels.entries('files')) {
    const place: string | null = panel.path_current();
    if (place !== null) s.listing_refresh(paneId, place);
  }
}

/**
 * The handlers for every envelope seen and the connection lost, and every handler installed.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceObserve_wire(surface);
 * ```
 */
export function surfaceObserve_wire(s: Pick<SurfaceState, 'connection' | 'browser' | 'cohortModule' | 'cycler' | 'handlersAsk' | 'handlersLive' | 'handlersObserve' | 'handlersSession' | 'held' | 'listing_refresh' | 'mode_show' | 'panels' | 'router' | 'statusBar'>): void {
  // Every envelope seen, and the connection lost.
  s.handlersObserve = {
    envelope_observe: (envelope: WireEnvelope): void => {
      // The composition's routes take their models first (ChRIS: a DAG to
      // the focused DAG pane, an image intent to an image pane).
      const kind: string | undefined = envelope.model?.kind;
      if (!s.router.route('console', envelope)) {
        // A console listing reaches every browser bound to the cwd.
        for (const [paneId, panel] of s.panels.entries('files')) {
          if (s.browser.follows(paneId)) panel.envelope_observe(envelope);
        }
        s.router.observe('console', envelope);
        if (kind === 'fs.rm' || kind === 'fs.mv' || kind === 'fs.cp') {
          fsMutationListings_refresh(s);
        }
      }
      s.cohortModule.envelope_observe(envelope);
      s.cycler.envelope_observe(envelope);
    },
    close_handle: (): void => {
      s.statusBar.connection_show(false);
      cascade?.connection_show(false);
      s.mode_show('OFFLINE');
      s.connection.lost_take();
    },
  };
  s.held.client.handlers_install({ ...s.handlersLive, ...s.handlersAsk, ...s.handlersSession, ...s.handlersObserve });
}

/**
 * The files with unsaved edits now.
 *
 * @param s - The surface's panes.
 * @returns Their paths.
 */
function editsUnsaved_list(s: Pick<SurfaceState, 'panels'>): string[] {
  return [...s.panels.values('edit')].filter((pane) => pane.dirty_is()).map((pane) => pane.path_get() ?? '?');
}

/**
 * Takes what an attach says of the session and of what this page may do in it: the first attach's, and each restore's.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 * @param attach - The attach facts.
 */
function attachFacts_take(s: Pick<SurfaceState, 'backend' | 'buildWatch' | 'daemonStale' | 'elevationOffered' | 'manageTier' | 'restart' | 'statusBar'>, attach: AttachInfo): void {
  s.statusBar.attach_show(attach);
  // The door's answer, for the stratus takeovers: MANAGE is the daemon's `tasks` tier, fixed when the session was entered (D14).
  s.manageTier = s.backend === 'stratus' ? (attach.hostControl ?? []).includes('tasks') : null;
  s.elevationOffered = attach.elevation === true;
  // How the door raises: the person's password, or their YES at a local door (tug's).
  raiseBy_set(attach.elevationBy ?? 'password');
  s.statusBar.mode_show(s.manageTier);
  s.daemonStale = attach.stale === true;
  s.buildWatch.attach_take(attach);
  s.restart.attach_take(attach);
  s.statusBar.connection_show(true);
  cascade?.connection_show(true);
}

/**
 * The connection made again, in place: the attach's facts taken anew (a raise to MANAGE went with the old
 * connection), the console's terminal opened again, and what the page shows read again.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 * @param attach - The attach facts.
 */
function surfaceRestored_apply(s: Pick<SurfaceState, 'backend' | 'buildWatch' | 'client' | 'consoleScreen' | 'daemonStale' | 'elevationOffered' | 'launcherPanel' | 'layout' | 'listing_refresh' | 'manageTier' | 'mode_show' | 'panels' | 'restart' | 'scriptScreen' | 'statusBar' | 'tdController' | 'terminal' | 'vmController'>, attach: AttachInfo): void {
  const managed: boolean = s.manageTier === true;
  attachFacts_take(s, attach);
  s.mode_show('READY');
  s.consoleScreen?.terminal_reopen();
  s.terminal.line_note(`connection restored${managed && s.manageTier !== true ? '; MODE is READ again, and the next act that needs MANAGE asks for it' : ''}`);
  for (const screen of [s.tdController, s.vmController, s.scriptScreen]) screen.mode_refresh();
  s.tdController.clusters_reread();
  s.vmController.task_ended();
  s.scriptScreen.task_ended();
  fsMutationListings_refresh(s);
  if (s.layout.activePreset_get() === 'launcher') s.launcherPanel.render();
}

/**
 * The client bound and the attach's facts applied: claims, STOP, the status bar, the tier, the build, RESTART, ABOUT.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceAttach_apply(surface);
 * ```
 */
export function surfaceAttach_apply(s: Pick<SurfaceState, 'attached' | 'backend' | 'buildWatch' | 'chris' | 'client' | 'cohortModule' | 'connection' | 'consoleMode' | 'consoleScreen' | 'cycler' | 'daemonStale' | 'elevationOffered' | 'launcherPanel' | 'layout' | 'listing_refresh' | 'manageTier' | 'mode_show' | 'panels' | 'restart' | 'scriptScreen' | 'statusBar' | 'tdController' | 'terminal' | 'vmController'>): void {
  s.client = s.attached.client;
  // The language's subjects, the composition's included: a line in one typed
  // in any chell on the session is routed here (claims.ts on the daemon).
  s.client.claims_send(claims_list());
  consoleStop_wire(s.client, (): string | null => s.consoleScreen?.terminalId_get() ?? null);
  s.consoleMode = consoleMode_wire({
    client: s.client,
    terminal: s.terminal,
    offered: s.attached.attach.terminals === true,
    off: s.attached.attach.terminalsOff,
    screen_set: (screen: TerminalScreen | null): void => { s.consoleScreen = screen; },
  });

  attachFacts_take(s, s.attached.attach);
  s.connection = connection_wire(s.client, {
    session: s.attached.attach.session,
    restored_take: (attach: AttachInfo): void => { surfaceRestored_apply(s, attach); },
    unsaved_list: (): string[] => editsUnsaved_list(s),
    page_reload: (): void => { window.location.reload(); },
  });
  aboutFace_fill(s.attached.attach);

  // Seed the ambient cycler with the pipelines /bin lists (an unobserved read).
  if (s.chris) cyclerNames_seed(s.client, s.cycler);
  // The browser that follows the session shows the session's place from
  // the first moment: one silent, observed listing of the working
  // directory. (The seed above used to do this by accident, at /bin.)
  void s.client.line_execute('ls', { silent: true });
  // The launcher's blocks are what the session says it holds, so they are
  // asked for once the session can answer. The paint at boot puts the pane
  // on stage; this fills it.
  if (s.layout.activePreset_get() === 'launcher') s.launcherPanel.render();
  // The cohort the session was working on comes back with it. Quietly: the
  // band is not revealed, because restoring is not an act the operator
  // just took — the count on its button is how they learn it is there.
  // The block reads its own state from the first frame: an empty cohort is
  // the same block dimmed, not a lit one promising something it does not
  // hold. The restore below may fill it a moment later.
  cohortStage_install(s.cohortModule.stage);
  if (s.chris) {
    s.cohortModule.annunciate();
    void s.cohortModule.restore();
  }
}

/**
 * The session begun: the splash, the prompt, the greeting, and the console drawer's handle, lid and toggle.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceSession_begin(surface);
 * ```
 */
export function surfaceSession_begin(s: Pick<SurfaceState, 'argusHost' | 'backend' | 'buildWatch' | 'chris' | 'client' | 'consoleClosedSet' | 'consoleDrawer' | 'layout' | 'stratus' | 'terminal'>): void {
  // The splash is the composition's: ChRIS's brain, stratus's TD mark, or
  // the frame's own line; the tab's mark follows it.
  s.stratus = s.backend === 'stratus';
  s.terminal.splash_write(s.chris ? SPLASH_BRAIN : s.stratus ? SPLASH_TD : []);
  if (s.stratus) s.terminal.line_note('stratus · a session over the cloud substrate a Trusted Domain runs on: the tenancy under /net, the console, the frame');
  else if (!s.chris) s.terminal.line_note(`mise · a session over the ${s.backend} backend: its files, the console, the frame`);
  if (s.stratus) favicon_set(TD_FAVICON);
  else if (!s.chris) favicon_set(FRAME_FAVICON);
  s.terminal.prompt_draw();
  s.terminal.focus_take();
  // The greeting is the session's to give, beneath the brain; the build notes follow it.
  greeting_ask(s.client, s.terminal, SURFACE_NAME, s.buildWatch.release);

  s.consoleClosedSet = drawer_wire(
    element_require('drawer'),
    element_require('drawer-strip'),
    element_require('drawer-toggle'),
    s.terminal,
  );
  // The console joins the drawer grammar: its header is a handle, its
  // drawer carries only the verbs that apply (zoom via the shared
  // data-pane path; CLOSE retracts through the lid's own toggle).
  s.consoleDrawer = element_require('console-drawer');
  element_require('console-handle').addEventListener('click', (event: Event): void => {
    if (event.target instanceof Element && event.target.closest('button') !== null) {
      return;
    }
    s.consoleDrawer.hidden = !s.consoleDrawer.hidden;
    if (!s.consoleDrawer.hidden) {
      s.consoleDrawer.querySelector<HTMLButtonElement>('button')?.focus();
    }
    sound_play('audio3');
  });
  s.consoleDrawer.querySelector<HTMLElement>('.console-retract')?.addEventListener('click', (): void => {
    s.consoleDrawer.hidden = true;
    element_require('drawer-toggle').click();
  });
  consoleZoomSet_install(zoom_wire(s.terminal));
  // The console's frame answers a double click as every pane's does: zoom,
  // and again to restore.
  element_require('console-handle').addEventListener('dblclick', (event: Event): void => {
    if (event.target instanceof Element && event.target.closest('button') !== null) return;
    window.getSelection()?.removeAllRanges();
    consoleZoom_toggle();
  });
  // The lid closes the console wherever it stands: a zoomed console's
  // height is the zoom's, so the lid first gives the stage back, then its
  // own press closes (CLOSE in the drawer rides this too).
  element_require('drawer-toggle').addEventListener('click', (): void => {
    if (document.body.dataset['zoom'] === 'console') consoleZoom_set(null);
  }, { capture: true });
  // A ChRIS session that begins at the dashboard begins with it alone on the
  // screen. A frame-alone session (stratus, null) begins with the dashboard
  // on stage inside the whole frame: its daemon serves on a fresh port each
  // start, so its browser storage is always a first visit, and a header and
  // console hidden behind a zoom on every start hide the identity and the
  // prompt the session is for. The DASHBOARD gutter still zooms it.
  if (s.layout.activePreset_get() === 'launcher' && s.chris) consoleZoom_set('launcher');
  panelSounds_wire();
  window.addEventListener('resize', (): void => s.terminal.size_fit());
  // SHARE VIEW: the stage as lines a colleague can replay (app/shareView.ts).
  // Assigned, not added: a second attach must not stand two sheets.
  element_require('share-pill').onclick = (): void => { shareSheet_open(viewScript_compose(s.argusHost.desktop_serialize())); };
}

/**
 * A link the page was opened at: a shared view replayed, or a place landed on.
 *
 * @param s - What the surface holds, of which this part reads and writes only the named members.
 *
 * @example
 * ```ts
 * surfaceLinks_land(surface);
 * ```
 */
export function surfaceLinks_land(s: Pick<SurfaceState, 'argusHost' | 'dagPanel' | 'dir_open' | 'landing' | 'runs_show' | 'stratus' | 'terminal' | 'viewed' | 'vmController'>): void {
  // A stratus session entered at `?land=domains` (tug's door, docs/tug.adoc) opens on the operator's view: TRUSTED DOMAINS.
  if (s.stratus && landing_isDomains(window.location.search)) void s.vmController.open('');
  // A link (`url` in chell, LINK on a graph) lands where it points, once:
  // a feed or node in RUNS, anything else in FILES. The fragment is then
  // dropped, so a reload does not land again.
  // A view link offers a colleague's view: its lines are shown and asked
  // about before anything runs (console/argusLang.ts viewScript_run).
  s.viewed = viewLink_parse(window.location.hash);
  if (s.viewed !== null) {
    history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    void viewScript_run(s.argusHost, s.viewed, 'a link').then((said: string): void => s.terminal.line_note(`view: ${said.split('\n').slice(-1)[0] ?? ''}`));
  }
  s.landing = s.viewed !== null ? null : linkLanding_parse(window.location.hash);
  if (s.landing !== null) {
    history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    if (s.landing.kind === 'runs') {
      s.runs_show();
      s.dagPanel.target_jumpTo(s.landing.target);
    } else {
      s.dir_open(s.landing.path);
    }
  }
}
