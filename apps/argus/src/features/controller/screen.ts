/**
 * @file The TD controller: the screen `cluster` takes over in a stratus
 * session, drawn from what the session says of its clusters and answering it
 * only with lines (docs/stratus.adoc, D13 and D14).
 *
 * Trek's layout under ARGUS's theme: the upper gutter carries the backend's
 * block and a pill per cluster with NEW; the header the cluster's condition,
 * where it is, what it costs, where its build stands and what changed since
 * the last command; the lower gutter the views, OVERVIEW, SIZE, BUILD,
 * CLUSTER, CHRIS and TEARDOWN, and LEAVE. The route map heads every view:
 * where the domain stands from its sizes to an open ChRIS, and what comes next. A view changes the body; a control
 * sends a session line, which the log shows as typed, and a prompt at the
 * foot takes any line. The engine's questions stand on a strip over the
 * log, answered by a pill or a typed word, never skipped. Orange means money
 * runs; red means destroying.
 *
 * Pure of the wire: the host hands in the session's answers and events and
 * runs the lines the screen sends.
 *
 * @module
 */
import { ACTIVITY_REREAD_MS, AnsiPlainStream, clusterConditionWord_render, wallClock_text, type ClusterSpecModel, type ClusterSummary, type PromptKind } from '@fnndsc/menu';

import { TdBuildRun } from './build.js';
import { chrisJob_id, TdChris } from './chris.js';
import type { TdFace } from './face.js';
import { type ControllerHooks, NEW_KEY, type TdReceipt, type TdParts } from './hooks.js';
import { TdRouteMap } from './map.js';
import { classBadge_render, conditionWhy_derive, CONTROLLER_VIEWS, duration_text, HOURS_PER_MONTH, LINES, money_text, planWords_render, readingSaid_derive, since_build, sizeCost_compute, sizeFit_compute, stepsDone_count, summary_merge, zoneShort_format, type ClusterHeard, type ControllerView, type ReadingSaid, type SinceRow, type ZoneFitLook } from './model.js';
import { chrisOn_get, runningSaid_render } from './route.js';
import { TdSections, unbilled_is, unbuilt_is } from './sections.js';
import { TdSizing } from './size.js';
import { TdTeardown } from './teardown.js';
import { TdUsers } from './users.js';
import { aliveClock_subscribe, aliveHeard_get, aliveHeard_mark } from '../../lcars/alive.js';
import type { LineRefusal } from '../script/hooks.js';
import { ASK_UNNAMED, askEffect_derive, askForm_derive, type AskAbout, type AskEffect } from '../script/model.js';
import { el } from '../takeover/el.js';
import { modeAway_show, takeoverFrame_build, type TakeoverFrame, type TakeoverView } from '../takeover/frame.js';
import { raiseBar_make } from '../takeover/raise.js';
import { seatList_draw } from '../takeover/seatList.js';
import { empty_make, headSection_make, readingNote_make, section_make } from '../takeover/sections.js';
import { modeReadout_make, READ_ASKS, READ_HELD, readHold_derive, type ReadHold } from '../takeover/tier.js';

/** A question the engine put, standing on the strip. */
interface OpenAsk {
  message: string;
  kind: PromptKind;
  /** What the question is for and about: its purpose colours the strip and names the name typed back. */
  about: AskAbout;
  answer: (value: string | null) => void;
}

/** How many log lines are kept. */
const LOG_LIMIT: number = 400;

/** The header's figures (time in the running step, the cost so far) are drawn again this often. */
const HEADER_REDRAW_MS: number = 15_000;

/** A followed task the record says has ended, and whose line has not come back, is stopped following after this long: its end is drawn, never held. */
const FOLLOW_END_GRACE_MS: number = 5_000;

/** The view names as the gutter says them. */
const VIEW_LABELS: Readonly<Record<ControllerView, string>> = { overview: 'OVERVIEW', size: 'SIZE', build: 'PROGRESS', cluster: 'CLUSTER', chris: 'CHRIS', teardown: 'TEARDOWN' };

/** The TD controller over a stratus session. */
export class TdController {
  /** What the controller's owners read of it and do on it: see face.ts. Built before them. */
  private readonly face: TdFace = TdController.face_make(this);
  /** SIZE: the spec on the levers, and what it is sized against. */
  private readonly sizing: TdSizing = new TdSizing(this.face);
  /** TEARDOWN. */
  private readonly teardown: TdTeardown = new TdTeardown(this.face);
  /** OVERVIEW, CLUSTER and CHRIS. */
  private readonly sections: TdSections = new TdSections(this.face);
  /** BUILD: its steps, the task running and KILL, its log. */
  private readonly buildRun: TdBuildRun = new TdBuildRun(this.face);
  /** CHRIS: the settings of a first deploy, and the ChRIS once there is one. */
  private readonly chris: TdChris = new TdChris(this.face);
  private readonly users: TdUsers = new TdUsers(this.face);
  /** The route map at the head of every view, and what comes next. */
  private readonly map: TdRouteMap = new TdRouteMap(this.face);

  /**
   * The face the controller's owners reach it through: each read a getter
   * over the controller's field as it stands, each act its own method on it.
   *
   * @param screen - The controller.
   * @returns Its face.
   */
  private static face_make(screen: TdController): TdFace {
    return {
      get buildRun(): TdFace['buildRun'] { return screen.buildRun; },
      get busy(): TdFace['busy'] { return screen.busy; },
      get chris(): TdFace['chris'] { return screen.chris; },
      cluster_get: (): ClusterSummary | null => screen.cluster_get(),
      get clusters(): TdFace['clusters'] { return screen.clusters; },
      get current(): TdFace['current'] { return screen.current; },
      set current(value: TdFace['current']) { screen.current = value; },
      following_is: (name: string): boolean => screen.following_is(name),
      heard_get: (cluster: ClusterSummary): ClusterHeard => screen.heard_get(cluster),
      header_draw: (): void => { screen.header_draw(); },
      hold_derive: (...lines: string[]): ReadHold => screen.hold_derive(...lines),
      raise_take: (line: string): Promise<boolean> => screen.raise_take(line),
      get hooks(): TdFace['hooks'] { return screen.hooks; },
      linePill_make: (...args: Parameters<TdFace['linePill_make']>): HTMLButtonElement => screen.linePill_make(...args),
      costRows_get: (cluster: ClusterSummary): Array<[string, string]> => screen.costRows_get(cluster),
      get map(): TdFace['map'] { return screen.map; },
      note_add: (text: string): void => { screen.note_add(text); },
      line_send: (line: string): Promise<void> => screen.line_send(line),
      names_get: (): string[] => screen.names_get(),
      get parts(): TdFace['parts'] { return screen.parts; },
      get planned(): TdFace['planned'] { return screen.planned; },
      runRefusal_get: (cluster: ClusterSummary): string | null => screen.runRefusal_get(cluster),
      screen_draw: (): void => { screen.draw(); },
      get spent(): TdFace['spent'] { return screen.spent; },
      get stepLog(): TdFace['stepLog'] { return screen.stepLog; },
      get stepLogLine(): TdFace['stepLogLine'] { return screen.stepLogLine; },
      get teardown(): TdFace['teardown'] { return screen.teardown; },
      get users(): TdFace['users'] { return screen.users; },
      get view(): TdFace['view'] { return screen.view; },
      set view(value: TdFace['view']) { screen.view = value; },
      view_show: (view: ControllerView): void => { screen.view_show(view); },
    };
  }

  /** The screen's root, appended to the body by the host while the controller is up. */
  public readonly root: HTMLElement;
  /** The ARGUS frame the controller is drawn in. */
  private readonly frame: TakeoverFrame;
  private readonly clusters: Map<string, ClusterSummary> = new Map();
  private current: string = NEW_KEY;
  private view: ControllerView = 'overview';
  /** The cluster as it stood when the last command was sent, for SINCE LAST COMMAND. */
  private before: ClusterSummary | null = null;
  private since: SinceRow[] = [{ label: '', text: 'FIRST READ' }];
  /** The line whose clusters are being read again, while the read runs; the header and the seat say so. */
  private reading: string | null = null;
  /** Opened, and the clusters not read yet: the seat is that read until they arrive or one is chosen. */
  private opening: boolean = true;
  private busy: string | null = null;
  /** The last line the session refused, in the view it was pressed in, with when and why; kept until that view sends again. */
  private refusal: LineRefusal | null = null;
  /** What the line in flight has printed, for the refusal's why. */
  private busyOut: string[] = [];
  /** The last PLAN's answer, with when: its receipt stands in the panel, not only in the log. */
  private planned: TdReceipt | null = null;
  /** The last SPEND's answer, with when: a read whose answer stands in the panel, not only in the log. */
  private spent: TdReceipt | null = null;
  /** Whether the operator answered no to the line in flight's question: its stop is a choice, said as declined. */
  private busyDeclined: boolean = false;
  private ask: OpenAsk | null = null;
  private partial: string = '';
  /** The running line's output read as one stream: an escape cut across two chunks is read whole, never as words. */
  private readonly plain: AnsiPlainStream = new AnsiPlainStream();
  /** The lines of the build or plan running, for BUILD's log. */
  private stepLog: string[] = [];
  private stepLogLine: string | null = null;
  private readonly parts: TdParts;
  /** What stops the controller's logic on the page clock. */
  private clockStop: (() => void) | null = null;
  /** When the header was last drawn by the clock. */
  private headerDrawnAt: number = 0;
  /** Whether a read the clock asked for is under way. */
  private inFlightReading: boolean = false;
  /** Whether the task the line on the lane follows was seen running since the line was sent. */
  private followSawRunning: boolean = false;
  /** When the followed task was first read as ended while its line still holds the lane, or null. */
  private followEndedAt: number | null = null;

  /**
   * Builds the controller.
   *
   * @param hooks - The host's verbs.
   */
  constructor(private readonly hooks: ControllerHooks) {
    // The frame is ARGUS's own (features/takeover/frame.ts): the controller
    // fills its seat with the clusters' pills, its face with the readouts, its
    // stage with the views and its log with the session's lines.
    this.frame = takeoverFrame_build({
      id: 'td-controller',
      className: 'td-controller',
      brand: { name: 'STRATUS', sub: 'TD CONTROLLER · OCI', mark: true },
      banner: 'STRATUS • TD CONTROLLER',
      views: CONTROLLER_VIEWS.map((view: ControllerView): TakeoverView => ({ key: view, label: VIEW_LABELS[view], destroy: view === 'teardown' })),
      leave: { label: 'LEAVE' },
      actions: true,
      stage: { title: 'NEW TRUSTED DOMAIN', note: VIEW_LABELS['size'] },
      log: { title: 'TRUSTED DOMAIN LOG', note: 'THE SESSION\'S LINES · TYPE BELOW', drawer: true },
      labels: { views: 'Views', log: 'Cluster log' },
    }, (key: string): void => {
      const view: ControllerView | undefined = CONTROLLER_VIEWS.find((each: ControllerView): boolean => each === key);
      if (view === undefined) return;
      this.hooks.voice.pill(VIEW_LABELS[view]);
      this.view_show(view);
    }, (): void => { this.hooks.voice.pill('LEAVE'); this.hooks.leave(); });
    this.frame.leave.classList.add('tdc-leave');
    this.root = this.frame.root;
    this.root.setAttribute('role', 'application');
    this.root.setAttribute('aria-label', 'TD controller');

    const pills: HTMLElement = this.frame.seat;
    pills.setAttribute('aria-label', 'Clusters');
    const header: HTMLElement = el('header', 'tdc-header');
    this.frame.face.append(header);
    const views: Map<ControllerView, HTMLButtonElement> = new Map();
    for (const view of CONTROLLER_VIEWS) {
      const button: HTMLButtonElement | undefined = this.frame.views.get(view);
      if (button === undefined) continue;
      button.classList.add('tdc-view', `tdc-view-${view}`);
      views.set(view, button);
    }

    const body: HTMLElement = el('div', 'tdc-body');
    this.frame.body.append(body);
    const strip: HTMLElement = el('section', 'tdc-strip');
    strip.setAttribute('aria-label', 'Stratus asks');
    strip.hidden = true;
    const dock: HTMLElement = el('div', 'tdc-dock');
    this.frame.aside.append(dock, strip);

    const foot: HTMLElement = el('section', 'tdc-foot');
    const log: HTMLElement = el('div', 'tdc-log');
    log.setAttribute('aria-live', 'polite');
    const line: HTMLElement = el('div', 'tdc-prompt');
    const promptLabel: HTMLElement = el('label', 'tdc-prompt-label', 'stratus ›');
    const input: HTMLInputElement = el('input', 'tdc-prompt-input');
    input.id = 'tdc-prompt-input';
    promptLabel.setAttribute('for', input.id);
    input.placeholder = 'any command · cluster plan · ls clusters/ · spend';
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.addEventListener('keydown', (event: KeyboardEvent): void => {
      if (event.key !== 'Enter') return;
      const typed: string = input.value.trim();
      if (typed === '') return;
      input.value = '';
      void this.line_send(typed);
    });
    line.append(promptLabel, input);
    const logColumn: HTMLElement = el('div', 'tdc-log-column');
    logColumn.append(log, line);
    foot.append(logColumn);
    this.frame.log.append(foot);
    this.parts = { pills, header, views, body, dock, strip, log, input, promptLabel };
    // The page's one clock moves every mark (the step in flight's clock, its stale turn); the controller only
    // redraws its header's figures on it, and reads its running cluster again.
    this.clockStop = aliveClock_subscribe((now: number): void => { this.inFlight_tick(now); });
    this.draw();
  }

  /**
   * On the page clock's tick, while a task runs: the header's figures move every so often, and while nothing
   * follows the task, the clusters are read again each minute, so what is drawn is a read, not remembered.
   *
   * @param now - The time now, epoch milliseconds.
   */
  private inFlight_tick(now: number): void {
    const cluster: ClusterSummary | null = this.cluster_get();
    if (cluster === null) return;
    this.followEnd_check(cluster, now);
    // A ChRIS being deployed is a task of its own, which the cluster's `running` does not name.
    if (cluster.running == null && chrisOn_get(cluster)?.condition !== 'DEPLOYING') return;
    if (now - this.headerDrawnAt >= HEADER_REDRAW_MS) { this.headerDrawnAt = now; this.header_draw(); }
    // Followed or not: a task not heard for a minute is read again, so a follow that has gone quiet is checked, not trusted.
    const quiet: boolean = this.reading === null && !this.inFlightReading;
    if (quiet && now - aliveHeard_get(cluster.name) >= ACTIVITY_REREAD_MS) {
      this.inFlightReading = true;
      void this.hooks.refresh().finally((): void => { this.inFlightReading = false; });
    }
  }

  /**
   * The followed task's end, drawn: when the record says the task the line follows has ended (done, killed or
   * failed) and the line has not come back, the follow is stopped after a short grace, so the line returns, the
   * clusters are read again and the end is drawn; the task itself has already ended.
   *
   * @param cluster - The cluster on the screen.
   * @param now - The time now, epoch milliseconds.
   */
  private followEnd_check(cluster: ClusterSummary, now: number): void {
    const running: boolean = cluster.running !== null && cluster.running !== undefined;
    if (!this.following_is(cluster.name)) { this.followEndedAt = null; return; }
    if (running) { this.followSawRunning = true; this.followEndedAt = null; return; }
    if (!this.followSawRunning) return;
    this.followEndedAt ??= now;
    if (now - this.followEndedAt < FOLLOW_END_GRACE_MS) return;
    this.followEndedAt = null;
    this.followSawRunning = false;
    this.log_add(`${cluster.name}: its task has ended; stopped following it`, 'note');
    this.hooks.stop();
  }

  /**
   * When a cluster was last heard, and whether its task is followed from here: what its activities go stale by.
   *
   * @param cluster - The cluster.
   * @returns What was heard.
   */
  private heard_get(cluster: ClusterSummary): ClusterHeard {
    return { heardAt: aliveHeard_get(cluster.name), followed: this.following_is(cluster.name) };
  }

  /**
   * Brings back what a press sent away, one layer at a time: the gutter first, then the head; true when something
   * came back (Esc restores before it leaves).
   */
  public frame_restore(): boolean {
    return this.frame.gutter_restore() || this.frame.header_restore();
  }

  /** Stops the controller's clock; the host calls it on leaving. */
  public dispose(): void {
    this.clockStop?.();
    this.clockStop = null;
    this.ask?.answer(null);
    this.ask = null;
  }

  /**
   * The clusters as `cluster status` read them: every cluster replaced, the
   * chosen one kept (or the first when it is gone).
   *
   * @param clusters - The clusters.
   */
  /** The door's answer changed (the session was raised): drawn again with it. */
  public mode_refresh(): void {
    this.draw();
  }

  public clusters_take(clusters: ReadonlyArray<ClusterSummary>): void {
    const was: ClusterSummary | null = this.cluster_get();
    this.opening = false;
    this.clusters.clear();
    for (const cluster of clusters) { this.clusters.set(cluster.name, cluster); aliveHeard_mark(cluster.name); }
    // A cluster torn down from here drops out of the read once nothing of it is left: its seat keeps it, GONE, so the
    // word that ended the task stands until another cluster is chosen or the controller is left.
    if (was !== null && was.condition === 'GONE' && !this.clusters.has(was.name)) this.clusters.set(was.name, was);
    if (this.current !== NEW_KEY && !this.clusters.has(this.current)) this.current = clusters[0]?.name ?? NEW_KEY;
    this.cues_play(was, this.cluster_get());
    this.draw();
  }

  /**
   * A cluster a build showed: merged over what was read.
   *
   * @param shown - The event's summary.
   */
  public cluster_take(shown: ClusterSummary): void {
    const was: ClusterSummary | undefined = this.clusters.get(shown.name);
    this.clusters.set(shown.name, summary_merge(was, shown));
    aliveHeard_mark(shown.name);
    if (shown.name === this.current) this.cues_play(was ?? null, this.cluster_get());
    this.draw();
  }

  /**
   * Opens on a cluster: its name, or the first (NEW when there are none); on NEW when asked, as TYPE's OPENSHIFT does.
   *
   * @param name - The cluster, or `''` for the first.
   * @param onNew - Whether it opens on NEW whatever clusters there are.
   */
  public cluster_choose(name: string, onNew: boolean = false): void {
    this.opening = false;
    this.current = onNew ? NEW_KEY : name !== '' && this.clusters.has(name) ? name : this.clusters.keys().next().value ?? NEW_KEY;
    // NEW opens on SIZE, which needs what a cluster is sized against: ask for it here, as a press on SIZE does.
    if (this.current === NEW_KEY) { this.view = 'size'; void this.sizing.size_need(); }
    this.draw();
  }

  /** The cluster on the screen, or null on NEW. */
  public cluster_get(): ClusterSummary | null {
    return this.clusters.get(this.current) ?? null;
  }

  /** The view on the screen. */
  public view_get(): ControllerView {
    return this.view;
  }

  /** The names of the clusters drawn. */
  public names_get(): string[] {
    return [...this.clusters.keys()];
  }

  /**
   * Output from the running line: the log, and BUILD's log while a build or plan runs.
   *
   * @param chunk - The text.
   */
  public output_take(chunk: string): void {
    const text: string = this.partial + this.plain.chunk_push(chunk).replace(/\r/g, '');
    const lines: string[] = text.split('\n');
    this.partial = lines.pop() ?? '';
    for (const one of lines) this.log_add(one, 'out');
    // Output from a followed task is word of it: its marks stay fresh between reads.
    const cluster: ClusterSummary | null = this.cluster_get();
    if (cluster !== null && this.following_is(cluster.name)) aliveHeard_mark(cluster.name);
  }

  /**
   * The engine asks: the strip stands until it is answered.
   *
   * @param message - The question.
   * @param kind - What answers it.
   * @param about - What the question is for and about, as the session sent it; nothing known when the host does not say.
   * @returns The answer, or null when abandoned.
   */
  public ask_take(message: string, kind: PromptKind, about: AskAbout = ASK_UNNAMED): Promise<string | null> {
    this.ask?.answer(null);
    this.hooks.voice.cue('hail');
    return new Promise((resolve: (value: string | null) => void): void => {
      this.ask = { message, kind, about, answer: (value: string | null): void => { this.ask = null; this.strip_draw(); resolve(value); } };
      this.log_add(message, 'ask');
      this.strip_draw();
    });
  }

  /** Whether a question stands on the strip. */
  public asking_is(): boolean {
    return this.ask !== null;
  }

  /**
   * Writes a note into the domain log, for a part that says what it did beside a line.
   *
   * @param text - The note.
   *
   * @example
   * screen.note_add('kill blt-build: sent beside the follow');
   */
  public note_add(text: string): void {
    this.log_add(text, 'note');
  }

  /**
   * Sends a line: shown in the log as typed, run by the host, and the
   * cluster remembered as it stood, for SINCE LAST COMMAND.
   *
   * @param line - The line.
   */
  public async line_send(line: string): Promise<void> {
    if (this.busy !== null) {
      this.log_add(`busy with: ${this.busy} (STOP FOLLOWING frees the prompt; the task keeps running)`, 'note');
      return;
    }
    this.before = this.cluster_get();
    // A build or teardown sent again moves past a kill: its receipt goes.
    if (/^(cluster (build|teardown)|play) /.test(line)) this.buildRun.killed_forget();
    this.busy = line;
    this.followSawRunning = false;
    this.followEndedAt = null;
    this.busyOut = [];
    this.busyDeclined = false;
    const seat: string = this.view;
    if (this.refusal?.view === seat) this.refusal = null;
    this.log_add(`stratus> ${line}`, 'sent');
    if (/^(cluster (build|plan|teardown)|play|wait|chris deploy) /.test(line)) { this.stepLog = []; this.stepLogLine = line; }
    this.draw();
    try {
      const taken: boolean | void = await this.hooks.run(line);
      const spending: RegExpExecArray | null = /^spend (\S+)/.exec(line);
      if (spending !== null) this.spent = { cluster: spending[1] as string, at: new Date().toISOString(), said: this.busyOut.filter((one: string): boolean => one.trim() !== '').slice(0, 12) };
      const planning: RegExpExecArray | null = /^cluster plan (\S+)/.exec(line);
      if (planning !== null) this.planned = { cluster: planning[1] as string, at: new Date().toISOString(), said: this.busyOut.filter((one: string): boolean => one.trim() !== '').slice(-8) };
      this.partial += this.plain.stream_end().replace(/\r/g, '');
      if (this.partial !== '') { this.log_add(this.partial, 'out'); this.partial = ''; }
      // A refusal is said in the view its control stands in, with why, until that view sends again (a-change-is-a-loop, clauses 5 and 6).
      this.refusal_take(line, seat, taken === false);
      // The line is answered; the clusters are read again before the seat changes, and the wait is said, not hidden.
      this.reading = line;
      this.log_add('reading the clusters again (searching the tenancy takes a few seconds)', 'note');
      this.draw();
      await this.hooks.refresh();
    } finally {
      this.partial += this.plain.stream_end().replace(/\r/g, '');
      if (this.partial !== '') { this.log_add(this.partial, 'out'); this.partial = ''; }
      this.busy = null;
      this.reading = null;
      this.users.line_ended(line);
      const now: ClusterSummary | null = this.cluster_get();
      if (now !== null) this.since = since_build(this.before, now);
      this.draw();
    }
  }

  /**
   * Keeps why a line was refused, for the view it was sent from; one that failed is said on a shut log's strip too.
   *
   * @param line - The line.
   * @param seat - The view it was sent from.
   * @param failed - Whether it failed.
   */
  private refusal_take(line: string, seat: string, failed: boolean): void {
    if (failed) this.frame.logDrawer?.failure_mark();
    if (!failed && !this.busyDeclined) return;
    this.refusal = { view: seat, line, at: new Date().toISOString(), declined: this.busyDeclined, why: this.busyOut.filter((one: string): boolean => one.trim() !== '').slice(-2).join(' ') || 'the session refused it' };
  }

  /** Whether the clusters are being read again after a line. */
  public reading_is(): boolean {
    return this.reading !== null;
  }

  /**
   * After a line's read: SINCE LAST COMMAND against the cluster as it stood when the line was sent.
   */
  public since_refresh(): void {
    const now: ClusterSummary | null = this.cluster_get();
    if (now !== null) this.since = since_build(this.before?.name === now.name ? this.before : null, now);
    this.header_draw();
  }

  /** The tab title while the controller is up: the condition and the cluster (`ASKING · quay`). */
  public title_get(): string {
    const cluster: ClusterSummary | null = this.cluster_get();
    return cluster === null ? 'SIZING · NEW TRUSTED DOMAIN' : `${cluster.condition === undefined ? 'READING' : clusterConditionWord_render(cluster.condition)} · ${cluster.name}`;
  }

  /**
   * Shows a view.
   *
   * @param view - The view.
   */
  public view_show(view: ControllerView): void {
    this.view = view;
    if (view === 'size') void this.sizing.size_need();
    this.draw();
  }

  // ---------------------------------------------------------------- drawing

  private draw(): void {
    this.pills_draw();
    this.frame.view_mark(this.view);
    for (const [view, button] of this.parts.views) button.classList.toggle('tdc-view-on', view === this.view);
    this.frame.stageTitle.textContent = this.current === NEW_KEY ? 'NEW TRUSTED DOMAIN' : this.current.toUpperCase();
    this.frame.stageNote.textContent = VIEW_LABELS[this.view];
    this.body_draw();
    // After the body: the header and the actions read what the body's levers synced.
    this.header_draw();
    this.strip_draw();
    this.parts.promptLabel.textContent = this.current === NEW_KEY ? 'stratus ›' : `stratus ~/${this.current} ›`;
    this.parts.input.disabled = this.busy !== null;
    this.root.dataset['busy'] = this.busy === null ? 'no' : 'yes';
    document.title = this.title_get();
  }

  private pills_draw(): void {
    seatList_draw(this.parts.pills, [...this.clusters.keys()].map((name: string): HTMLElement => this.pill_make(name)), this.pill_make(NEW_KEY));
  }

  /**
   * One cluster's pill, or + NEW.
   *
   * @param name - The cluster, or `NEW_KEY`.
   * @returns The pill.
   */
  private pill_make(name: string): HTMLButtonElement {
    const cluster: ClusterSummary | undefined = this.clusters.get(name);
    const pill: HTMLButtonElement = el('button', 'tdc-cluster takeover-seat-pill', name === NEW_KEY ? '+ NEW' : name.toUpperCase());
    pill.type = 'button';
    pill.dataset['condition'] = cluster?.condition ?? 'SIZING';
    if (cluster?.billing === true) pill.classList.add('tdc-billing');
    pill.setAttribute('aria-current', name === this.current ? 'true' : 'false');
    pill.addEventListener('click', (): void => {
      this.hooks.voice.pill(pill.textContent ?? '');
      if (name === NEW_KEY) { this.current = NEW_KEY; this.view_show('size'); return; }
      // A cluster's pill sends its line, as typing it would.
      this.current = name;
      if (this.view === 'size' && this.sizing.levers !== null) this.sizing.levers_forget();
      void this.line_send(LINES.status(name));
    });
    return pill;
  }

  /**
   * Draws the header (supplemental: condition, mode, where, cost, build, since) and, with it, the view's action row.
   */
  private header_draw(): void {
    // The action row moves with every header draw: a lever moved, a clock ticked, a line answered.
    this.actions_draw();
    const header: HTMLElement = this.parts.header;
    header.replaceChildren();
    const cluster: ClusterSummary | null = this.cluster_get();
    header.append(this.condition_make(cluster), ...(cluster === null ? this.newHead_make() : this.clusterHead_make(cluster)));
  }

  /**
   * The header's sections on + NEW: the name and where it goes, its cost as sized, its fit, and nothing saved yet.
   *
   * @returns The sections.
   */
  private newHead_make(): HTMLElement[] {
    const address: string = this.sizing.size === null ? '…' : this.sizing.zone === null ? 'NO ZONE · CHOOSE ONE ON SIZE' : `${this.sizing.newName || '<name>'}.${this.sizing.zone}`;
    return [
      headSection_make('TRUSTED DOMAIN', [['NAME', this.sizing.newName === '' ? '[SET ON SIZE]' : this.sizing.newName], ['REGION', this.sizing.size?.region ?? '…'], ['ADDRESS', address]]),
      headSection_make('COST · AS SIZED', this.sizedCost_rows()),
      headSection_make('FIT', this.fit_rows()),
      this.since_make('SINCE LAST CHANGE', [{ label: '', text: 'NOTHING SAVED YET' }]),
    ];
  }

  /**
   * The header's sections for a cluster: where it is, its cost, its build, and what moved since the last command.
   *
   * @param cluster - The cluster.
   * @returns The sections.
   */
  private clusterHead_make(cluster: ClusterSummary): HTMLElement[] {
    const tenancy: string = cluster.path.match(/^\/net\/[^/]+\/([^/]+)\//)?.[1] ?? '?';
    return [
      headSection_make('TRUSTED DOMAIN', [['TENANCY', tenancy], ['REGION', cluster.region ?? '?'], ['ADDRESS', cluster.cluster ?? (cluster.origin === 'found' ? 'NO ZONE KNOWN' : '?')]]),
      // On a torn-down cluster's SIZE, COST is what the spec on the levers would bill, as on + NEW, never the old cluster's.
      this.view === 'size' && (cluster.condition === 'GONE' || unbuilt_is(cluster)) ? headSection_make('COST · AS SIZED', this.sizedCost_rows()) : headSection_make('COST', this.cost_rows(cluster), cluster.billing === true ? 0 : -1),
      headSection_make('BUILD', this.build_rows(cluster)),
      this.since_make('SINCE LAST COMMAND', this.since),
    ];
  }

  private condition_make(cluster: ClusterSummary | null): HTMLElement {
    const section: HTMLElement = el('section', 'tdc-head-condition');
    section.setAttribute('aria-label', 'Condition');
    const pill: HTMLElement = el('div', 'tdc-condition');
    const condition: string = cluster?.condition ?? 'SIZING';
    pill.dataset['condition'] = condition;
    pill.append(el('span', 'tdc-condition-label', 'CONDITION'), el('span', 'tdc-condition-name', cluster?.condition === undefined ? condition : clusterConditionWord_render(cluster.condition)));
    const why = cluster === null ? { text: 'NOTHING BUILT · NOTHING BILLED', billing: false } : conditionWhy_derive(cluster);
    const whyLine: HTMLElement = el('div', `tdc-condition-why${why.billing ? ' tdc-bill' : ''}`, why.text);
    const chips: HTMLElement = el('div', 'tdc-chips');
    if (cluster !== null) {
      const steps = stepsDone_count(cluster);
      // Torn down, the build's count is history: what was done is gone, never drawn as standing (a-change-is-a-loop, clause 1c).
      const counted: string = cluster.condition === 'GONE' ? `WAS ${steps.done} OF ${steps.total} DONE · ALL REMOVED` : `${steps.done} OF ${steps.total} DONE`;
      const badge: string | null = classBadge_render(cluster);
      chips.append(el('span', 'tdc-chip', `${counted}${cluster.origin === 'found' ? ' · FROM THE CLOUD' : ''}`), ...(badge === null ? [] : [el('span', 'tdc-chip tdc-chip-class', badge)]));
      // A found cluster with nothing left of it has nothing a lock would keep.
      if (!(cluster.origin === 'found' && cluster.condition === 'GONE')) chips.append(this.lock_make(cluster));
    } else {
      chips.append(el('span', 'tdc-chip', 'NO SPEC YET'));
    }
    const mode: HTMLElement | null = modeReadout_make(this.hooks.manage_is(), this.hooks.elevate_ask !== null);
    // The head rolled away takes MODE and the actions with it: the frame wears its own at the top while it is away, so they are always in view.
    modeAway_show(this.frame, this.hooks.manage_is(), this.hooks.elevate_ask !== null);
    section.append(pill, whyLine, chips, ...(mode === null ? [] : [mode]));
    return section;
  }

  /**
   * Fills the view's action row under the strip, always in view and never in the header: the view's actions, then on
   * OVERVIEW the read REFRESH COST, which reads the cost the body shows.
   */
  private actions_draw(): void {
    const cluster: ClusterSummary | null = this.cluster_get();
    // A torn-down cluster has no cost to read again: what a rebuild costs is SIZE's.
    const reads: HTMLElement[] = this.view !== 'overview' || cluster === null ? []
      // Only what bills has a bill to read again; a spec torn down or not yet built is priced by the region's list.
      // loop: td-spend
      : cluster.billing === true ? [this.linePill_make('REFRESH COST', LINES.spend(cluster.name), 'quiet')]
        : cluster.spec != null && (cluster.condition === 'GONE' || unbilled_is(cluster)) ? [this.sizing.pricesPill_make()] : [];
    this.frame.actions.replaceChildren(...reads, ...this.actions_make(cluster));
  }

  /**
   * The view's committing actions, for the action row: BUILD and RESET on SIZE, BUILD AGAIN on a torn-down
   * cluster's OVERVIEW, PLAN, VERIFY and BUILD on a standing one's.
   *
   * @param cluster - The cluster shown, or null on + NEW.
   * @returns The pills, none when the view has none.
   */
  private actions_make(cluster: ClusterSummary | null): HTMLElement[] {
    if (this.view === 'size') return this.sizing.actions_make();
    if (this.view === 'overview' && cluster !== null) return this.sections.overviewActions_make(cluster);
    return [];
  }

  private lock_make(cluster: ClusterSummary): HTMLElement {
    const on: boolean = cluster.protected !== false;
    const chip: HTMLElement = el('span', `tdc-chip tdc-lock${on ? ' tdc-lock-on' : ' tdc-lock-off'}`);
    chip.append(this.lockIcon_make(on), document.createTextNode(on ? 'PROTECTED' : 'UNPROTECTED'));
    chip.title = on ? `teardown is blocked until you run: cluster protect ${cluster.name} off` : 'teardown is allowed; it asks you to type the cluster\'s name to confirm';
    return chip;
  }

  private lockIcon_make(on: boolean): SVGElement {
    const ns: 'http://www.w3.org/2000/svg' = 'http://www.w3.org/2000/svg';
    const icon: SVGElement = document.createElementNS(ns, 'svg');
    icon.setAttribute('viewBox', '0 0 16 16');
    icon.setAttribute('width', '12');
    icon.setAttribute('height', '12');
    icon.setAttribute('aria-hidden', 'true');
    const shackle: SVGElement = document.createElementNS(ns, 'path');
    shackle.setAttribute('d', on ? 'M4.5 7V5a3.5 3.5 0 0 1 7 0v2' : 'M4.5 7V5a3.5 3.5 0 0 1 6.8-1.2');
    shackle.setAttribute('fill', 'none');
    shackle.setAttribute('stroke', 'currentColor');
    shackle.setAttribute('stroke-width', '1.8');
    const body: SVGElement = document.createElementNS(ns, 'rect');
    for (const [key, value] of [['x', '3'], ['y', '7'], ['width', '10'], ['height', '7'], ['rx', '1.5'], ['fill', 'currentColor']]) body.setAttribute(key as string, value as string);
    icon.append(shackle, body);
    return icon;
  }

  /**
   * The header's last section: what is read or waited on now, pulsing, over what changed since.
   *
   * @param title - SINCE LAST COMMAND on a cluster, SINCE LAST CHANGE on NEW.
   * @param rows - What changed.
   * @returns The section.
   */
  private since_make(title: string, rows: ReadonlyArray<SinceRow>): HTMLElement {
    const section: HTMLElement = el('section', 'tdc-head-section');
    section.setAttribute('aria-label', title === 'SINCE LAST COMMAND' ? 'Since the last command' : 'Since the last change');
    section.append(el('span', 'tdc-head-title', title));
    const grid: HTMLElement = el('div', 'tdc-since');
    // What is in flight: a line or the clusters read again, else what SIZE is sized against.
    const said: string | null = this.readingSaid_get()?.line ?? this.sizing.reading;
    const word: string = this.readingSaid_get()?.word ?? 'READING';
    if (said !== null) grid.append(el('span', 'tdc-since-label', word), el('span', 'tdc-since-value tdc-since-reading', said));
    for (const row of rows) grid.append(el('span', 'tdc-since-label', row.label), el('span', 'tdc-since-value', row.text));
    section.append(grid);
    return section;
  }

  /**
   * What the cluster costs, for the body's AT A GLANCE: the header's COST rows, each label prefixed COST.
   *
   * @param cluster - The cluster.
   * @returns Its rows.
   *
   * @example
   * pairs_make([...rows, ...screen.costRows_get(cluster)]);
   */
  public costRows_get(cluster: ClusterSummary): Array<[string, string]> {
    return this.cost_rows(cluster).map(([label, value]: [string, string]): [string, string] => [label.startsWith('COST') ? label : `COST · ${label}`, value]);
  }

  /**
   * What a torn-down cluster would cost built again as its spec stands, priced as SIZE prices the levers: the region's
   * prices are read once, and the rows say so until they answer.
   *
   * @param cluster - The torn-down or unbuilt cluster.
   * @param label - The first row's label: BUILT AGAIN or WHEN BUILT.
   * @returns Its rows, none when it has no spec.
   */
  private againCost_rows(cluster: ClusterSummary, label: string): Array<[string, string]> {
    if (cluster.spec == null) return [];
    if (this.sizing.size === null) {
      // A read that answered nothing is asked again only when pressed: a redraw asking again would loop.
      if (this.sizing.unread_is()) return [[label, 'PRICES NOT READ · PRESS REFRESH PRICES']];
      void this.sizing.size_need();
      return [[label, 'READING PRICES…']];
    }
    const sized = sizeCost_compute(this.sizing.size, cluster.spec);
    if (sized.hourly === null) return [[label, 'NOT PRICED']];
    return [[label, `${money_text(sized.hourly, sized.currency)} AN HOUR · EST`], ['A MONTH', `${money_text(sized.hourly * HOURS_PER_MONTH, sized.currency, 0)} · EST`], ...(sized.filesGbMonth === null ? [] : [['CHRIS FILES', `+ ${money_text(sized.filesGbMonth, sized.currency)} A GB-MONTH AS THEY FILL`] as [string, string]]), ['PRICED', this.sizing.reading !== null ? 'READING…' : `${this.sizing.sizeReadAt === null ? '…' : wallClock_text(this.sizing.sizeReadAt)}, LIST PRICES`]];
  }

  /**
   * The cluster's cost rows by its state: torn down, unbuilt, or as the tenancy priced it; with when REFRESH COST read it.
   *
   * @param cluster - The cluster.
   * @returns Its rows.
   */
  private cost_rows(cluster: ClusterSummary): Array<[string, string]> {
    // What REFRESH COST answered stands here, with when: a press is seen to land, even when the figures did not move.
    const read: Array<[string, string]> = this.spent !== null && this.spent.cluster === cluster.name ? [['READ', wallClock_text(this.spent.at)]] : [];
    // Torn down, the machines bill nothing; a file system its teardown kept still bills by what it holds.
    if (cluster.condition === 'GONE') return [...this.againCost_rows(cluster, 'BUILT AGAIN'), ['NOW', '0 AN HOUR · TORN DOWN'], ...(cluster.filesKept != null ? [['STILL BILLS', 'ITS KEPT FILE SYSTEM, PER GB IT HOLDS'] as [string, string]] : [])];
    // Nothing bills yet, built in part or not at all: what it will cost once built, as SIZE prices it, before what it costs now.
    if (unbilled_is(cluster) && cluster.spec != null) return [...this.againCost_rows(cluster, 'WHEN BUILT'), ['NOW', unbuilt_is(cluster) ? '0 AN HOUR · NOTHING BUILT' : '0 AN HOUR · NOTHING BILLS YET'], ...read];
    return [...this.costFigures_rows(cluster), ...read];
  }

  /**
   * The header's COST figures for a cluster that stands: as the tenancy priced it, or as SIZE estimates while billing starts.
   *
   * @param cluster - The cluster.
   * @returns Its rows.
   */
  private costFigures_rows(cluster: ClusterSummary): Array<[string, string]> {
    if (cluster.cost === null || cluster.cost === undefined) {
      // Billing, and the tenancy not priced yet (the apply is making it): the rate SIZE priced, said as such, never NOT PRICED.
      const sized = cluster.billing === true && this.sizing.size !== null && cluster.spec != null ? sizeCost_compute(this.sizing.size, cluster.spec as ClusterSpecModel) : null;
      if (sized !== null && sized.hourly !== null) return [['PER HOUR', `${money_text(sized.hourly, sized.currency)} · ESTIMATED, NOT YET READ`], ['SO FAR', '—'], ['A MONTH', `${money_text(sized.hourly * HOURS_PER_MONTH, sized.currency, 0)} · ESTIMATED`]];
      return [['PER HOUR', cluster.billing === true ? 'NOT YET PRICED' : '0'], ['SO FAR', '—'], ['A MONTH', '—']];
    }
    const { hourly, soFar, currency } = cluster.cost;
    return [['PER HOUR', `${money_text(hourly, currency)} · EST`], ['SO FAR', money_text(soFar, currency)], ['A MONTH', `${money_text(hourly * HOURS_PER_MONTH, currency, 0)} · AT THIS RATE`]];
  }

  private build_rows(cluster: ClusterSummary): Array<[string, string]> {
    const last: string = cluster.lastDone === null ? 'nothing' : `${cluster.lastDone.replace(/^\d+-/, '')}${cluster.condition === 'GONE' ? ' · BEFORE TEARDOWN' : ''}`;
    const running: string = cluster.running === null || cluster.running === undefined ? runningSaid_render(cluster)
      : `${cluster.running.step ?? 'between steps'}${cluster.running.since !== null ? ` · ${duration_text(Date.now() - Date.parse(cluster.running.since))}` : ''}`;
    const plan: string = cluster.plan === null || cluster.plan === undefined ? 'none saved' : planWords_render(cluster.plan);
    return [['LAST DONE', last], ['RUNNING', running], ['LAST PLAN', plan]];
  }

  /**
   * The header's COST · AS SIZED on NEW: the rate the levers would bill, or … while what they are priced by is read.
   *
   * @returns Its rows.
   */
  private sizedCost_rows(): Array<[string, string]> {
    if (this.sizing.size === null || this.sizing.levers === null || this.sizing.reading !== null) return [['PER HOUR', '…'], ['A MONTH', '…'], ['SO FAR', '0']];
    const cost = sizeCost_compute(this.sizing.size, this.sizing.levers);
    return [['PER HOUR', cost.hourly === null ? 'NOT PRICED' : `${money_text(cost.hourly, cost.currency)} · EST`], ['A MONTH', cost.hourly === null ? '—' : `${money_text(cost.hourly * HOURS_PER_MONTH, cost.currency, 0)} · EST`], ['SO FAR', '0']];
  }

  /**
   * The header's FIT on NEW: how many zones the levers fit, the tightest, the family; … while what they are sized against is read.
   *
   * @returns Its rows.
   */
  private fit_rows(): Array<[string, string]> {
    if (this.sizing.size === null || this.sizing.levers === null || this.sizing.reading !== null) return [['ZONES', '…']];
    const fits: ZoneFitLook[] = sizeFit_compute(this.sizing.size, this.sizing.levers, this.sizing.newName || 'new');
    const fitting: number = fits.filter((fit: ZoneFitLook): boolean => fit.fits === true).length;
    const tight: ZoneFitLook | undefined = fits.find((fit: ZoneFitLook): boolean => fit.tightest);
    // A zone the cloud did not say the free room of is not known to fit or not: said as such, never counted as a no.
    const unsaid: number = fits.filter((fit: ZoneFitLook): boolean => fit.fits === null).length;
    const zones: string = unsaid === fits.length ? 'UNKNOWN' : `${fitting} OF ${fits.length} FIT${unsaid > 0 ? ` · ${unsaid} UNKNOWN` : ''}`;
    return [['ZONES', zones], ['TIGHTEST', tight === undefined ? '—' : zoneShort_format(tight.zone)], ['FAMILY', this.sizing.levers.family]];
  }

  /** Draws the body, a field being typed in keeping its focus and its caret, and the step under way kept in sight. */
  private body_draw(): void {
    const body: HTMLElement = this.parts.body;
    const field: Element | null = document.activeElement;
    const typed: { id: string; at: number | null } | null = field instanceof HTMLInputElement && field.id !== '' && body.contains(field) && this.view === 'chris' ? { id: field.id, at: field.selectionStart } : null;
    this.parts.dock.replaceChildren();
    this.body_fill(body);
    if (typed !== null) {
      const again: HTMLInputElement | null = body.querySelector<HTMLInputElement>(`#${typed.id}`);
      again?.focus({ preventScroll: true });
      if (typed.at !== null) again?.setSelectionRange(typed.at, typed.at);
    }
    this.map.step_reveal();
  }

  /**
   * Fills the body with the view.
   *
   * @param body - The body.
   */
  private body_fill(body: HTMLElement): void {
    body.replaceChildren();
    // Opened and not read yet: what any view would draw is not known, so the seat is the read, never NO CLUSTER CHOSEN.
    const opening: ReadingSaid | null = this.opening ? this.readingSaid_get() : null;
    if (opening !== null) {
      body.dataset['view'] = 'reading';
      const pane: HTMLElement = section_make('THE CLUSTERS', 'tdc-col-wide');
      pane.append(readingNote_make(opening.title, opening.what));
      body.append(pane);
      return;
    }
    body.dataset['view'] = this.view;
    const cluster: ClusterSummary | null = this.cluster_get();
    body.append(this.map.map_make(cluster));
    if (this.view === 'size') { body.append(...this.sizing.size_make(cluster)); this.readingNote_place(); return; }
    if (cluster === null) {
      body.append(empty_make('NO CLUSTER CHOSEN', 'Press + NEW to size a new one, or pick a cluster above.'));
      return;
    }
    const views: Record<Exclude<ControllerView, 'size'>, () => HTMLElement[]> = {
      overview: (): HTMLElement[] => this.sections.overview_make(cluster),
      build: (): HTMLElement[] => this.buildRun.build_make(cluster),
      cluster: (): HTMLElement[] => this.sections.cluster_make(cluster),
      chris: (): HTMLElement[] => this.chris.chris_make(cluster, this.sections.chrisSpec_make(cluster.spec, cluster.fileStore === true)),
      teardown: (): HTMLElement[] => this.teardown.teardown_make(cluster),
    };
    body.append(...views[this.view as Exclude<ControllerView, 'size'>]());
    this.refusal_place();
    this.readingNote_place();
    // A log drawn anew opens at its end, where the step is.
    const steplog: HTMLElement | null = body.querySelector('.tdc-steplog');
    if (steplog !== null) steplog.scrollTop = steplog.scrollHeight;
  }

  /**
   * Why a verb waits while a task of the cluster runs: one act at a time, said on the pill.
   *
   * @param cluster - The cluster.
   * @returns The reason, or null when nothing runs.
   */
  private runRefusal_get(cluster: ClusterSummary): string | null {
    const running = cluster.running;
    if (running === null || running === undefined) return null;
    return `${running.job} is running (${running.step ?? 'a step'}). One task at a time: wait for it to end, or kill it.`;
  }

  /**
   * What the controller waits on, if anything, from what it is doing now.
   *
   * @returns What it says, or null when nothing is in flight.
   */
  private readingSaid_get(): ReadingSaid | null {
    return readingSaid_derive({ opening: this.opening, busy: this.busy, reading: this.reading });
  }

  /** What is read or waited on now, at the head of the view's first section: what the view shows is as last read until it answers. */
  private readingNote_place(): void {
    const said: ReadingSaid | null = this.readingSaid_get();
    if (said === null) return;
    this.sectionHead_place(readingNote_make(said.title, said.what));
  }

  /**
   * Places a note at the head of the view's first section, under its title: where what it says of the view is read first.
   *
   * @param note - The note.
   */
  private sectionHead_place(note: HTMLElement): void {
    const first: Element | null = this.parts.body.querySelector('section');
    if (first === null) this.parts.body.prepend(note);
    else first.insertBefore(note, first.children[1] ?? null);
  }

  /** The last refusal, in the view it was pressed in: at the head of the view's first section, beside what it refused. */
  private refusal_place(): void {
    const refused = this.refusal;
    if (refused === null || refused.view !== this.view) return;
    const note: HTMLElement = el('div', 'tdc-note tdc-note-refused tdc-note-refusal');
    if (refused.declined) {
      note.className = 'tdc-note tdc-note-found tdc-note-refusal';
      note.append(el('span', 'tdc-note-title', `DECLINED · ${refused.at.slice(11, 16)}`), el('span', 'tdc-prose', `You answered no. The command stopped at its question; nothing it asked about was created or changed.${refused.line.startsWith('play ') ? ' The script\'s commands before the question did run, so a new cluster\'s spec stays saved on this host.' : ''}`), el('span', 'tdc-prose tdc-quiet', refused.line));
    } else {
      note.append(el('span', 'tdc-note-title', `REFUSED · ${refused.at.slice(11, 16)}`), el('span', 'tdc-prose', refused.why), el('span', 'tdc-prose tdc-quiet', `${refused.line}: nothing was changed`));
    }
    this.sectionHead_place(note);
  }

  /**
   * A pill that sends a line; refused (drawn, never pressed) with why when the verb is refused.
   *
   * @param label - Its word.
   * @param line - The line it sends.
   * @param tone - How it is drawn.
   * @param refused - Why it is refused, if it is.
   * @returns The pill, and the line it sends beneath.
   */
  private linePill_make(label: string, line: string, tone: 'plain' | 'bill' | 'destroy' | 'quiet' = 'plain', refusedFor?: string): HTMLButtonElement {
    // A line that would act, in a READ session: asked for the password first when the session can be raised, held when it cannot;
    // a more particular reason (adopted, protected, found) stands over both.
    const hold: ReadHold = this.hold_derive(line);
    const refused: string | undefined = refusedFor ?? (hold === 'held' ? READ_HELD : undefined);
    const asks: boolean = refused === undefined && hold === 'asks';
    const pill: HTMLButtonElement = el('button', `tdc-pill tdc-pill-${tone}${asks ? ' tdc-pill-asks' : ''}`, refused === undefined ? label : `${label} · REFUSED`);
    pill.type = 'button';
    pill.title = refused !== undefined ? `refused: ${refused}` : asks ? `${READ_ASKS}: ${line}` : `runs: ${line}`;
    pill.disabled = refused !== undefined || this.busy !== null;
    pill.addEventListener('click', (): void => { this.hooks.voice.pill(label); void this.line_sendRaised(line); });
    return pill;
  }

  /**
   * Sends a line, raising a READ session first when the line would act: the
   * password asked once, and the line sent only once the session is MANAGE.
   *
   * @param line - The line.
   */
  private async line_sendRaised(line: string): Promise<void> {
    if (!(await this.raise_take(line))) return;
    await this.line_send(line);
  }

  /**
   * How a control that sends these lines is drawn in a READ session: asked
   * for the password first, held when the session cannot be raised, or
   * standing. The first line that would act decides, so a control that
   * sends a declaration and then an acting line (SIZE's BUILD: the spec,
   * then the tenant's play) is drawn by the line that acts.
   *
   * @param lines - The lines the control sends.
   * @returns `asks`, `held`, or null when the control stands.
   */
  private hold_derive(...lines: string[]): ReadHold {
    for (const line of lines) {
      const hold: ReadHold = readHold_derive(line, this.hooks.manage_is(), this.hooks.elevate_ask !== null);
      if (hold !== null) return hold;
    }
    return null;
  }

  /**
   * Raises a READ session for a line that would act, before anything is
   * sent: the password asked once on the strip. A CANCEL is kept in the log
   * as the door's one quiet line, and nothing is sent.
   *
   * @param line - The line that acts.
   * @returns True when the line may be sent: the session is MANAGE, or the line asks nothing.
   */
  private async raise_take(line: string): Promise<boolean> {
    if (this.hold_derive(line) !== 'asks' || this.hooks.elevate_ask === null) return true;
    return this.hooks.elevate_ask(line);
  }

  /** Whether the line on the lane follows this cluster's task (its build, its teardown, or a wait on either). */
  private following_is(name: string): boolean {
    if (this.busy === null) return false;
    const cluster: ClusterSummary | undefined = this.clusters.get(name);
    const chris: string | undefined = cluster === undefined ? undefined : chrisOn_get(cluster)?.name;
    if (/^chris deploy /.test(this.busy) && this.busy.includes(` --on ${name} `)) return true;
    if (chris !== undefined && this.busy === LINES.wait(chrisJob_id(chris))) return true;
    return this.busy.startsWith(LINES.build(name)) || this.busy.startsWith(LINES.teardown(name)) || this.busy === LINES.wait(`${name}-teardown`) || this.busy === LINES.wait(`${name}-build`);
  }

  // ------------------------------------------------------------------ SIZE

  // -------------------------------------------------------------- the strip

  private strip_draw(): void {
    const strip: HTMLElement = this.parts.strip;
    strip.replaceChildren();
    strip.hidden = this.ask === null;
    if (this.ask === null) return;
    const ask: OpenAsk = this.ask;
    // What a yes does, and the name typed back, are the question's purpose's (STRATUS_PROMPTS), never its words.
    const effect: AskEffect = askEffect_derive(ask.about);
    strip.dataset['tone'] = effect.effect === 'destroys' ? 'destroy' : effect.effect === 'bills' ? 'bill' : 'plain';
    const words: HTMLElement = el('div', 'tdc-strip-words');
    words.append(el('span', 'tdc-strip-title', 'STRATUS ASKS'), el('span', 'tdc-strip-text', ask.message));
    strip.append(words);
    if (ask.about.raise !== null) this.stripRaise_append(strip, ask, ask.about.raise);
    else if (askForm_derive(ask.about, ask.kind) === 'yes-no') this.stripYesNo_append(strip, ask, effect.effect === 'bills');
    else this.stripTyped_append(strip, ask, effect);
  }

  /**
   * The door on the strip: the question this page asked to raise the session, in the page's own words
   * (takeover/raise.ts), never the words a question carries.
   *
   * @param strip - The strip.
   * @param ask - The question standing.
   * @param line - The line it raises for, as the page marked it.
   */
  private stripRaise_append(strip: HTMLElement, ask: OpenAsk, line: string): void {
    strip.replaceChildren(raiseBar_make(line, ask.answer, (label: string): void => { this.hooks.voice.pill(label); }, (text: string): void => { this.log_add(text, 'answer'); }));
  }

  /**
   * A yes-or-no on the strip: YES (YES · BILL for a question whose yes bills) and NO.
   *
   * @param strip - The strip.
   * @param ask - The question standing.
   * @param billing - Whether its yes bills.
   */
  private stripYesNo_append(strip: HTMLElement, ask: OpenAsk, billing: boolean): void {
    // loop: confirm
    const yes: HTMLButtonElement = el('button', `tdc-pill ${billing ? 'tdc-pill-bill' : 'tdc-pill-plain'}`, billing ? 'YES · BILL' : 'YES');
    yes.type = 'button';
    yes.addEventListener('click', (): void => {
      this.hooks.voice.pill('YES');
      this.log_add('y', 'answer');
      if (this.view === 'size' && this.busy?.startsWith('play ') === true) { this.view = 'build'; this.draw(); }
      ask.answer('y');
    });
    const no: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet', 'NO');
    no.type = 'button';
    no.addEventListener('click', (): void => { this.hooks.voice.pill('NO'); this.log_add('n', 'answer'); ask.answer('n'); });
    strip.append(yes, no);
  }

  /**
   * A typed answer on the strip: the name typed back (DESTROY held until it is the subject's name), or text, or a hidden word.
   *
   * @param strip - The strip.
   * @param ask - The question standing.
   * @param effect - What its yes does, and the name typed back.
   */
  private stripTyped_append(strip: HTMLElement, ask: OpenAsk, effect: AskEffect): void {
    const destroying: boolean = effect.effect === 'destroys';
    const name: string | null = effect.name;
    const input: HTMLInputElement = el('input', 'tdc-strip-input');
    input.id = 'tdc-strip-input';
    input.type = ask.kind === 'secret' ? 'password' : 'text';
    input.autocomplete = 'off';
    input.spellcheck = false;
    const label: HTMLElement = el('label', 'tdc-pair-label', name !== null ? 'NAME' : 'ANSWER');
    label.setAttribute('for', input.id);
    // loop: confirm
    const send: HTMLButtonElement = el('button', `tdc-pill ${destroying ? 'tdc-pill-destroy' : 'tdc-pill-plain'}`, name !== null && destroying ? 'DESTROY' : 'SEND');
    send.type = 'button';
    if (name !== null) {
      input.placeholder = name;
      send.disabled = true;
      input.addEventListener('input', (): void => { send.disabled = input.value.trim() !== name; });
    }
    const answer = (): void => {
      if (send.disabled) return;
      this.hooks.voice.pill(send.textContent ?? '');
      this.log_add(ask.kind === 'secret' ? '(hidden)' : input.value, 'answer');
      ask.answer(input.value);
    };
    send.addEventListener('click', answer);
    input.addEventListener('keydown', (event: KeyboardEvent): void => { if (event.key === 'Enter') answer(); });
    const no: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet', 'NO');
    no.type = 'button';
    no.addEventListener('click', (): void => { this.hooks.voice.pill('NO'); this.log_add('(declined)', 'answer'); ask.answer(''); });
    strip.append(label, input, send, no);
    queueMicrotask((): void => input.focus());
  }

  // ---------------------------------------------------------------- the log

  private log_add(text: string, kind: 'sent' | 'out' | 'ask' | 'answer' | 'note'): void {
    const row: HTMLElement = el('span', `tdc-log-line tdc-log-${kind}`, text);
    this.parts.log.append(row);
    while (this.parts.log.childElementCount > LOG_LIMIT) this.parts.log.firstElementChild?.remove();
    this.parts.log.scrollTop = this.parts.log.scrollHeight;
    if (kind === 'out' && this.busy !== null) this.busyOut.push(text);
    if (kind === 'answer' && this.busy !== null && (text === 'n' || text === '(declined)')) this.busyDeclined = true;
    if (kind === 'out' && this.stepLogLine !== null && this.busy === this.stepLogLine) this.stepLog_append(text);
  }

  /**
   * Appends a line of output from the followed task to `stepLog` and, when on BUILD or TEARDOWN, to its live box.
   *
   * @param text - The output line.
   */
  private stepLog_append(text: string): void {
    this.stepLog.push(text);
    if (this.view !== 'build' && this.view !== 'teardown') return;
    const box: HTMLElement | null = this.parts.body.querySelector('.tdc-steplog');
    if (box === null) return;
    box.querySelector('.tdc-quiet')?.remove();
    box.append(el('span', 'tdc-steplog-line', text));
    while (box.childElementCount > 60) box.firstElementChild?.remove();
    box.scrollTop = box.scrollHeight;
  }

  private cues_play(was: ClusterSummary | null, now: ClusterSummary | null): void {
    if (was === null || now === null || was.name !== now.name) return;
    if (was.condition !== 'FAILED' && now.condition === 'FAILED') { this.hooks.voice.cue('redalert'); this.frame.logDrawer?.failure_mark(); return; }
    // The teardown ended: said in the log, not only by the word changing.
    if (was.condition !== 'GONE' && now.condition === 'GONE') { this.hooks.voice.cue('ack'); this.log_add(`${now.name}: torn down; nothing of it bills`, 'note'); return; }
    const doneBefore: number = stepsDone_count(was).done;
    if (stepsDone_count(now).done > doneBefore) this.hooks.voice.cue('ack');
  }
}
