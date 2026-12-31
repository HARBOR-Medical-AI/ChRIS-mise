/**
 * @file The script screen: the takeover ARGUS opens over a `.mise` script in
 * a stratus session (docs/stratus.adoc, D17). It mirrors the script as trek's
 * bridge mirrors its console: the rail is the script's lines, one seat each
 * (NET NEW, NET BUILD, VM NEW, VM BUILD, CHRIS DEPLOY, the user lines under
 * USERS), each wearing the state `play --status` read for it; a step's body
 * is a form over its line, the line shown as it will run, RUN sending it as
 * the operator could have typed it, the console's output under it as the
 * proof. Nothing on the screen starts a step except by its line.
 *
 * The frame is ARGUS's own (features/takeover/frame.ts) and the content wears
 * the TD controller's classes (controller.css), since the two are one family
 * of screens: a readout over an engine, answering it only with lines. Orange
 * means money runs; red means destroying.
 *
 * Pure of the wire: the host hands in the session's answers and runs the
 * lines the screen sends.
 *
 * @module
 */
import { AnsiPlainStream, manifestStatusModelSchema, MANIFEST_STATUS_MODEL_KIND, STRATUS_CHRIS_STATUS_MODEL_KIND, chrisStatusModelSchema, type ChrisStatusRow, type LineState, type PromptKind, type VmCostRate, type VmStatusRow, arg_quote, path_write } from '@fnndsc/menu';

import { ChrisSeat } from './chrisSeat.js';
import { ScriptEdits } from './edits.js';
import type { ScriptFace } from './face.js';
import { LIBRARY_VIEW, type OpenAsk, type QuietAnswer, type ScreenLook, type ScriptDraft, type ScriptHooks, type LineBusy, type LineRefusal, type LineStandings, type StepLogFrom, type DraftRestored, type VmRunsRead, type ChrisAbsence } from './hooks.js';
import { ScriptLibrary } from './library.js';
import { ScriptLog } from './log.js';
import { ANSWERED_GOING, ASK_UNNAMED, conditionShown_words, conditionWhy_text, counts_words, line_parse, lineAppearance_derive, lineLook_make, lineSent_is, lineOption_get, lines_build, rate_words, refusalWhy_derive, runOutcome_normalize, runningRows_derive, runningStep_find, words_split, script_render, scriptChip_text, scriptName_derive, scriptSource_derive, standingWord_derive, SCRIPT_HEARD_KEY, STATE_WORDS, states_count, stepKind_derive, stepKind_isTask, steps_build, workingCopy_derive, type AskAbout, type ScriptLine, type ScriptStep, type StateCounts } from './model.js';
import { NetSeat } from './netSeat.js';
import { type ScreenParts, screenParts_build } from './parts.js';
import { ScreenPricing } from './pricing.js';
import { LineRows } from './rows.js';
import { ScriptSettings, SETTINGS_VIEW } from './settings.js';
import { ScreenStrip } from './strip.js';
import { ScreenTimers } from './timers.js';
import { UsersSeat } from './usersSeat.js';
import { VmSeat } from './vmSeat.js';
import { answerListings_extract, answerModel_extract, answerText_extract, type Listed } from '../../calypso/answerModel.js';
import { aliveSeat_set, aliveValue_make } from '../../lcars/alive.js';
import { HOURS_PER_MONTH } from '../controller/model.js';
import { saveLine_compose } from '../edit/line.js';
import { el } from '../takeover/el.js';
import { modeAway_show, takeoverFrame_build, type TakeoverFrame, type TakeoverView } from '../takeover/frame.js';
import { section_make, pairs_make, headSection_make, empty_make } from '../takeover/sections.js';
import { modeReadout_make, readHold_derive, type ReadHold } from '../takeover/tier.js';

/** The script screen's own look. */
const SCRIPT_LOOK: ScreenLook = {
  id: 'script-screen',
  className: 'td-controller script-screen',
  brand: { name: 'STRATUS', sub: 'SCRIPT · OCI', mark: true },
  banner: 'STRATUS • SCRIPT',
  stage: { title: 'THE LIBRARY', note: 'SCRIPTS' },
  log: { title: 'SCRIPT LOG', note: 'COMMANDS AND OUTPUT · TYPE BELOW', drawer: true },
  labels: { views: 'Steps', log: 'Script log' },
  seatLabel: 'The script',
};

/** How long a line answered yes here may read RUNNING with no task named: the build's next step starts well inside it. */
const ANSWERED_GOING_MS: number = 120_000;

/** How often the standing is read again while that line waits to be seen running. */
const ANSWERED_POLL_MS: number = 1_500;

/** The script screen over a stratus session. */
export class ScriptScreen {
  /** The screen's root, appended to the body by the host while it is up. */
  public readonly root: HTMLElement;
  /** What the screen's owners read of it and do on it: see face.ts. Built before them. */
  protected readonly face: ScriptFace = ScriptScreen.face_make(this);
  /** NET NEW and NET BUILD, and what stands of each network. */
  protected readonly netSeat: NetSeat = new NetSeat(this.face);
  /** VM NEW and VM BUILD, and what runs of each VM. */
  protected readonly vmSeat: VmSeat = new VmSeat(this.face);
  /** CHRIS DEPLOY, and what each deploy line would do. */
  protected readonly chrisSeat: ChrisSeat = new ChrisSeat(this.face);
  /** USERS and ADD's form. */
  protected readonly usersSeat: UsersSeat = new UsersSeat(this.face);
  /** What stands, the line on the levers and what runs, priced; the shape's limits. */
  protected readonly pricing: ScreenPricing = new ScreenPricing(this.face);
  /** The library and PULL's receipt. */
  protected readonly library: ScriptLibrary = new ScriptLibrary(this.face);
  /** The strip, where the engine's question stands, and the errand pane. */
  protected readonly strip: ScreenStrip = new ScreenStrip(this.face);
  /** The log, and what each line printed under its seat. */
  protected readonly log: ScriptLog = new ScriptLog(this.face);
  /** The commits a seat offers: a line's pill, RUN, DECLARE and BUILD. */
  protected readonly rows: LineRows = new LineRows(this.face);
  /** What is typed in the edit session under way, and the note an edit is not saved. */
  protected readonly edits: ScriptEdits = new ScriptEdits(this.face);
  /** SETTINGS: the script's parameters, its accounts' passwords, and RUN THE SCRIPT. */
  protected readonly scriptSettings: ScriptSettings = new ScriptSettings(this.face);

  /**
   * The face a screen's owners reach it through: each read a getter over the
   * screen's field as it stands, each act the screen's own method on it.
   *
   * @param screen - The screen.
   * @returns Its face.
   */
  private static face_make(screen: ScriptScreen): ScriptFace {
    return {
      acting_is: (): boolean => screen.acting_is(),
      get ask(): ScriptFace['ask'] { return screen.ask; },
      body_draw: (): void => { screen.body_draw(); },
      get builtHere(): ScriptFace['builtHere'] { return screen.builtHere; },
      get busy(): ScriptFace['busy'] { return screen.busy; },
      get busyOut(): ScriptFace['busyOut'] { return screen.busyOut; },
      chrisPlan_show: (text: string): void => { screen.chrisPlan_show(text); },
      chrisRow_get: (vm: string): ChrisStatusRow | null => screen.chrisRow_get(vm),
      get chrisSeen(): ScriptFace['chrisSeen'] { return screen.chrisSeen; },
      costScope_get: (): ReadonlyArray<string> | null => screen.costScope_get(),
      cost_redraw: (): void => { screen.cost_redraw(); },
      declaredBuild_send: (declared: string, built: string, step: string): Promise<void> => screen.declaredBuild_send(declared, built, step),
      declaredHere_is: (_step: ScriptStep): boolean => screen.declaredHere_is(_step),
      get draftRestored(): ScriptFace['draftRestored'] { return screen.draftRestored; },
      get edited(): ScriptFace['edited'] { return screen.edited; },
      set edited(value: ScriptFace['edited']) { screen.edited = value; },
      get edits(): ScriptFace['edits'] { return screen.edits; },
      errand_make: (ask: OpenAsk): HTMLElement => screen.errand_make(ask),
      get followStep(): ScriptFace['followStep'] { return screen.followStep; },
      header_draw: (): void => { screen.header_draw(); },
      hold_derive: (line: string): ReadHold => screen.hold_derive(line),
      get hooks(): ScriptFace['hooks'] { return screen.hooks; },
      get left(): ScriptFace['left'] { return screen.left; },
      lineBox_make: (line: ScriptLine): HTMLElement => screen.lineBox_make(line),
      lineShown_redraw: (line: ScriptLine): void => { screen.lineShown_redraw(line); },
      line_send: (...args: Parameters<ScriptFace['line_send']>): Promise<boolean> => screen.line_send(...args),
      get lines(): ScriptFace['lines'] { return screen.lines; },
      log_add: (text: string, kind: 'sent' | 'out' | 'ask' | 'answer' | 'note'): void => { screen.log_add(text, kind); },
      offerDeclare_is: (): boolean => screen.declareOffered(),
      offerSave_is: (): boolean => screen.saveOffered(),
      get parts(): ScriptFace['parts'] { return screen.parts; },
      get path(): ScriptFace['path'] { return screen.path; },
      get pricing(): ScriptFace['pricing'] { return screen.pricing; },
      get readText(): ScriptFace['readText'] { return screen.readText; },
      get reading(): ScriptFace['reading'] { return screen.reading; },
      get rows(): ScriptFace['rows'] { return screen.rows; },
      runningNote_make: (step: ScriptStep): HTMLElement | null => screen.runningNote_make(step),
      runs_get: (name: string): VmRunsRead | null => screen.runs_get(name),
      save_send: (): Promise<void> => screen.save_send(),
      screen_draw: (): void => { screen.draw(); },
      script_open: (path: string): Promise<void> => screen.open(path),
      side_make: (step: ScriptStep): HTMLElement => screen.side_make(step),
      get scriptSettings(): ScriptFace['scriptSettings'] { return screen.scriptSettings; },
      get log(): ScriptFace['log'] { return screen.log; },
      rail_draw: (): void => { screen.rail_draw(); },
      standings_refresh: (): Promise<void> => screen.standings_refresh(),
      status_read: (...args: Parameters<ScriptFace['status_read']>): Promise<LineStandings | null> => screen.status_read(...args),
      get stepLogFrom(): ScriptFace['stepLogFrom'] { return screen.stepLogFrom; },
      get stepLogs(): ScriptFace['stepLogs'] { return screen.stepLogs; },
      get steps(): ScriptFace['steps'] { return screen.steps; },
      set steps(value: ScriptFace['steps']) { screen.steps = value; },
      steps_derive: (lines: ReadonlyArray<ScriptLine>): ScriptStep[] => screen.steps_derive(lines),
      get timers(): ScriptFace['timers'] { return screen.timers; },
      undoing_shown: (): boolean => screen.undoing_shown(),
      userAddChris_why: (on: string): string | null => screen.userAddChris_why(on),
      usersVm_get: (step: ScriptStep): string => screen.usersVm_get(step),
      get view(): ScriptFace['view'] { return screen.view; },
      get vmSeat(): ScriptFace['vmSeat'] { return screen.vmSeat; },
    };
  }
  protected readonly frame: TakeoverFrame;
  /** The script open, or `''` for the library alone. */
  protected path: string = '';
  protected lines: ScriptLine[] = [];
  protected steps: ScriptStep[] = [];
  protected view: string = LIBRARY_VIEW;
  /** Whether a form changed a line since the file was read. */
  protected edited: boolean = false;
  /** The seat a BUILD ended on in this screen, so its receipt says it was built here and read back. */
  protected builtHere: string | null = null;
  /** The line running, and since when. */
  protected busy: LineBusy | null = null;
  protected ask: OpenAsk | null = null;
  protected partial: string = '';
  /** The running line's output read as one stream: an escape cut across two chunks is read whole, never as words. */
  protected readonly plain: AnsiPlainStream = new AnsiPlainStream();
  /** What each step's lines printed, for its body. */
  protected readonly stepLogs: Map<string, string[]> = new Map();
  /** Which line printed each seat's output, and when. */
  protected readonly stepLogFrom: Map<string, StepLogFrom> = new Map();
  /** The last line the session refused, on the seat it was pressed on, with when and why; kept until a line is sent from that seat again. */
  protected refusal: LineRefusal | null = null;
  /** The seat whose task this screen follows with no line in its lane (its question answered here), until it no longer runs. */
  protected followStep: string | null = null;
  /** Edits the host kept from before the screen was left, laid over the script when it opens on their path. */
  protected draftOffered: ScriptDraft | null = null;
  /** The kept edits laid over the script, with when: said on the seat until SAVE or the next read. */
  protected draftRestored: DraftRestored | null = null;
  /**
   * A line whose question was answered yes here with no line in this lane:
   * it reads RUNNING until a standing names its task (then followed), its
   * state moves from what it was at the answer, or the bound passes; a
   * standing read before the task starts never draws it idle.
   */
  protected answeredGoing: { line: string; state: LineState | null; until: number } | null = null;
  /** The line the standing question was asked for, when it is one of the script's: it reads ASKING. */
  protected askLine: string | null = null;

  /** Whether an act is under way here: a line in the lane, a question standing, or a step's task running; commits wait. */
  protected acting_is(): boolean {
    return this.busy !== null || this.ask !== null || runningStep_find(this.steps) !== undefined;
  }

  /** What the line in flight has printed, for the refusal's why. */
  protected busyOut: string[] = [];
  /** Whether the operator answered no to the line in flight's question: its stop is a choice, said as declined, never as refused. */
  protected busyDeclined: boolean = false;
  /** Each line's text as its standing was last read for: a line edited since wears no stale standing. */
  protected stoodFor: Map<number, string> = new Map();
  /** The script as it was read (or last saved): an edit is said against it. */
  protected readText: string = '';
  /**
   * How many times a script or a machine has been opened on the screen.
   * An open notes the count it made, and gives way, when a wait of its own
   * ends, to any later one.
   */
  protected opening: number = 0;
  /**
   * How many times the operator has chosen a seat by hand: the library, a
   * step, a pane. Counted apart from `opening`: choosing a seat stops
   * nothing that is being read and begins no edit session (a script
   * already open keeps its edits while the library is looked at). An open
   * notes the count when it starts, and if it has moved when its read
   * comes back, it chooses no seat of its own over the operator's.
   */
  protected chosen: number = 0;
  /**
   * The read of a script now under way for the screen, or null when none
   * is. While one is, the lines on the screen are about to be replaced: a
   * field is drawn disabled, and what is typed into any field (one left
   * from before, or one a redraw made meanwhile) changes nothing. It is the
   * latest read that holds it: an earlier one still out (a script opened
   * and then another before the first came back) neither keeps the hold
   * when the later has ended nor installs what it read.
   */
  protected reading: object | null = null;
  /** The last SAVE, where and when: its receipt stands on the seat until the next edit. */
  protected saved: { path: string; at: string; view: string } | null = null;
  protected readonly parts: ScreenParts;
  /** The screen's clocks, its own and those of a screen that extends it: stopped together when it is left. */
  protected readonly timers: ScreenTimers = new ScreenTimers();
  /** True once the screen has been shown: its first draw made and its header's clock started. */
  private shown: boolean = false;
  /** Whether the screen was left: a read that answers after that still redraws it, and must not retitle the tab the page has again. */
  protected left: boolean = false;

  /**
   * Builds the screen.
   *
   * @param hooks - The host's verbs.
   */
  constructor(protected readonly hooks: ScriptHooks, look: ScreenLook = SCRIPT_LOOK) {
    this.frame = takeoverFrame_build(
      { id: look.id, className: look.className, brand: look.brand, banner: look.banner, views: look === SCRIPT_LOOK ? [{ key: LIBRARY_VIEW, label: 'LIBRARY' }] : [], leave: { label: 'LEAVE' }, stage: look.stage, log: look.log, labels: look.labels },
      (key: string): void => this.view_press(key),
      (): void => { this.hooks.voice.pill('LEAVE'); this.hooks.leave(); },
    );
    this.root = this.frame.root;
    this.root.setAttribute('role', 'application');
    this.root.setAttribute('aria-label', look === SCRIPT_LOOK ? 'Script screen' : look.brand.sub);
    this.frame.seat.setAttribute('aria-label', look.seatLabel);
    this.parts = screenParts_build(this.frame, (typed: string): void => { void this.line_send(typed, null); });
  }

  /**
   * Shows the screen: its first draw, and its header's clock. Made and
   * shown are two steps, so a screen that extends this one is whole (its
   * own fields set) before anything of it is drawn. Opening a script or a
   * machine shows it too; showing it twice changes nothing.
   *
   * @example
   * ```ts
   * const screen: ScriptScreen = new ScriptScreen(hooks);
   * document.body.append(screen.root);
   * screen.screen_show();
   * ```
   */
  public screen_show(): void {
    if (this.shown || this.left) return;
    this.shown = true;
    this.timers.interval_set('header', 5_000, (): void => { if (this.busy !== null) this.header_draw(); });
    this.draw();
  }

  /**
   * Brings back what a press sent away, one layer at a time: the gutter first, then the head; true when something
   * came back (Esc restores before it leaves).
   */
  public frame_restore(): boolean {
    return this.frame.gutter_restore() || this.frame.header_restore();
  }

  /** Stops the screen's clock; the host calls it on leaving. */
  public dispose(): void {
    this.left = true;
    this.timers.timers_stop();
    this.ask?.answer(null);
    this.ask = null;
  }

  /**
   * Sends a line and says whether it ran to its end: sent, not refused, and
   * not stopped at a question answered no. What follows a line only when it
   * was done (a receipt, the next line) asks this, never `line_send` alone.
   *
   * @param line - The line.
   * @param step - The seat it is sent from, or null.
   * @param keepLog - Whether the seat's log is kept from the line before.
   * @returns True when the line was done.
   *
   * @example
   * ```ts
   * if (await this.line_sendDone('vm build store', step)) this.builtHere = step;
   * ```
   */
  protected async line_sendDone(line: string, step: string | null, keepLog: boolean = false): Promise<boolean> {
    const ran: boolean = await this.line_send(line, step, keepLog);
    return ran && !(this.refusal?.declined === true && this.refusal.line === line);
  }

  // ---------------------------------------------------------------- opening

  /**
   * Opens the library, or a script in it: its text and where its lines
   * stand are read, and the rail becomes its lines.
   *
   * @param path - The script, or `''` for the library.
   */
  public async open(path: string): Promise<void> {
    this.screen_show();
    if (path === '') {
      // The library, asked for: a seat chosen, as by the rail's button. Nothing being read is stopped by it.
      this.chosen += 1;
      this.view = LIBRARY_VIEW;
      this.draw();
      void this.standing_read();
      await this.library.library_read();
      return;
    }
    this.path = path;
    this.edited = false;
    // A script opened, or opened again: what was typed into the one before is not this one's.
    this.edits.editSession_begin();
    const session: number = this.edits.editSession;
    // The latest script opened is the screen's; and a seat the operator chooses while this one is being
    // read is kept when it comes back.
    const mine: number = ++this.opening;
    const chose: number = this.chosen;
    this.stepLogs.clear();
    await this.script_read();
    // Another script was opened while this one was being read: the screen is that one's.
    if (session !== this.edits.editSession || mine !== this.opening) return;
    // The operator chose a seat meanwhile: it stands, if the script that has now been read has it (the
    // library always is; a step of the script before may not be), and the script is drawn under it.
    if (chose !== this.chosen && this.view_stands()) {
      this.draw();
      void this.standing_read();
      this.running_follow();
      return;
    }
    this.view = this.viewFirst_derive();
    this.draw();
    void this.standing_read();
    if (this.steps.some((step: ScriptStep): boolean => step.kind === 'vm new')) void this.pricing.limits_need();
    this.running_follow();
  }

  /**
   * A step's state as the strip over the body says it, after its name: what it is doing now, else where its line stands.
   *
   * @param step - The step.
   * @returns The words, led by their dot, or `''` when nothing is known.
   */
  private stepState_words(step: ScriptStep): string {
    if (this.stepRuns_is(step)) return ` · ${lineLook_make(false).word}`;
    return step.state === null ? '' : ` · ${STATE_WORDS[step.state]}`;
  }

  /**
   * Whether a step runs now: its task does, or a line of its own holds the lane.
   *
   * @param step - The step.
   * @returns True while it runs.
   */
  private stepRuns_is(step: ScriptStep): boolean {
    return step.running !== null || this.busy?.step === step.key;
  }

  /**
   * Whether the seat chosen is one the script read now has.
   *
   * @returns True when it stands.
   */
  private view_stands(): boolean {
    return this.view === LIBRARY_VIEW || (this.view === SETTINGS_VIEW && this.scriptSettings.shown_is()) || this.steps.some((step: ScriptStep): boolean => step.key === this.view);
  }

  /**
   * The seat a script opens on: the step running now, else its settings when it has any, else the first step that needs the operator.
   *
   * @returns The seat's key.
   */
  private viewFirst_derive(): string {
    const running: ScriptStep | undefined = runningStep_find(this.steps);
    if (running !== undefined) return running.key;
    if (this.scriptSettings.shown_is()) return SETTINGS_VIEW;
    const first: ScriptStep | undefined = this.steps.find((step: ScriptStep): boolean => step.state === 'changed' || step.state === 'ready') ?? this.steps[0];
    return first?.key ?? LIBRARY_VIEW;
  }

  /** The door's answer changed (the session was raised): drawn again with it. */
  public mode_refresh(): void {
    this.draw();
  }

  /** A task of the session ended (heard on the ambient channel): the standing is read again, so a seat that ran reads what it is now. */
  public taskEnded_take(): void {
    if (this.path === '' || this.busy !== null) return;
    void this.standings_refresh().then((): void => this.draw());
  }

  /** Whether the line running is a task's follow: `wait`, or a step whose task the standing names. */
  public following_is(): boolean {
    if (this.busy === null) return false;
    if (this.busy.line.startsWith('wait ')) return true;
    const step: ScriptStep | undefined = this.steps.find((each: ScriptStep): boolean => each.key === this.busy?.step);
    return step !== undefined && step.running !== null;
  }

  /** The script open, or `''`. */
  public path_get(): string {
    return this.path;
  }

  /** The view on the screen: the library, or a step's key. */
  public view_get(): string {
    return this.view;
  }

  /** The steps drawn, each with its state. */
  public steps_get(): ReadonlyArray<{ key: string; label: string; state: LineState | null }> {
    return this.steps.map((step: ScriptStep) => ({ key: step.key, label: step.label, state: step.state }));
  }

  /** Whether a question stands on the strip. */
  public asking_is(): boolean {
    return this.ask !== null;
  }

  /**
   * Takes the standing question off the strip unanswered, for the host to
   * keep while the screen is away: leaving never answers it (a-change-is-a-loop,
   * clause 6: returning finds the question where it was).
   *
   * @returns The question and how it is answered, or null when none stands.
   */
  public ask_detach(): { message: string; kind: PromptKind; resolve: (value: string | null) => void } | null {
    const open: OpenAsk | null = this.ask;
    if (open === null) return null;
    this.ask = null;
    this.askLine = null;
    // Its words and its kind only: whose it is belongs to its host, which kept the question as it arrived and
    // judges it again, against the line in flight then, when the screen opens.
    return { message: open.message, kind: open.kind, resolve: open.settle };
  }

  /**
   * The edits not saved, for the host to keep while the screen is away:
   * leaving never drops them silently (a-change-is-a-loop, clause 6d).
   *
   * @returns The script's path, its text as edited and as it was read, or null when nothing is unsaved (kept edits
   *   offered and not laid over a script are handed back).
   */
  public draft_detach(): ScriptDraft | null {
    // Kept edits offered and never laid over a script (the screen opened elsewhere) go back to the host as they came.
    const pending: ScriptDraft | null = this.draftOffered;
    this.draftOffered = null;
    if (!this.edited || this.path === '') return pending;
    const draft: ScriptDraft = { path: this.path, text: script_render(this.lines, this.readText), read: this.readText, edits: this.lines.filter((line: ScriptLine): boolean => this.stoodFor.get(line.number) !== line.text).length };
    this.edited = false;
    return draft;
  }

  /**
   * Edits kept from before the screen was left, laid over the script when
   * it opens on the same path: they stand again unsaved, said as kept.
   *
   * @param draft - The edits the host kept.
   */
  public draft_offer(draft: ScriptDraft): void {
    this.draftOffered = draft;
  }

  /** Whether one of the screen's lines runs. */
  public running_is(): boolean {
    return this.busy !== null;
  }

  /** The tab title while the screen is up: the script and what runs or stands. */
  public title_get(): string {
    if (this.path === '') return 'LIBRARY · SCRIPTS';
    if (this.busy !== null) return `RUNNING · ${scriptName_derive(this.path)}`;
    return `${counts_words(states_count(this.lines))} · ${scriptName_derive(this.path)}`;
  }

  /**
   * Output from the running line: the log, and the step's own.
   *
   * @param chunk - The text.
   */
  public output_take(chunk: string): void {
    const text: string = this.partial + this.plain.chunk_push(chunk).replace(/\r/g, '');
    const lines: string[] = text.split('\n');
    this.partial = lines.pop() ?? '';
    for (const one of lines) this.log_add(one, 'out');
  }

  /**
   * The engine asks: the strip stands until it is answered.
   *
   * @param message - The question.
   * @param kind - What answers it.
   * @returns The answer, or null when abandoned.
   * @param about - Whose line raised it, and what it is for and about; nothing known when the host does not say.
   */
  public ask_take(message: string, kind: PromptKind, about: AskAbout = ASK_UNNAMED): Promise<string | null> {
    this.ask?.answer(null);
    this.hooks.voice.cue('hail');
    return new Promise((resolve: (value: string | null) => void): void => {
      // The line the question is of: the one its host says raised it. A host that says nothing at all of the
      // question (an older one) leaves the screen's own line in flight; a question its host placed with
      // another line is not this screen's line's. Never read off the question's words.
      const raised: string | null = about === ASK_UNNAMED ? this.busy?.line ?? null : about.line;
      this.askLine = raised === null ? null : this.lines.find((line: ScriptLine): boolean => line.text === raised)?.text ?? null;
      // The question stands over its own offer: the seat of the line it asks for is shown (a-change-is-a-loop, clause 4).
      const seat: ScriptStep | undefined = this.askLine === null ? undefined : this.steps.find((step: ScriptStep): boolean => step.lines.some((line: ScriptLine): boolean => line.text === this.askLine));
      if (seat !== undefined) this.view = seat.key;
      this.ask = { message, kind, about, settle: resolve, answer: (value: string | null): void => {
        const answeredLine: string | null = this.askLine;
        this.ask = null;
        this.askLine = null;
        this.draw();
        resolve(value);
        // A question this screen did not send the line for (asked while it was away): from the answer on, the line reads
        // RUNNING, its commits wait, and what its task prints lands under its seat; its standing is read again after.
        if (this.busy === null && answeredLine !== null && value !== null && value !== '' && value.toLowerCase() !== 'n') {
          this.answeredGoing = { line: answeredLine, state: this.lines.find((line: ScriptLine): boolean => line.text === answeredLine)?.state ?? null, until: Date.now() + ANSWERED_GOING_MS };
          this.followStep = this.steps.find((step: ScriptStep): boolean => step.lines.some((line: ScriptLine): boolean => line.text === answeredLine))?.key ?? null;
          this.lines = this.lines.map((line: ScriptLine): ScriptLine => (line.text === answeredLine ? { ...line, running: ANSWERED_GOING } : line));
          this.steps = this.steps_derive(this.lines);
          this.draw();
        }
        if (this.answeredGoing !== null && this.answeredGoing.line === answeredLine) {
          this.answeredGoing_poll();
        } else if (this.busy === null) void this.standings_refresh().then((): void => this.draw());
      } };
      this.log_add(message, 'ask');
      // What stands is read again while the question stands: a plan may have made free things (a stack) to plan it.
      this.netSeat.nets_forget();
      this.draw();
      void this.vmSeat.vmsSeen_read();
    });
  }

  // ---------------------------------------------------------------- reading

  protected async script_read(): Promise<void> {
    // Held as being read for the whole of it, by this read until a later one takes the hold: see `reading`.
    const hold: object = {};
    this.reading = hold;
    try {
      await this.scriptText_read(this.edits.editSession);
    } finally {
      if (this.reading === hold) this.reading = null;
    }
  }

  /**
   * Reads the script at the path and what stands of each of its lines, and
   * makes them the screen's: unless, by the time an answer comes back, a
   * later edit session has begun (another script was opened meanwhile), in
   * which case nothing of this read is installed.
   *
   * @param session - The edit session the read is for.
   *
   * @example
   * await this.scriptText_read(this.edits.editSession);
   */
  protected async scriptText_read(session: number): Promise<void> {
    const path: string = this.path;
    let text: string = '';
    try {
      text = answerText_extract(await this.hooks.ask(`cat ${path_write(path)}`));
    } catch (error: unknown) {
      if (session === this.edits.editSession) this.log_add(`cat ${path}: ${error instanceof Error ? error.message : String(error)}`, 'note');
    }
    if (session !== this.edits.editSession) return;
    this.scriptSettings.script_set(path, this.settings_offered() ? text : '');
    const standings = await this.status_read(path);
    if (session !== this.edits.editSession) return;
    this.lines = this.accountsHeld_apply(lines_build(text, standings?.lines ?? [], this.scriptSettings.shown_is()));
    this.readText = text;
    this.stoodFor = new Map(this.lines.map((line: ScriptLine): [number, string] => [line.number, line.text]));
    this.draftRestored = null;
    // Edits kept from before the screen was left stand again, unsaved, over the script as read now (clause 6d).
    const draft: ScriptDraft | null = this.draftOffered;
    if (draft !== null && draft.path === this.path) {
      this.draftOffered = null;
      const edited = await this.status_read(this.path, draft.text);
      if (session !== this.edits.editSession) return;
      this.lines = this.accountsHeld_apply(lines_build(draft.text, edited?.lines ?? [], this.scriptSettings.shown_is()));
      this.edited = true;
      this.draftRestored = { at: new Date().toISOString(), edits: draft.edits, moved: draft.read !== text };
    }
    this.steps = this.steps_derive(this.lines);
    void this.vmSeat.vmsSeen_read();
    void this.chrisSeen_read();
  }

  /**
   * A user line stands done once CUBE holds its account, as its accounts were
   * read from it (a-change-is-a-loop, clause 5: the receipt is the render);
   * the host's records cannot say, so its standing alone reads ready. A
   * screen that reads no ChRIS leaves the lines as they stand.
   *
   * @param lines - The lines.
   * @returns The lines, a user line whose account CUBE holds standing done; the others as they were.
   */
  protected accountsHeld_apply(lines: ScriptLine[]): ScriptLine[] {
    return lines.map((line: ScriptLine): ScriptLine => {
      const parts = line_parse(line.text);
      if (parts.verb.join(' ') !== 'chris user add' || parts.subject === null || line.running !== null || line.state === 'done') return line;
      const live = this.chrisRow_get(lineOption_get(line.text, '--on') ?? '')?.live ?? null;
      if (live?.accounts == null || !live.accounts.some((one): boolean => one.username === parts.subject)) return line;
      return { ...line, state: 'done', detail: `in CUBE (checked ${live.at.slice(11, 16)} UTC)` };
    });
  }

  /**
   * The rail's steps from the lines: one per line, the user lines gathered.
   * A screen keyed by one machine narrows them to its lines and names them its way.
   *
   * @param lines - The script's lines.
   * @returns The steps.
   */
  protected steps_derive(lines: ReadonlyArray<ScriptLine>): ScriptStep[] {
    return steps_build(lines);
  }

  /** Whether VM BUILD's body carries the lock and the undoing (a screen with a TEARDOWN seat of its own says no). */
  protected undoing_shown(): boolean {
    return true;
  }

  /** A model from a quiet answer, for a screen built on this one. */
  protected model_take<T>(answer: QuietAnswer, kind: string, parse: (data: unknown) => { success: boolean; data?: T }): T | null {
    return answerModel_extract(answer, kind, parse);
  }

  /** The listings in a quiet answer, for a screen built on this one. */
  protected listings_take(answer: QuietAnswer): Listed[] {
    return answerListings_extract(answer);
  }

  /**
   * Where a script's lines stand: `play <path> --status`, each verb answering for its own line.
   *
   * @param path - The script.
   * @returns The model, or null when the session did not answer it.
   */
  protected async status_read(path: string, text: string | null = null): Promise<LineStandings | null> {
    // A setting still to be given: play would refuse, so nothing is asked and every line stands unread, in the script's own words.
    if (this.scriptSettings.missing_list().length > 0) return { lines: [] };
    const words: string = this.scriptSettings.words_get();
    try {
      // A script not written yet is read from the screen's own lines (`--text`), so its seats wear their states before the first act.
      const answer: QuietAnswer = await this.hooks.ask(`play ${path_write(path)} --status${text === null ? '' : ` --text=${arg_quote(text)}`}${words}`);
      // The values moved on while it was read: what it says is of others, and the read after this one says it.
      if (words !== this.scriptSettings.words_get()) return null;
      return answerModel_extract(answer, MANIFEST_STATUS_MODEL_KIND, (data: unknown) => manifestStatusModelSchema.safeParse(data));
    } catch (error: unknown) {
      this.log_add(`play ${path} --status: ${error instanceof Error ? error.message : String(error)}`, 'note');
      return null;
    }
  }

  /**
   * What runs of a VM, read from the tenancy, with when; null on a screen
   * that reads none (the script screen, which shows a script's lines and
   * nothing of a machine).
   *
   * @param _name - The VM.
   * @returns What runs, or null.
   */
  protected runs_get(name: string): VmRunsRead | null {
    return this.vmSeat.vmsSeen.get(name)?.stands ?? null;
  }

  /**
   * What runs of a VM's ChRIS, as `chris status` read it from the ChRIS;
   * null on a screen that reads none (the script screen).
   *
   * @param _vm - The VM.
   * @returns The row, or null.
   */
  protected chrisRow_get(vm: string): ChrisStatusRow | null {
    return this.chrisSeen.get(vm) ?? null;
  }

  /** Whether a declaring seat offers DECLARE beside BUILD: the script screen does (declaring is authoring there); a machine's own screen offers BUILD alone (a-change-is-a-loop, clause 3). */
  protected declareOffered(): boolean {
    return true;
  }

  /**
   * Whether the script's settings are a seat here (the script screen); a machine's own screen writes its values into its lines.
   *
   * @returns True where they are.
   *
   * @example
   * ```ts
   * if (this.settings_offered()) this.scriptSettings.script_set(path, text);
   * ```
   */
  protected settings_offered(): boolean {
    return true;
  }

  /** The script's text when it is not on the host yet, to read its standing from; null when the file is the script. */
  protected statusText_get(): string | null {
    // An edit not saved is the screen's own text: the standing is read of what the screen shows, so a difference is said
    // against what was declared in the operator's direction, never the file's.
    return this.edited ? script_render(this.lines, this.readText) : null;
  }

  /** Reads the script's standing again, after a line ran. */
  protected async standings_refresh(): Promise<void> {
    if (this.path === '') return;
    const standings = await this.status_read(this.path, this.statusText_get());
    if (standings === null) return;
    let fresh: ScriptLine[] = lines_build(script_render(this.lines, this.readText), standings.lines, this.scriptSettings.shown_is());
    // A line answered yes here stays RUNNING until its task is named, its state moves, or the bound passes (a-change-is-a-loop, clause 5c).
    let follow: boolean = false;
    const going = this.answeredGoing;
    if (going !== null) {
      const stood: ScriptLine | undefined = fresh.find((line: ScriptLine): boolean => line.text === going.line);
      if (stood === undefined || stood.running !== null || stood.state !== going.state || Date.now() > going.until) {
        this.answeredGoing = null;
        follow = stood?.running != null;
      } else {
        fresh = fresh.map((line: ScriptLine): ScriptLine => (line.text === going.line ? { ...line, running: ANSWERED_GOING } : line));
      }
    }
    this.lines = this.accountsHeld_apply(fresh);
    // What a deploy would do, and what stands of a network, are read again after any line: the line that ran may have changed them.
    this.chrisSeat.plans_forget();
    this.netSeat.nets_forget();
    this.steps = this.steps_derive(this.lines);
    this.stoodFor = new Map(this.lines.map((line: ScriptLine): [number, string] => [line.number, line.text]));
    if (this.followStep !== null && runningStep_find(this.steps) === undefined) this.followStep = null;
    // Its task named, the screen follows it as it does on opening: what it prints lands under its seat, and the lane says it runs.
    if (follow) this.running_follow();
    void this.standing_read();
    void this.vmSeat.vmsSeen_read();
    void this.chrisSeen_read();
  }

  /** What runs of each ChRIS the script names, as `chris status` read it from the ChRIS: USERS' accounts and CHRIS's runs, beside their lines, as on the VM controller. */
  protected chrisSeen: Map<string, ChrisStatusRow> = new Map();
  /** Whether `chris status` has answered once, so a ChRIS absent from it is known absent, not unread. */
  protected chrisSeenRead: boolean = false;
  /** When `chris status` last answered. */
  protected chrisSeenAt: string | null = null;

  /** Reads `chris status` when the script names a ChRIS, then redraws; a user line CUBE now holds reads done. */
  protected async chrisSeen_read(): Promise<void> {
    if (!this.lines.some((line: ScriptLine): boolean => line_parse(line.text).verb[0] === 'chris')) return;
    try {
      const model = answerModel_extract(await this.hooks.ask('chris status'), STRATUS_CHRIS_STATUS_MODEL_KIND, (data: unknown) => chrisStatusModelSchema.safeParse(data));
      if (model === null) return;
      this.chrisSeen = new Map(model.chris.map((row: ChrisStatusRow): [string, ChrisStatusRow] => [row.vm, row]));
      this.chrisSeenRead = true;
      this.chrisSeenAt = new Date().toISOString();
    } catch {
      return;
    }
    this.lines = this.accountsHeld_apply(this.lines);
    this.steps = this.steps_derive(this.lines);
    this.draw();
  }

  /** Reads the standing again until the line answered yes here is seen running, moved, or past its bound. */
  protected answeredGoing_poll(): void {
    // A screen that has been left reads nothing more and waits for nothing.
    if (this.left) return;
    this.timers.timeout_set('answered', ANSWERED_POLL_MS, (): void => {
      if (this.left || this.answeredGoing === null || this.path === '') return;
      void this.standings_refresh().then((): void => {
        if (this.left) return;
        this.draw();
        if (this.answeredGoing !== null) this.answeredGoing_poll();
      });
    });
  }

  /**
   * Follows the step whose task runs now with the session's own `wait`: its
   * log lands under the step as a RUN's would. Asked when a script opens and
   * by FOLLOW, never after a line ends, so a follow the operator stopped
   * stays stopped until they ask again.
   */
  protected running_follow(): void {
    const step: ScriptStep | undefined = runningStep_find(this.steps);
    if (step === undefined || step.running === null || step.running === ANSWERED_GOING || this.busy !== null) return;
    void this.line_send(`wait ${step.running}`, step.key);
  }

  /**
   * Reads the standing again a moment after a task-starting line was sent,
   * while it still holds the lane, so the seat wears the run.
   *
   * @param line - The line sent.
   */
  protected refresh_schedule(line: string): void {
    this.timers.timeout_set('refresh', 3_000, (): void => {
      if (this.busy?.line === line) void this.standings_refresh();
    });
  }

  /** Whose cost the header prices: the VMs the script declares (every VM before a script is open); a machine's own screen prices that machine. */
  protected costScope_get(): ReadonlyArray<string> | null {
    if (this.path === '') return null;
    return this.lines.map((line: ScriptLine) => line_parse(line.text)).filter((parts): boolean => parts.verb.join(' ') === 'vm new' && parts.subject !== null).map((parts): string => parts.subject as string);
  }

  /** What stands now: every declared VM's rate, from `vm cost` bare; a screen keyed by a machine reads it its way. */
  protected standing_read(): Promise<void> {
    return this.pricing.prices_read();
  }

  // ---------------------------------------------------------------- sending

  /**
   * Records a line entering the lane, clears stale receipts, and schedules task standing refresh when needed.
   *
   * @param line - The line being sent.
   * @param step - The step key, or null for a prompt line.
   * @param keepLog - Whether to preserve existing step log lines.
   */
  private lineStart_record(line: string, step: string | null, keepLog: boolean): void {
    this.busy = { line, step, since: Date.now() };
    this.busyOut = [];
    this.busyDeclined = false;
    const seat: string = step ?? this.view;
    // A line sent after a SAVE moves the seat on: SAVE's receipt is not what the seat now says.
    if (this.saved !== null && !line.startsWith('touch ')) this.saved = null;
    if (this.refusal?.view === seat) this.refusal = null;
    this.log_add(`stratus> ${line}`, 'sent');
    if (step !== null && !keepLog) this.stepLogs.set(step, []);
    if (step !== null) this.stepLogFrom.set(step, { line, at: new Date().toISOString() });
    if (line.startsWith('play ')) this.scriptSettings.play_follow();
    this.draw();
    // The line's own kind, not its seat's: a seat that declares and builds starts a task only with its build.
    if (step !== null && stepKind_isTask(stepKind_derive(line)) && !line.startsWith('wait ')) this.refresh_schedule(line);
  }

  /**
   * Settles the lane immediately after a line finishes before refreshing standings: flushes trailing output, records PULL or refusal receipts, and cues audio.
   *
   * @param line - The line that ran.
   * @param step - The step key, or null.
   * @param failed - Whether the line failed.
   * @param endWhy - The reason from `RunEnd.why`.
   * @param typedEnd - Whether `hooks.run` returned a structured `RunEnd`.
   */
  private lineFinish_settle(line: string, step: string | null, failed: boolean, endWhy: string, typedEnd: boolean): void {
    this.partial += this.plain.stream_end().replace(/\r/g, '');
    if (this.partial !== '') { this.log_add(this.partial, 'out'); this.partial = ''; }
    this.busy = null;
    // A refusal is said where its control stands, with why, and stays there until that seat sends again (a-change-is-a-loop, clauses 5 and 6).
    if (line === 'scripts pull') this.library.pulled_note(new Date().toISOString(), this.busyOut.filter((one: string): boolean => one.trim() !== '').slice(-6));
    if (failed || this.busyDeclined) this.refusal = { view: step ?? this.view, line, at: new Date().toISOString(), declined: this.busyDeclined, why: refusalWhy_derive(endWhy, typedEnd, this.busyOut) };
    this.hooks.voice.cue(failed ? 'redalert' : 'ack');
    if (failed) this.frame.logDrawer?.failure_mark();
  }

  /**
   * Sends a line: shown in the log as typed, run by the host, the script's
   * standing read again after.
   *
   * @param line - The line.
   * @param step - The step it belongs to, whose body shows its output; null for a typed line.
   * @param keepLog - Whether the step's output so far stays (the second line of a seat sent as one).
   * @returns Whether the line ended with no error.
   *
   * @example
   * ```ts
   * await this.line_send('vm status', null);
   * ```
   */
  public async line_send(line: string, step: string | null, keepLog: boolean = false): Promise<boolean> {
    if (this.busy !== null) {
      this.log_add(`busy: ${this.busy.line} is still running (STOP FOLLOWING frees the console; the line keeps running)`, 'note');
      return false;
    }
    this.lineStart_record(line, step, keepLog);
    let failed: boolean = false;
    let endWhy: string = '';
    let typedEnd: boolean = false;
    try {
      const outcome = runOutcome_normalize(await this.hooks.run(line));
      failed = outcome.failed;
      // A NO is the session's own word for how the line ended, never read off what was typed or printed.
      if (outcome.declined) this.busyDeclined = true;
      endWhy = outcome.endWhy;
      typedEnd = outcome.typedEnd;
    } catch (error: unknown) {
      failed = true;
      const said: string = error instanceof Error ? error.message : String(error);
      this.log_add(said, 'note');
      // The session's own reason is the refusal's why, on the seat, not only in the log.
      this.busyOut.push(said);
    } finally {
      this.lineFinish_settle(line, step, failed, endWhy, typedEnd);
      await this.standings_refresh();
      // A declaration sent moves what the price compares with: VM NEW's price is asked again of what now stands.
      const shown: ScriptStep | undefined = this.steps.find((each: ScriptStep): boolean => each.key === this.view);
      if (shown?.kind === 'vm new') this.pricing.stepCost_ask(shown.lines[0]?.text ?? '');
      this.draw();
      // A line run from the library (PULL, a touch into mine) may have changed what it lists.
      if (this.view === LIBRARY_VIEW) void this.library.library_read();
    }
    return !failed;
  }

  /**
   * BUILD on a seat that declares and builds: the declaration as the form
   * shows it, then the build, one after the other. A session that must be
   * raised for the build is raised first, so the password is asked before
   * anything is sent; a declaration the session refused builds nothing.
   *
   * @param declared - The `vm new` or `net new` line, as shown.
   * @param built - Its build line.
   * @param step - The seat.
   */
  protected async declaredBuild_send(declared: string, built: string, step: string): Promise<void> {
    if (this.hold_derive(built) === 'asks' && this.hooks.elevate_ask !== null) {
      const raised: boolean = await this.hooks.elevate_ask(built);
      if (!raised) return;
    }
    if (!(await this.line_send(declared, step))) return;
    if (await this.line_sendDone(built, step, true)) this.builtHere = step;
    this.draw();
  }

  /** Writes the working copy under `/scripts/mine/`, as the editor saves: a line, echoed and run. */
  protected async save_send(): Promise<void> {
    const copy: string = workingCopy_derive(this.path);
    if (!(await this.line_send(saveLine_compose(copy, script_render(this.lines, this.readText)), null))) return;
    this.saved = { path: copy, at: new Date().toISOString(), view: this.view };
    this.path = copy;
    this.edited = false;
    // The edits are written: the lines are read again from the copy, and what was typed on the way is done with.
    this.edits.editSession_begin();
    await this.script_read();
    this.draw();
    this.library.stale_mark();
  }

  // ---------------------------------------------------------------- drawing

  protected view_press(key: string): void {
    const step: ScriptStep | undefined = this.steps.find((each: ScriptStep): boolean => each.key === key);
    this.hooks.voice.pill(key === LIBRARY_VIEW ? 'LIBRARY' : step?.label ?? key);
    // A seat chosen by hand: counted apart from what is opened, so that a script's open still waiting on
    // its read chooses no seat over this one when it comes back, and nothing that is being read is stopped.
    this.chosen += 1;
    this.view = key;
    if (key === LIBRARY_VIEW && !this.library.libraryRead) void this.library.library_read();
    if (step?.kind === 'vm new') { void this.pricing.limits_need(); this.pricing.stepCost_ask(step.lines[0]?.text ?? ''); }
    this.draw();
  }

  /** The stage strip's title: the script's name; a screen keyed by a machine names the machine. */
  protected stageTitle_get(): string {
    return this.path === '' ? 'THE LIBRARY' : scriptName_derive(this.path).toUpperCase();
  }

  protected draw(): void {
    this.rail_draw();
    this.header_draw();
    this.frame.view_mark(this.view);
    const step: ScriptStep | undefined = this.steps.find((each: ScriptStep): boolean => each.key === this.view);
    this.frame.stageTitle.textContent = this.stageTitle_get();
    this.frame.stageNote.textContent = step === undefined ? (this.view === LIBRARY_VIEW ? 'SCRIPTS' : this.view === SETTINGS_VIEW ? 'SETTINGS' : '') : `${step.label}${this.stepState_words(step)}`;
    this.body_draw();
    this.strip_draw();
    this.parts.promptLabel.textContent = this.path === '' ? 'stratus ›' : `stratus ${scriptName_derive(this.path)} ›`;
    this.parts.input.disabled = this.busy !== null;
    this.root.dataset['busy'] = this.busy === null ? 'no' : 'yes';
    if (!this.left) document.title = this.title_get();
  }

  /**
   * Updates one step's seat button on the rail with its running/asking state and mark.
   *
   * @param step - The step.
   */
  private railSeat_update(step: ScriptStep): void {
    const seat: HTMLButtonElement | undefined = this.frame.views.get(step.key);
    if (seat === undefined) return;
    seat.dataset['state'] = step.state ?? 'none';
    // The seat runs when its task does, followed or not, and while a line of its own holds the lane.
    const running: boolean = this.stepRuns_is(step);
    // A seat whose line's question stands reads ASKING, never its last standing.
    const asking: boolean = this.ask !== null && this.askLine !== null && step.lines.some((line: ScriptLine): boolean => lineSent_is(line, this.askLine));
    // The one running breathes, as every busy thing here does; the colour says the rest.
    aliveSeat_set(seat, running || asking ? lineLook_make(asking) : null, SCRIPT_HEARD_KEY);
    seat.title = running || asking || step.state === null ? '' : STATE_WORDS[step.state].toLowerCase();
  }

  /** The rail: LIBRARY, then a seat per step wearing its state. */
  protected rail_draw(): void {
    const views: TakeoverView[] = [{ key: LIBRARY_VIEW, label: 'LIBRARY' }, ...(this.scriptSettings.shown_is() ? [{ key: SETTINGS_VIEW, label: 'SETTINGS' }] : []), ...this.steps.map((step: ScriptStep): TakeoverView => ({ key: step.key, label: step.label }))];
    const shown: string[] = [...this.frame.views.keys()];
    if (shown.length !== views.length || views.some((view: TakeoverView, index: number): boolean => shown[index] !== view.key)) this.frame.views_set(views);
    for (const step of this.steps) this.railSeat_update(step);
    // The seat under the brand: the script's name and source, as the controller shows its clusters.
    const seat: HTMLElement = this.frame.seat;
    seat.replaceChildren();
    if (this.path !== '') {
      const pill: HTMLElement = el('span', 'takeover-seat-pill', scriptName_derive(this.path).toUpperCase());
      pill.setAttribute('aria-current', 'true');
      seat.append(pill, el('span', 'ss-seat-source', scriptSource_derive(this.path).toUpperCase() || 'OUTSIDE THE LIBRARY'));
    }
  }

  protected header_draw(): void {
    const header: HTMLElement = this.parts.header;
    header.replaceChildren();
    const counts: StateCounts = states_count(this.lines);
    const standingWord: string = standingWord_derive(this.path, this.ask !== null, this.busy !== null, runningStep_find(this.steps), counts, this.scriptSettings.missing_list().length > 0);
    const condition: HTMLElement = el('section', 'tdc-head-condition');
    const pill: HTMLElement = el('div', 'tdc-condition');
    pill.dataset['condition'] = standingWord;
    pill.append(el('span', 'tdc-condition-label', 'THE SCRIPT'), el('span', 'tdc-condition-name', conditionShown_words(standingWord, counts)));
    const mode: HTMLElement | null = modeReadout_make(this.hooks.manage_is(), this.hooks.elevate_ask !== null);
    // The head rolled away takes this pill with it: the frame wears its own at the top while it is away.
    modeAway_show(this.frame, this.hooks.manage_is(), this.hooks.elevate_ask !== null);
    condition.append(pill, ...(mode === null ? [] : [mode]), el('div', 'tdc-condition-why', conditionWhy_text(this.path, this.library.scripts.length, this.library.sources.length, counts)));
    const chips: HTMLElement = el('div', 'tdc-chips');
    if (this.path !== '') chips.append(el('span', 'tdc-chip', scriptChip_text(this.path, this.edited)));
    condition.append(chips);
    const scriptRows: Array<[string, string]> = this.path === '' ? [['LIBRARY', '/scripts'], ['MINE', '/scripts/mine']] : [['NAME', scriptName_derive(this.path)], ['SOURCE', scriptSource_derive(this.path) || '—'], ['PATH', this.path]];
    header.append(condition, headSection_make('SCRIPT', scriptRows), ...(this.costScope_get()?.length === 0 ? [] : [this.costSection_make()]), this.runningSection_make(), headSection_make('LINES', [['DONE', String(counts.done)], ['CAN RUN', String(counts.ready)], ['CHANGED', String(counts.changed)], ['LATER', String(counts.notYet)]]));
  }

  /** The cost section, for a script with a machine to price: what stands now, and what the VM NEW step shown would add. */
  protected costSection_make(): HTMLElement {
    const standing: string = this.pricing.standingAt === null ? 'NOT READ YET' : this.pricing.standing === null ? 'NOT PRICED' : `${rate_words(this.pricing.standing, HOURS_PER_MONTH)} · READ ${this.pricing.standingAt.slice(11, 16)}`;
    const stepRate: VmCostRate | null = this.pricing.stepCost?.cost ?? null;
    const costRows: Array<[string, string]> = [['NOW', standing]];
    // What is declared, apart, when it is not what stands: declared, not built, it bills nothing yet.
    const declared: string = rate_words(this.pricing.declaredRate, HOURS_PER_MONTH);
    if (this.pricing.declaredRate !== null && declared !== rate_words(this.pricing.standing, HOURS_PER_MONTH)) costRows.push(['AS DECLARED', `${declared} · DIFFERS FROM WHAT RUNS`]);
    const stepShown: ScriptStep | undefined = this.steps.find((each: ScriptStep): boolean => each.key === this.view);
    if (stepShown?.kind === 'vm new') costRows.push([this.pricing.stepCost?.declared === true ? 'THIS STEP' : 'THIS STEP ADDS', stepRate === null ? '…' : rate_words(stepRate, HOURS_PER_MONTH)]);
    // Whose cost it is, named: the machine shown, the script's own machines, or every machine the tenancy runs.
    const scope: ReadonlyArray<string> | null = this.costScope_get();
    const whose: string = scope === null ? 'EVERY MACHINE' : scope.join(', ').toUpperCase();
    return headSection_make(`COST · LIST PRICE · ${whose}`, costRows, 0);
  }

  /** The running section: the line the lane holds, or the task running unfollowed, with STOP FOLLOWING or FOLLOW. */
  protected runningSection_make(): HTMLElement {
    const runningStep: ScriptStep | undefined = runningStep_find(this.steps);
    const running: Array<[string, string]> = runningRows_derive(this.busy, this.ask !== null, runningStep, this.answeredGoing?.line);
    const lanePills: HTMLElement[] = [];
    // While a question stands, the strip's STOP is the answer; the follow's stop waits for the line to go on.
    const playing: boolean = this.busy?.line.startsWith('play ') === true;
    if (this.busy !== null && this.ask === null && (playing || this.following_is())) {
      const stop: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet', playing ? 'STOP THE SCRIPT' : 'STOP FOLLOWING');
      stop.type = 'button';
      stop.title = playing ? 'Sends Ctrl-C: the lines after this one do not run; a task already started keeps running' : 'Sends Ctrl-C: stops following; the task keeps running';
      stop.addEventListener('click', (): void => { this.hooks.voice.pill(playing ? 'STOP THE SCRIPT' : 'STOP FOLLOWING'); this.log_add(playing ? '^C (the lines after this one do not run)' : '^C (stops following, not the task)', 'note'); this.hooks.stop(); });
      lanePills.push(stop);
    } else if (this.busy === null && runningStep?.running != null && runningStep.running !== ANSWERED_GOING) {
      const follow: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-plain', 'FOLLOW');
      follow.type = 'button';
      follow.title = `runs: wait ${runningStep.running}`;
      follow.addEventListener('click', (): void => { this.hooks.voice.pill('FOLLOW'); this.running_follow(); });
      lanePills.push(follow);
    }
    return headSection_make('RUNNING', running, -1, lanePills);
  }

  protected body_draw(): void {
    const body: HTMLElement = this.parts.body;
    body.replaceChildren();
    if (this.view === LIBRARY_VIEW) {
      body.dataset['view'] = 'library';
      body.append(...this.library.library_make());
      this.refusal_place();
      this.saved_place();
      this.strip.errand_place();
      return;
    }
    const step: ScriptStep | undefined = this.steps.find((each: ScriptStep): boolean => each.key === this.view);
    if (this.view === SETTINGS_VIEW && this.scriptSettings.shown_is()) {
      body.dataset['view'] = 'step';
      body.append(...this.scriptSettings.settings_make());
      this.refusal_place();
      this.strip.errand_place();
      return;
    }
    if (step === undefined) {
      body.dataset['view'] = 'library';
      body.append(empty_make('NO STEP', 'Open a script from the LIBRARY to see its steps.'));
      this.strip.errand_place();
      return;
    }
    body.dataset['view'] = 'step';
    body.append(...this.step_make(step));
    const log: HTMLElement | null = body.querySelector('.tdc-steplog');
    if (log !== null) log.scrollTop = log.scrollHeight;
    this.refusal_place();
    this.saved_place();
    this.edits.draft_place();
    this.strip.errand_place();
  }

  /** SAVE's receipt on whichever seat it was pressed from: the copy written, where and when, until the next edit. */
  protected saved_place(): void {
    if (this.edited || this.saved === null || this.saved.path !== this.path || this.saved.view !== this.view) return;
    const note: HTMLElement = el('div', 'tdc-note tdc-note-found ss-note-saved');
    note.append(el('span', 'tdc-note-title', `SAVED · ${this.saved.at.slice(11, 16)}`), el('span', 'tdc-prose', `Saved to ${this.saved.path}, your working copy on this host, and opened from there. Nothing was built or billed.`));
    const first: Element | null = this.parts.body.querySelector('section');
    if (first === null) this.parts.body.prepend(note);
    else first.insertBefore(note, first.children[1] ?? null);
  }

  /** The last refusal, on the seat it was pressed on: at the head of the seat's first section, beside what it refused. */
  protected refusal_place(): void {
    const refused = this.refusal;
    if (refused === null || refused.view !== this.view) return;
    const note: HTMLElement = el('div', 'tdc-note tdc-note-refused ss-note-refusal');
    if (refused.declined) {
      note.className = 'tdc-note tdc-note-found ss-note-refusal';
      note.append(el('span', 'tdc-note-title', `DECLINED · ${refused.at.slice(11, 16)}`), el('span', 'tdc-prose', 'You answered no. The line stopped and nothing was made or changed.'), el('span', 'tdc-prose tdc-quiet', refused.line));
    } else {
      note.append(el('span', 'tdc-note-title', `REFUSED · ${refused.at.slice(11, 16)}`), el('span', 'tdc-prose', refused.why), el('span', 'tdc-prose tdc-quiet', `${refused.line}: nothing was changed`));
    }
    const first: Element | null = this.parts.body.querySelector('section');
    if (first === null) this.parts.body.prepend(note);
    else first.insertBefore(note, first.children[1] ?? null);
  }

  /**
   * The errand's own bar, as a `path` ask borrows it beside a pane: the
   * question as its caption, one field, the verb that commits. The field is
   * hidden and emptied as it is read; the step never shows or keeps the word.
   * The question this page asked to raise the session (`about.raise`) is the
   * door instead, in the page's own words (takeover/raise.ts).
   *
   * @param ask - The hidden word asked.
   * @returns The bar.
   */
  protected errand_make(ask: OpenAsk): HTMLElement {
    return this.strip.errandPlain_make(ask);
  }

  /** How a line that would act is drawn in this session: asked, held, or standing. */
  protected hold_derive(line: string): ReadHold {
    return readHold_derive(line, this.hooks.manage_is(), this.hooks.elevate_ask !== null);
  }

  // ---------------------------------------------------------------- library

  // ---------------------------------------------------------------- steps

  protected step_make(step: ScriptStep): HTMLElement[] {
    const form: HTMLElement = section_make(`THE LINE · ${step.label}`, 'ss-col-form', step.lines.length === 1 ? `LINE ${step.lines[0]?.number ?? ''}` : `${step.lines.length} LINES`);
    const bodies: Record<ScriptStep['kind'], () => HTMLElement[]> = {
      'net new': (): HTMLElement[] => this.netSeat.netNew_make(step),
      'net build': (): HTMLElement[] => this.netSeat.netBuild_make(step),
      'vm new': (): HTMLElement[] => this.vmSeat.vmNew_make(step),
      'vm build': (): HTMLElement[] => this.vmSeat.vmBuild_make(step),
      'chris deploy': (): HTMLElement[] => this.chrisSeat.chrisDeploy_make(step),
      users: (): HTMLElement[] => this.usersSeat.users_make(step),
      other: (): HTMLElement[] => this.other_make(step),
    };
    form.append(...(this.scriptSettings.shown_is() ? this.rows.settled_make(step) : bodies[step.kind]()));
    const side: HTMLElement = this.side_make(step);
    const log: HTMLElement = this.log.stepLog_make(step);
    return [form, side, log];
  }

  /**
   * Builds the side column for a `chris deploy` step: what runs when deployed, the first-deploy side when read absent, or the step's state.
   *
   * @param step - The `chris deploy` step.
   * @param vm - The target VM name.
   * @returns The side column element.
   */
  private chrisDeploySide_make(step: ScriptStep, vm: string): HTMLElement {
    const chris: ChrisStatusRow | null = this.chrisRow_get(vm);
    if (chris !== null) return this.chrisSeat.chrisSide_make(step, chris);
    const absent: ChrisAbsence | null = this.chrisAbsent_read(vm);
    if (absent !== null) return this.chrisSeat.chrisFirstSide_make(step, vm, absent);
    return this.state_make(step);
  }

  /**
   * The column beside a step's form: what stands of what the step makes,
   * read against the line as it is now.
   *
   * @param step - The step.
   * @returns The column.
   *
   * @example
   * side.replaceWith(this.side_make(step));
   */
  protected side_make(step: ScriptStep): HTMLElement {
    if (step.kind === 'vm new') return this.vmSeat.cost_make(step);
    const vm: string = line_parse(step.lines[0]?.text ?? '').subject ?? '';
    if (step.kind === 'net new' || step.kind === 'net build') return this.netSeat.netSide_make(step, vm);
    if (step.kind === 'chris deploy') return this.chrisDeploySide_make(step, vm);
    if (step.kind === 'users') {
      const chris: ChrisStatusRow | null = this.chrisRow_get(this.usersVm_get(step));
      if (chris !== null) return this.usersSeat.usersSide_make(step, chris);
    }
    return this.state_make(step);
  }

  /** The line as it will run, and its state. */
  protected lineBox_make(line: ScriptLine): HTMLElement {
    // A line whose task runs, or the line in the lane, is RUNNING: its last standing waits for the run to end.
    const running: boolean = line.running !== null || lineSent_is(line, this.busy?.line);
    const asking: boolean = this.ask !== null && lineSent_is(line, this.askLine);
    // A line edited since its standing was read: its old standing is not its own; said as such.
    const edited: boolean = this.stoodFor.has(line.number) && this.stoodFor.get(line.number) !== line.text;
    const { suffix, stateText } = lineAppearance_derive(line, running, asking, edited);
    const box: HTMLElement = el('div', `ss-line ss-line-${suffix}`);
    const state: HTMLElement = running || asking ? aliveValue_make(lineLook_make(asking), { tag: 'span', className: 'ss-line-state', key: SCRIPT_HEARD_KEY }) : el('span', 'ss-line-state', stateText);
    box.append(state, el('code', 'tdc-mono ss-line-text', line.text));
    // An edited line's standing was read for its text before the edit: never said under it (it would read unchanged).
    if (line.detail !== '' && !edited) box.append(el('span', 'tdc-prose tdc-quiet ss-line-detail', line.detail));
    return box;
  }

  /** The step's state and what it says, as a side column. */
  protected state_make(step: ScriptStep): HTMLElement {
    const side: HTMLElement = section_make('STATE', 'ss-col-side');
    const words: Readonly<Record<LineState, string>> = {
      'not yet': 'This line needs something an earlier step makes. Run that step first.',
      ready: 'Everything this line needs is in place. It can run now.',
      done: 'Done. Running it again would change nothing.',
      changed: 'Something changed since this line last ran. Running it again shows the plan and price, and asks before anything is made.',
    };
    const declares: boolean = step.kind === 'net new' || step.kind === 'vm new';
    const missing: string[] = this.scriptSettings.missing_list();
    side.append(el('p', 'tdc-prose', this.stepRuns_is(step) ? 'This line is running now.' : missing.length > 0 ? `Not read yet. Fill in ${missing.join(' and ')} on SETTINGS first.` : step.state === null ? 'This line has no state to show. It runs each time the script does.'
      : declares && step.state === 'changed' ? 'This line differs from what is saved. DECLARE saves it as shown; BUILD shows the plan and asks before anything is made.' : words[step.state]));
    if (!this.stepRuns_is(step) && step.lines.length === 1 && (step.lines[0]?.detail ?? '') !== '') side.append(pairs_make([['WHY', step.lines[0]?.detail ?? '']]));
    const running: HTMLElement | null = this.runningNote_make(step);
    if (running !== null) side.append(running);
    side.append(this.edits.editedSlot_make());
    return side;
  }

  /** The note a step whose task runs now wears, or null. */
  protected runningNote_make(step: ScriptStep): HTMLElement | null {
    if (step.running === null) return null;
    const note: HTMLElement = el('div', 'tdc-note ss-note-running');
    note.append(el('span', 'tdc-note-title', 'RUNNING NOW'), pairs_make([['TASK', step.running]]), el('span', 'tdc-prose', 'This line runs as a background task. LEAVE or STOP FOLLOWING frees the console and the task keeps running. Reopen the script, or press FOLLOW in the header, to follow it again.'));
    return note;
  }

  /** Redraws the line's box and the header after an edit, without losing the field's focus. */
  protected lineShown_redraw(line: ScriptLine): void {
    const text: HTMLElement | null = this.parts.body.querySelector(`.ss-line[data-line='${line.number}'] .ss-line-text`);
    if (text !== null) text.textContent = line.text;
    // Each pill says what pressing it would do as it said when it was drawn: refused, asking first, or sending.
    const run: HTMLButtonElement | null = this.parts.body.querySelector(`.ss-run[data-line='${line.number}']`);
    if (run !== null) run.title = this.rows.runTitle_derive(line.text);
    const build: HTMLButtonElement | null = this.parts.body.querySelector(`.ss-build[data-line='${line.number}']`);
    if (build !== null) build.title = this.rows.buildTitle_derive(line.text, build.dataset['build'] ?? '');
    this.header_draw();
  }

  /** Whether an edit is offered SAVE apart (the script screen); a screen whose commit writes the script first offers none. */
  protected saveOffered(): boolean {
    return true;
  }

  /** Whether the seat's declaration is held by this host alone (the VM controller reads it from the row); false where nothing says. */
  protected declaredHere_is(_step: ScriptStep): boolean {
    return false;
  }

  protected cost_redraw(): void {
    const box: HTMLElement | null = this.parts.body.querySelector('.ss-cost');
    const step: ScriptStep | undefined = this.steps.find((each: ScriptStep): boolean => each.key === this.view);
    if (box !== null && step !== undefined) this.pricing.cost_fill(box, step);
  }

  /** The VM a USERS seat's accounts are on: its lines' `--on`, else the one the screen shows. */
  protected usersVm_get(step: ScriptStep): string {
    return step.lines.map((line: ScriptLine): string | null => lineOption_get(line.text, '--on')).find((on): on is string => on !== null && on !== '') ?? '';
  }

  /**
   * Whether no ChRIS is deployed on a VM, as read: when, or null when one
   * stands or nothing was read yet.
   *
   * @param vm - The VM.
   * @returns When it was read absent, or null.
   */
  protected chrisAbsent_read(vm: string): ChrisAbsence | null {
    if (!this.chrisSeenRead || this.chrisSeen.has(vm)) return null;
    return { at: this.chrisSeenAt };
  }

  /**
   * Shows a plan that has come back, where the seat says what a deploy
   * would do, and nowhere else: the seat is not drawn again, so a field
   * being typed in while the plan was read is left as it is. A plan for a
   * text the line has since moved on from is kept for when the line reads
   * so again, and shows nothing now.
   *
   * @param text - The deploy line the plan was read for.
   *
   * @example
   * this.chrisSeat.chrisPlans.set(text, plan);
   * this.chrisPlan_show(text);
   */
  protected chrisPlan_show(text: string): void {
    const step: ScriptStep | undefined = this.steps.find((each: ScriptStep): boolean => each.key === this.view);
    const line: ScriptLine | undefined = step?.lines[0];
    const note: Element | null = this.parts.body.querySelector('.ss-note-deploy');
    if (line === undefined || note === null || line.text !== text) return;
    note.replaceWith(this.chrisSeat.chrisPlanNote_make(line));
  }

  /**
   * Why a user line would be refused for its ChRIS, as `chris status` read
   * it: none deployed where the account would go, or more than one with no
   * `--on`; null when one stands or nothing was read yet.
   *
   * @param on - The line's `--on`, or empty.
   * @returns The refusal's words for ADD, or null.
   */
  protected userAddChris_why(on: string): string | null {
    if (!this.chrisSeenRead) return null;
    if (on !== '') return this.chrisSeen.has(on) ? null : `NO CHRIS ON ${on.toUpperCase()}`;
    return this.chrisSeen.size === 0 ? 'NO CHRIS' : this.chrisSeen.size > 1 ? 'WHICH CHRIS' : null;
  }

  protected other_make(step: ScriptStep): HTMLElement[] {
    const line: ScriptLine = step.lines[0] as ScriptLine;
    // A line with no form parses its verb as one word: a VM's teardown line is read by its words.
    const words: string[] = words_split(line.text);
    // A VM's teardown line says what it would undo and what it stops billing, as its VM NEW seat does.
    if (words[0] === 'vm' && words[1] === 'teardown' && words[2] !== undefined) {
      const vm: string = words[2];
      const row: VmStatusRow | null = this.vmSeat.vmsSeen.get(vm) ?? null;
      const machineStands: boolean = row === null || (row.stands != null ? row.stands.vcpu !== null : row.state === 'built');
      // loop: ss-vm-teardown
      return [this.rows.lineBoxNumbered_make(line), this.rows.runRow_make(step, line), this.vmSeat.vmGoes_make(vm, machineStands, row === null || row.state !== 'gone')];
    }
    // A VM's lock line says what it writes: the lock, kept in the tenancy; nothing is removed, and the teardown after it asks.
    if (words[0] === 'vm' && words[1] === 'protect' && words[2] !== undefined) {
      const off: boolean = words[3] === 'off';
      // loop: ss-vm-protect
      return [this.rows.lineBoxNumbered_make(line), this.rows.runRow_make(step, line), el('p', 'tdc-prose', off ? `Removes protection from ${words[2]}. Nothing is torn down; a later teardown still asks first and shows what goes and what still bills.` : `Protects ${words[2]}: teardown is blocked until you unprotect it (\`vm protect ${words[2]} off\`). Nothing else changes.`)];
    }
    // loop: ss-line-run
    return [this.rows.lineBoxNumbered_make(line), this.rows.runRow_make(step, line), el('p', 'tdc-prose tdc-quiet', 'This command has no form here; the line runs as written. If it normally asks before acting, it asks here too. Its output appears in THE STEP\'S OUTPUT.')];
  }

  // -------------------------------------------------------------- the strip

  protected strip_draw(): void {
    this.strip.strip_paint();
  }

  // ---------------------------------------------------------------- the log

  protected log_add(text: string, kind: 'sent' | 'out' | 'ask' | 'answer' | 'note'): void {
    this.log.log_write(text, kind);
  }

}
