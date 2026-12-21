/**
 * @file The VM controller: the script screen keyed by one virtual machine
 * (docs/stratus.adoc, D17 revised). Its door is MACHINES: every VM the
 * tenancy runs, as `ls` shows a folder, with + NEW (the operator, 2026-11-03).
 * The gutter carries a pill per VM and + NEW; a machine opens on MACHINE, what
 * it is and what is on it, then its lines as seats, SIZE (its `vm new` with
 * the `vm build` after it: DECLARE and BUILD), CHRIS, USERS, and TEARDOWN,
 * which is no line but the VM's own undoing. A build line standing apart from
 * its declaration keeps a BUILD seat of its own. A VM this session
 * can only see (found in the tenancy, or taken over from it, its SSH key kept
 * by the session that built it) stands with MACHINE and TEARDOWN alone. The
 * header is the machine's facts. Underneath, the script stays the truth: a VM
 * opened from the library shows its script's lines; one the host keeps with
 * no script in the library gets its script synthesized from its record and
 * written under `/scripts/mine/` at the first act; one started from nothing
 * composes its lines as the operator goes, so what the screen leaves behind
 * replays to where they got to.
 *
 * Built on the script screen's bodies, which are the same forms over the
 * same lines; this file holds what differs.
 *
 * Key components:
 * - `VmScreen`: the controller; its door is TRUSTED DOMAINS, the machines
 *   with the clusters and hosts read beside them (`hosts.ts`).
 *
 * Typical usage:
 * ```ts
 * const screen: VmScreen = new VmScreen(hooks, clusterOpen);
 * await screen.vm_open('');
 * ```
 *
 * Dependencies: the script screen (`ScriptScreen`) and the session's hooks;
 * the owners it holds take its face (`face.ts`).
 */
import { type ChrisStatusRow, type PromptKind, type VmStatusRow, type VmStepEvent, chrisStatusModelSchema, STRATUS_CHRIS_STATUS_MODEL_KIND, STRATUS_VM_STATUS_MODEL_KIND, vmStatusModelSchema, path_write, STRATUS_PROMPT_PURPOSES, VM_NAME } from '@fnndsc/menu';

import { VmAccounts } from './accounts.js';
import { VmBuild } from './build.js';
import { ChrisDeploy } from './deploy.js';
import type { VmFace } from './face.js';
import { DomainReads } from './hosts.js';
import { readingTransient_make, VmMachines, VmTypes } from './machines.js';
import { FACTS_KEY, MACHINES_KEY, NEW_KEY, READING_KEY, SERVICES_KEY, TEARDOWN_KEY, TYPE_KEY, VM_SEAT_LABELS, vmCondition_derive, vmKeyless_is, vmLines_filter, vmNewLine_compose, vmScript_append, vmScript_complete, vmScript_synthesize } from './model.js';
import { VmNew } from './newMachine.js';
import { NET_DEFAULT, duration_text } from './parts.js';
import { VmPasswords } from './passwords.js';
import { ChrisSettings } from './profiles.js';
import { BUILD_PHASES, buildQuestion_plain, chrisQuestion_plain, type BuildQuestion } from './run.js';
import { VmServices } from './services.js';
import { VmTeardown } from './teardown.js';
import type { Listed, ParsedModel } from '../../calypso/answerModel.js';
import { HOURS_PER_MONTH } from '../controller/model.js';
import { saveLine_compose } from '../edit/line.js';
import type { QuietAnswer, ScriptHooks, VmRunsRead, ChrisAbsence } from '../script/hooks.js';
import { ASK_UNNAMED, line_parse, lines_build, rate_words, runningStep_find, script_render, steps_build, workingCopy_derive, type BuildWould, type ScriptLine, type ScriptStep, type AskAbout } from '../script/model.js';
import { ScriptScreen } from '../script/screen.js';
import { el } from '../takeover/el.js';
import { modeAway_show, type TakeoverView } from '../takeover/frame.js';
import { headSection_make } from '../takeover/sections.js';
import { modeReadout_make, type ReadHold } from '../takeover/tier.js';

/** The order the VM's seats stand in, whatever order the script's lines come. */
const SEAT_ORDER: ReadonlyArray<string> = ['SPEC', 'BUILD', 'SERVICES', 'CHRIS', 'USERS', 'TEARDOWN'];

/** The seats the gutter does not show: a ChRIS's accounts stand on CHRIS (the operator, 2026-11-07). */
const SEATS_UNSHOWN: ReadonlyArray<string> = ['USERS'];

/** The VM controller. */
export class VmScreen extends ScriptScreen {
  /** What the controller's owners read of it and do on it: see face.ts. Built before them. */
  private readonly vmFace: VmFace = VmScreen.vmFace_make(this);
  /** The clusters and hosts read beside the machines: the Trusted Domains not on a VM. */
  private readonly domains: DomainReads = new DomainReads(this.vmFace, (text: string): void => { this.log_add(text, 'note'); }, (take: () => void): void => { this.domains_land(take); });
  /** MACHINES, and MACHINE for a machine this session can only see. */
  private readonly machines: VmMachines = new VmMachines(this.vmFace);
  /** TYPE: what kind a new Trusted Domain is, its first decision. */
  private readonly types: VmTypes = new VmTypes(this.vmFace);
  /** NEW · SPEC: a new machine's name, network and line. */
  private readonly newMachine: VmNew = new VmNew(this.vmFace);
  /** SERVICES. */
  private readonly services: VmServices = new VmServices(this.vmFace);
  /** PROFILE and the settings on CHRIS. */
  private readonly settings: ChrisSettings = new ChrisSettings(this.vmFace);
  /** The CHRIS seat and the deploy as one run. */
  private readonly deploy: ChrisDeploy = new ChrisDeploy(this.vmFace);
  /** ITS USERS. */
  private readonly accounts: VmAccounts = new VmAccounts(this.vmFace);
  /** An account's password, set in its row. */
  private readonly passwords: VmPasswords = new VmPasswords(this.vmFace);
  /** SIZE and the build as one run. */
  private readonly build: VmBuild = new VmBuild(this.vmFace);
  /** TEARDOWN. */
  private readonly teardown: VmTeardown = new VmTeardown(this.vmFace);

  /**
   * The face the controller's owners reach it through: each read a getter
   * over the controller's field as it stands, each act its own method on it.
   *
   * @param screen - The controller.
   * @returns Its face.
   */
  private static vmFace_make(screen: VmScreen): VmFace {
    return {
      model_take: <T>(answer: QuietAnswer, kind: string, parse: (data: unknown) => ParsedModel<T>): T | null => screen.model_take(answer, kind, parse),
      get accounts(): VmFace['accounts'] { return screen.accounts; },
      acting_is: (): boolean => screen.acting_is(),
      get build(): VmFace['build'] { return screen.build; },
      get busy(): VmFace['busy'] { return screen.busy; },
      chrisAbsent_read: (vm: string): ChrisAbsence | null => screen.chrisAbsent_read(vm),
      chrisRow_get: (vm: string): ChrisStatusRow | null => screen.chrisRow_get(vm),
      get chrisSeat(): VmFace['chrisSeat'] { return screen.chrisSeat; },
      declaredBuild_send: (declared: string, built: string, step: string): Promise<void> => screen.declaredBuild_send(declared, built, step),
      get edited(): VmFace['edited'] { return screen.edited; },
      set edited(value: VmFace['edited']) { screen.edited = value; },
      editedSeats_get: (): string[] => screen.editedSeats_get(),
      get edits(): VmFace['edits'] { return screen.edits; },
      header_draw: (): void => { screen.header_draw(); },
      hold_derive: (line: string): ReadHold => screen.hold_derive(line),
      get hooks(): VmFace['hooks'] { return screen.hooks; },
      get left(): VmFace['left'] { return screen.left; },
      line_send: (...args: Parameters<VmFace['line_send']>): Promise<boolean> => screen.line_send(...args),
      get lines(): VmFace['lines'] { return screen.lines; },
      get logOpen(): VmFace['logOpen'] { return screen.logOpen; },
      logOpen_set: (open: boolean): void => { screen.logOpen_set(open); },
      new_build: (): Promise<void> => screen.new_build(),
      get parts(): VmFace['parts'] { return screen.parts; },
      get passwords(): VmFace['passwords'] { return screen.passwords; },
      get path(): VmFace['path'] { return screen.path; },
      get pricing(): VmFace['pricing'] { return screen.pricing; },
      get refusal(): VmFace['refusal'] { return screen.refusal; },
      get rows(): VmFace['rows'] { return screen.rows; },
      runningNote_make: (step: ScriptStep): HTMLElement | null => screen.runningNote_make(step),
      runs_get: (name: string): VmRunsRead | null => screen.runs_get(name),
      save_send: (): Promise<void> => screen.save_send(),
      screen_draw: (): void => { screen.draw(); },
      get settings(): VmFace['settings'] { return screen.settings; },
      get steps(): VmFace['steps'] { return screen.steps; },
      set steps(value: VmFace['steps']) { screen.steps = value; },
      steps_derive: (lines: ReadonlyArray<ScriptLine>): ScriptStep[] => screen.steps_derive(lines),
      get timers(): VmFace['timers'] { return screen.timers; },
      get view(): VmFace['view'] { return screen.view; },
      view_press: (key: string): void => { screen.view_press(key); },
      get vm(): VmFace['vm'] { return screen.vm; },
      vmRow_get: (): VmStatusRow | null => screen.vmRow_get(),
      get vmSeat(): VmFace['vmSeat'] { return screen.vmSeat; },
      vm_open: (name: string): Promise<void> => screen.vm_open(name),
      get vms(): VmFace['vms'] { return screen.vms; },
      get clusters(): VmFace['clusters'] { return screen.domains.clusters; },
      get hosts(): VmFace['hosts'] { return screen.domains.hosts; },
      hosts_read: (): Promise<void> => screen.domains.hosts_read(),
      cluster_open: (name: string): void => { screen.cluster_open(name, false); },
      vmNew_open: (): void => { screen.vmNew_open(); },
      clusterNew_open: (): void => { screen.cluster_open('', true); },
    };
  }

  /** The VMs the host keeps, as `vm status` reads them. */
  private vms: VmStatusRow[] = [];
  /** The VM shown; `''` for one not yet named. */
  private vm: string = '';
  /** Whether the script shown is not on the host yet (synthesized from the record, or composed here). */
  private unsaved: boolean = false;
  /** What runs of the machine's ChRIS, as `chris status` read it from the ChRIS; null when none is deployed or it was not read. */
  private chrisRow: ChrisStatusRow | null = null;
  /** Whether the operator stopped following a task: then the screen does not follow it again by itself. */
  private followDeclined: boolean = false;
  /** Whether TYPE chose a VM for the new Trusted Domain: then its NEW · SPEC stands in the gutter. */
  private vmChosen: boolean = false;

  /**
   * @param hooks - What the screen reaches of the session.
   * @param clusterOpen - Opens the cluster controller on a cluster, or on its NEW when `onNew`; absent, a cluster row opens nothing.
   */
  constructor(hooks: ScriptHooks, private readonly clusterOpen: ((name: string, onNew: boolean) => void) | null = null) {
    super(hooks, {
      id: 'vm-controller',
      className: 'td-controller script-screen vm-controller',
      brand: { name: 'STRATUS', sub: 'VM · OCI', mark: true },
      banner: 'STRATUS • VM',
      stage: { title: 'THE MACHINE', note: 'VM' },
      log: { title: 'VM LOG', note: 'THE SESSION\'S LINES · TYPE BELOW' },
      labels: { views: 'The machine', log: 'VM log' },
      seatLabel: 'The machines',
    });
    this.logFold_install();
  }

  /** The label of the seat shown, so the view follows it when its key changes (a template seat gaining its line). */
  private viewLabel: string = '';

  /** Whether the VM LOG is open: shut by default to its newest line (the operator, 2026-11-07). */
  private logOpen: boolean = false;

  /** The VM LOG folds: its strip opens and shuts it; shut, it shows its newest line. */
  private logFold_install(): void {
    const strip: HTMLElement | null = this.frame.logTitle.parentElement;
    if (strip === null) return;
    strip.classList.add('vm-log-strip');
    strip.setAttribute('role', 'button');
    strip.tabIndex = 0;
    const toggle = (): void => { this.hooks.voice.pill(this.logOpen ? 'SHUT' : 'OPEN'); this.logOpen_set(!this.logOpen); };
    strip.addEventListener('click', toggle);
    strip.addEventListener('keydown', (event: KeyboardEvent): void => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggle(); } });
    this.logOpen_set(false);
  }

  /**
   * Opens or shuts the VM LOG.
   *
   * @param open - Whether it is open.
   */
  private logOpen_set(open: boolean): void {
    this.logOpen = open;
    const stage: HTMLElement | null = this.frame.log.parentElement;
    if (stage !== null) stage.dataset['vmLog'] = open ? 'open' : 'shut';
    this.frame.logNote.textContent = open ? 'THE SESSION\'S LINES · TYPE BELOW · PRESS TO SHUT' : 'THE NEWEST LINE · PRESS TO OPEN';
    this.frame.logTitle.parentElement?.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) this.parts.log.scrollTop = this.parts.log.scrollHeight;
  }

  /** Draws the screen: the seat shown, kept where the operator was in it. */
  protected override draw(): void {
    // A redraw of the seat shown keeps where the operator is in it: a row pressed stays in view through its act.
    // The seat's own panes scroll and are made again at each draw: each one's scroll is carried to its new self, by its classes.
    const same: boolean = this.drawnView === this.view;
    const kept: Map<string, number> = new Map();
    for (const one of this.parts.body.querySelectorAll<HTMLElement>('.tdc-section')) if (one.scrollTop > 0) kept.set(one.className, one.scrollTop);
    super.draw();
    if (same) for (const one of this.parts.body.querySelectorAll<HTMLElement>('.tdc-section')) { const top: number | undefined = kept.get(one.className); if (top !== undefined) one.scrollTop = top; }
    this.drawnView = this.view;
  }

  /** The seat the last draw showed: a redraw of the same seat keeps its scroll. */
  private drawnView: string | null = null;

  /** The VM shown, or `''` for a new one. */
  public vm_get(): string {
    return this.vm;
  }

  /**
   * A VM's row as its teardown sends it, step by step: replaced in the list
   * and drawn, so the blocks go as the steps do without asking.
   *
   * @param row - The row.
   */
  public row_take(row: VmStatusRow): void {
    const at: number = this.vms.findIndex((each: VmStatusRow): boolean => each.name === row.name);
    if (at >= 0) this.vms[at] = row;
    else this.vms.push(row);
    this.draw();
  }

  /** The machines the host keeps, by name, as last read. */
  public vms_get(): ReadonlyArray<string> {
    return this.vms.map((row: VmStatusRow): string => row.name);
  }

  /**
   * Opens the controller on a VM, or on a new one.
   *
   * @param name - The VM, or `''` to start one.
   */
  public async vm_open(name: string): Promise<void> {
    // Held as being read until the machine's script is the screen's, by this open until a later one takes
    // the hold: see `reading`. Meanwhile READING is the seat: nothing to press until the tenancy answers.
    const hold: object = {};
    this.reading = hold;
    this.view = READING_KEY;
    this.screen_show();
    this.draw();
    const mine: number = ++this.opening;
    let latest: boolean = false;
    try {
      latest = await this.vm_openHeld(name, mine);
    } finally {
      if (this.reading === hold) this.reading = null;
      // An open that threw leaves no seat chosen: the door, never READING with nothing coming.
      if (mine === this.opening && this.view === READING_KEY) { this.view = this.domains_any() ? MACHINES_KEY : TYPE_KEY; this.draw(); }
    }
    // Drawn while it was being read, the fields were held; drawn again now, they are the machine's to edit.
    // (Not when another machine was opened meanwhile: the screen is that one's to draw.)
    if (latest) this.draw();
  }

  /**
   * Reads a machine, or starts a new one, and makes its script the screen's.
   *
   * @param name - The VM, or `''` to start one.
   * @param mine - This open's place in the count of opens.
   * @returns Whether this open is still the latest when it ends. When
   *   another machine was opened while this one was being read, nothing of
   *   this one is installed after that point, and false is returned.
   *
   * @example
   * const latest: boolean = await this.vm_openHeld('store', mine);
   */
  private async vm_openHeld(name: string, mine: number): Promise<boolean> {
    // Machines, clusters and hosts asked together; with no machine, READING holds until a Trusted Domain is read or every read answered (never TYPE over one).
    const others: Promise<void> | null = name === '' ? this.domains.others_read((): boolean => this.domains_any()) : null;
    await this.vms_read(); if (others !== null && this.vms.length === 0) await others;
    // Another machine was opened while the roster was being read: this one selects nothing.
    if (mine !== this.opening) return false;
    this.vm = name;
    // A machine opened, or opened again: what was typed into the script before is not this one's.
    this.edits.editSession_begin();
    const session: number = this.edits.editSession;
    this.stepLogs.clear();
    if (name === '') {
      this.emptyOpen_apply();
      return true;
    }
    const opened: VmStatusRow | null = this.vms.find((each: VmStatusRow): boolean => each.name === name) ?? null;
    const keyless: boolean = vmKeyless_is(opened);
    const path: string | null = keyless ? null : await this.vmScript_find(name);
    // Another machine was opened while this one's script was being looked for: the screen is that one's.
    if (!this.openSession_stands(session, mine)) return false;
    if (keyless) {
      this.keylessOpen_apply();
    } else if (path !== null) {
      this.path = path;
      this.unsaved = false;
      this.edited = false;
      await this.script_read();
      if (!this.openSession_stands(session, mine)) return false;
    } else {
      const text: string = this.synthesizedOpen_prepare(name);
      const standings = await this.status_read(this.path, text);
      if (!this.openSession_stands(session, mine)) return false;
      this.lines = lines_build(text, standings?.lines ?? []);
    }
    this.openedState_reset(name);
    return true;
  }

  /**
   * Checks whether the given edit session and open counter still match the screen's active open.
   *
   * @param session - The edit session number captured at the start of the open.
   * @param mine - The open counter captured at the start of the open.
   * @returns True when no newer open or edit session has superseded this one.
   */
  private openSession_stands(session: number, mine: number): boolean {
    return session === this.edits.editSession && mine === this.opening;
  }

  /**
   * Resets the controller to the TRUSTED DOMAINS listing (or TYPE when the tenancy holds none) when opening `''`.
   */
  private emptyOpen_apply(): void {
    this.path = '';
    this.lines = [];
    this.unsaved = false;
    this.edited = false;
    this.newMachine.form_reset(this.vms.find((row: VmStatusRow): boolean => row.spec !== null)?.spec?.net ?? NET_DEFAULT);
    // The price shown is the new machine's, never the last machine's.
    this.pricing.step_forget();
    this.steps = this.steps_derive(this.lines);
    this.vmChosen = false;
    // The door shows what is there first, as a folder does; + NEW is beside it. With nothing there, the new one's TYPE.
    this.view = this.domains_any() ? MACHINES_KEY : TYPE_KEY;
    this.draw();
    void this.pricing.limits_need();
    void this.standing_read();
  }

  /**
   * Clears script state when opening a found or keyless machine that cannot be edited from this host.
   */
  private keylessOpen_apply(): void {
    this.path = '';
    this.lines = [];
    this.unsaved = false;
    this.edited = false;
  }

  /**
   * Prepares `/scripts/mine/<name>.mise` as an unsaved script synthesized from the machine's current record.
   *
   * @param name - The VM name.
   * @returns The synthesized script text.
   */
  private synthesizedOpen_prepare(name: string): string {
    const row: VmStatusRow | null = this.vms.find((each: VmStatusRow): boolean => each.name === name) ?? null;
    this.path = `/scripts/mine/${name}.mise`;
    this.unsaved = true;
    this.edited = false;
    return row === null ? `${vmNewLine_compose(name, NET_DEFAULT)}\nvm build ${name}\n` : vmScript_synthesize(row);
  }

  /**
   * Resets per-machine seat state, selects the initial view, draws, and kicks off background reads after opening a VM.
   *
   * @param name - The VM name opened.
   */
  private openedState_reset(name: string): void {
    this.steps = this.steps_derive(this.lines);
    // A machine opens on its SIZE; a line running takes the seat it runs in; one this session can only see, on what it is.
    this.view = runningStep_find(this.steps)?.key ?? this.steps.find((step: ScriptStep): boolean => step.label === 'SPEC')?.key ?? this.steps[0]?.key ?? FACTS_KEY;
    this.build.machine_take(name);
    this.followDeclined = false;
    this.chrisRow = null;
    // An account's pending change is the machine's it was written on.
    this.accounts.machine_take(name);
    this.passwords.machine_take();
    this.draw();
    void this.pricing.limits_need();
    void this.standing_read();
    void this.chris_read();
    this.running_follow();
  }

  /** The title the tab wears. */
  public override title_get(): string {
    return `${vmCondition_derive(this.vmRow_get(), this.busy !== null)} · ${this.vm === '' ? 'NEW VM' : this.vm}`;
  }

  // ---------------------------------------------------------------- reading

  /** `chris status <vm>`, what runs of the machine's ChRIS, read from it: CHRIS and USERS render it. */
  private async chris_read(): Promise<void> {
    const row: VmStatusRow | null = this.vmRow_get();
    if (row === null || row.chris === null || row.chris === undefined || vmKeyless_is(row)) { this.chrisRow = null; return; }
    try {
      const model = this.model_take(await this.hooks.ask(`chris status ${this.vm}`), STRATUS_CHRIS_STATUS_MODEL_KIND, (data: unknown) => chrisStatusModelSchema.safeParse(data));
      this.chrisRow = model?.chris.find((one: ChrisStatusRow): boolean => one.vm === this.vm) ?? null;
    } catch {
      this.chrisRow = null;
    }
    // The accounts just read are a user line's receipt: its seat reads done once CUBE holds the account.
    this.lines = this.accountsHeld_apply(this.lines);
    this.steps = this.steps_derive(this.lines);
    this.draw();
  }

  /** The machine's own ChRIS is read by `chris_read`; the script screen's every-ChRIS read is not asked here. */
  protected override async chrisSeen_read(): Promise<void> {
    return;
  }

  /** What runs of the machine's ChRIS, for CHRIS and USERS. */
  protected override chrisRow_get(vm: string): ChrisStatusRow | null {
    return this.chrisRow !== null && this.chrisRow.vm === vm ? this.chrisRow : null;
  }

  /** No ChRIS on this machine, as `vm status` read its tag; unread, nothing is said. */
  protected override chrisAbsent_read(vm: string): ChrisAbsence | null {
    const row: VmStatusRow | null = this.vmRow_get();
    if (row === null || vm !== this.vm || (row.chris !== null && row.chris !== undefined)) return null;
    return { at: row.stands?.at ?? null };
  }

  /** A user line on this machine is refused when `vm status` reads no ChRIS on it; unread, nothing is said. */
  protected override userAddChris_why(_on: string): string | null {
    const row: VmStatusRow | null = this.vmRow_get();
    if (row === null) return null;
    return row.chris === null || row.chris === undefined ? `NO CHRIS ON ${this.vm.toUpperCase()}` : null;
  }

  /** The machine's USERS are on the machine shown. */
  protected override usersVm_get(_step: ScriptStep): string {
    return this.vm;
  }

  /** How many times the roster has been asked for: an answer is taken only if it is to the latest ask. */
  private vmsAsked: number = 0;

  /** `vm status`, for the pills and the header. */
  private async vms_read(): Promise<void> {
    // The roster shown is the latest one asked for: an older answer that comes back after a newer is not put over it.
    const mine: number = ++this.vmsAsked;
    try {
      const answer: QuietAnswer = await this.hooks.ask('vm status');
      const model = this.model_take(answer, STRATUS_VM_STATUS_MODEL_KIND, (data: unknown) => vmStatusModelSchema.safeParse(data));
      if (model !== null && mine === this.vmsAsked) this.vms = model.vms;
    } catch (error: unknown) {
      this.log_add(`vm status: ${error instanceof Error ? error.message : String(error)}`, 'note');
    }
  }

  /**
   * Takes a cluster or host read into the door: with nothing listed, the door opened on TYPE, and a Trusted Domain landing makes it the listing.
   *
   * @param take - Puts the read in place.
   */
  private domains_land(take: () => void): void {
    const before: boolean = this.domains_any();
    take();
    if (this.vm !== '') return;
    if (this.view === TYPE_KEY && !before && this.domains_any()) this.view = MACHINES_KEY;
    this.draw();
  }

  /**
   * Opens the cluster controller on a cluster, or on its NEW: this controller is left first, so one takes the display at a time.
   *
   * @param name - The cluster; `''` with `onNew`.
   * @param onNew - Whether it opens on NEW, a cluster not yet sized.
   */
  private cluster_open(name: string, onNew: boolean): void {
    if (this.clusterOpen === null) return;
    this.hooks.leave();
    this.clusterOpen(name, onNew);
  }

  /** TYPE chose a VM: NEW · SPEC, which stands in the gutter from now on. */
  private vmNew_open(): void {
    this.vmChosen = true;
    this.view = NEW_KEY;
    this.draw();
  }

  /**
   * Whether the door has a Trusted Domain to list.
   *
   * @returns True when a machine, a cluster or a declared host is read.
   */
  private domains_any(): boolean {
    return this.vms.length > 0 || this.domains.clusters.length > 0 || this.domains.hosts.length > 0;
  }

  private vmRow_get(): VmStatusRow | null {
    return this.vms.find((row: VmStatusRow): boolean => row.name === this.vm) ?? null;
  }

  /**
   * The script that declares a VM: its working copy under `/scripts/mine/`
   * first, then the first script in the library whose lines carry `vm new <name>`.
   *
   * @param name - The VM.
   * @returns The script's path, or null when none declares it.
   */
  private async vmScript_find(name: string): Promise<string | null> {
    const listed = async (path: string): Promise<Listed[]> => {
      try { return this.listings_take(await this.hooks.ask(`ls ${path_write(path)}`)); } catch { return []; }
    };
    const top: Listed[] = await listed('/scripts');
    const folders: string[] = (top[0]?.items ?? []).map((item): string => item.name);
    const ordered: string[] = ['mine', ...folders.filter((folder: string): boolean => folder !== 'mine')];
    for (const folder of ordered) {
      if (!folders.includes(folder)) continue;
      const items: Listed[] = await listed(`/scripts/${folder}`);
      for (const item of items[0]?.items ?? []) {
        if (item.type !== 'script' && !item.name.endsWith('.mise')) continue;
        const path: string = `/scripts/${folder}/${item.name}`;
        const standings = await this.status_read(path);
        if (standings === null) continue;
        if (standings.lines.some((line): boolean => { const parts = line_parse(line.text); return parts.verb.join(' ') === 'vm new' && parts.subject === name; })) return path;
      }
    }
    return null;
  }

  // ------------------------------------------------------------------ steps

  /** The VM's lines as its seats, SIZE (with its build), CHRIS, USERS, in that order, then TEARDOWN; a build apart from its declaration is a BUILD seat after SIZE; a seat whose line the script lacks stands over a template line. */
  protected override steps_derive(lines: ReadonlyArray<ScriptLine>): ScriptStep[] {
    if (this.vm === '') return [];
    // A machine this session can only see: what it is, and its undoing; its size, build and ChRIS need its SSH key.
    // A machine it builds on has no MACHINE seat: what it is stands in the header and on SIZE (the operator, 2026-11-06).
    if (vmKeyless_is(this.vmRow_get())) return [{ key: FACTS_KEY, label: 'MACHINE', kind: 'other', lines: [], state: null, running: null, template: true }, { key: TEARDOWN_KEY, label: 'TEARDOWN', kind: 'other', lines: [], state: null, running: null, template: true }];
    const mine: ScriptLine[] = vmLines_filter(lines, this.vm);
    const built: ScriptStep[] = steps_build(mine).map((step: ScriptStep): ScriptStep => ({ ...step, label: VM_SEAT_LABELS[step.kind] ?? step.label }));
    const steps: ScriptStep[] = [];
    for (const label of SEAT_ORDER) {
      const found: ScriptStep | undefined = built.find((step: ScriptStep): boolean => step.label === label);
      if (found !== undefined) { steps.push(found); continue; }
      // SERVICES is the same `vm new` line as SPEC, its ports and public SSH, built with the same BUILD.
      const spec: ScriptStep | undefined = steps.find((step: ScriptStep): boolean => step.label === 'SPEC');
      if (label === 'SERVICES') { if (spec !== undefined) steps.push({ ...spec, key: SERVICES_KEY, label }); continue; }
      const number: number = (lines.at(-1)?.number ?? 0) + 1;
      if (label === 'CHRIS') steps.push({ key: 'chris', label, kind: 'chris deploy', lines: [{ number, text: `chris deploy ${this.vm} --profile minimal --compute ${this.vm}`, state: null, detail: 'not in the script yet: RUN adds it', running: null }], state: null, running: null, template: true });
      else if (label === 'USERS') steps.push({ key: 'users', label, kind: 'users', lines: [], state: null, running: null });
      else if (label === 'TEARDOWN') steps.push({ key: TEARDOWN_KEY, label, kind: 'other', lines: mine.filter((line: ScriptLine): boolean => line_parse(line.text).verb.join(' ') === 'vm build'), state: null, running: null, template: true });
    }
    return steps;
  }

  /** After a line ran, the machine's record is read again with the script's standing: its state, address and lock are the header's and TEARDOWN's. */
  protected override async standings_refresh(): Promise<void> {
    await Promise.all([super.standings_refresh(), this.vms_read()]);
    // What runs of its ChRIS is read again after any line: the receipt of a deploy or an account added.
    await this.chris_read();
    this.follow_auto();
  }

  /** The prices read: the listing's COST column follows them. */
  protected override async standing_read(): Promise<void> {
    await super.standing_read();
    if (this.view === MACHINES_KEY) this.machines.machineRows_set();
  }

  /** The header prices the machine shown, never the tenancy's every machine. */
  protected override costScope_get(): ReadonlyArray<string> | null {
    return this.vm === '' ? null : [this.vm];
  }

  /** What runs of the machine shown, as `vm status` read it from the tenancy: the sizes SIZE renders and offers against. */
  protected override runs_get(name: string): VmRunsRead | null {
    const row: VmStatusRow | null = this.vmRow_get();
    if (row === null || row.name !== name || row.stands === null || row.stands === undefined) return null;
    return row.stands;
  }

  /** BUILD writes the machine's script before it acts, so an edit is never offered a SAVE of its own here. */
  protected override saveOffered(): boolean {
    return false;
  }

  /** On a machine's own screen BUILD is the one commit: a declaration that builds nothing is not offered beside it (a-change-is-a-loop, clause 3). */
  protected override declareOffered(): boolean {
    return false;
  }

  /** The machine's declaration is this host's alone when `vm status` says the tenancy does not keep it. */
  protected override declaredHere_is(_step: ScriptStep): boolean {
    const row: VmStatusRow | null = this.vmRow_get();
    return row !== null && row.declared !== null && row.declared !== undefined && row.declaredKept === false;
  }

  /** A script not on the host yet is read from the screen's lines. */
  protected override statusText_get(): string | null {
    return this.unsaved || this.edited ? script_render(this.lines) : null;
  }

  /** The stage strip names the machine; before it is named, the new one. */
  protected override stageTitle_get(): string {
    if (this.view === READING_KEY) return 'READING THE TENANCY';
    if (this.vm === '') return this.view === MACHINES_KEY ? 'THE TRUSTED DOMAINS' : this.view === TYPE_KEY ? 'WHAT KIND OF TRUSTED DOMAIN' : 'A NEW TRUSTED DOMAIN';
    return this.vm.toUpperCase();
  }

  /** BUILD keeps RUN and the plan; the lock and the undoing are TEARDOWN's seat here. */
  protected override undoing_shown(): boolean {
    return false;
  }

  /**
   * Sends a line; a template seat's line (a CHRIS not in the script yet) is
   * appended to the script first, and a script not on the host yet, or one a
   * form changed, is written first (a script from git to its working copy
   * under `/scripts/mine/`), so the artifact is always ahead of the act and
   * what was declared reads done.
   */
  public override async line_send(line: string, step: string | null, keepLog: boolean = false): Promise<boolean> {
    this.templateLine_stage(line, step);
    if (this.workingCopy_saveNeeded(line)) {
      const target: string = this.unsaved ? this.path : workingCopy_derive(this.path);
      if (!(await super.line_send(saveLine_compose(target, script_render(this.lines)), null))) return false;
      this.workingCopy_markSaved(target);
      await this.script_read();
      this.steps = this.steps_derive(this.lines);
      this.draw();
    }
    const building: boolean = this.build.run !== null && this.build.run.outcome === null && line.startsWith(`vm build ${this.build.run.vm}`);
    const ok: boolean = await super.line_send(line, step, keepLog);
    if (building && this.build.run !== null) this.buildLine_finish(line, ok);
    return ok;
  }

  /**
   * Appends a template seat's command line into the script when sending from an unwritten seat (such as CHRIS).
   *
   * @param line - The command line being sent.
   * @param step - The step key, or null.
   */
  private templateLine_stage(line: string, step: string | null): void {
    const shown: ScriptStep | undefined = this.steps.find((each: ScriptStep): boolean => each.key === step);
    if (shown?.template !== true || shown.key === TEARDOWN_KEY) return;
    const text: string = vmScript_append(script_render(this.lines), this.vm, line);
    this.lines = lines_build(text, []);
    this.unsaved = true;
    this.edited = true;
  }

  /**
   * Checks whether the current script has unsaved or edited lines that must be written before sending `line`.
   *
   * @param line - The command line about to be sent.
   * @returns True when the script must be saved first.
   */
  private workingCopy_saveNeeded(line: string): boolean {
    return (this.unsaved || this.edited) && this.path !== '' && !line.startsWith('touch ');
  }

  /**
   * Updates the script path and clears unsaved/edited flags after writing the working copy.
   *
   * @param target - The target script path that was written.
   */
  private workingCopy_markSaved(target: string): void {
    this.path = target;
    this.unsaved = false;
    this.edited = false;
    this.edits.editSession_begin();
  }

  /**
   * Settles the active build run when a `vm build <vm>` line finishes, opening the log on failure and redrawing.
   *
   * @param line - The `vm build` command line that ran.
   * @param ok - Whether the command succeeded.
   */
  private buildLine_finish(line: string, ok: boolean): void {
    const declined: boolean = this.refusal?.declined === true && this.refusal.line === line;
    const why: string = (this.refusal?.why ?? '').split(/(?=vm build: )/).at(-1)?.replace(/^vm build: /, '').trim() ?? '';
    this.build.run_end(!ok ? { tone: 'failed', why } : declined ? { tone: 'declined', why: '' } : { tone: 'done', why: '' }, new Date().toISOString());
    if (!ok && !this.logOpen) this.logOpen_set(true);
    this.build.runTick_set(false);
    this.draw();
  }

  /**
   * BUILD on a new machine, its one commit (a-change-is-a-loop, clause 3):
   * the session raised first when it must be, then the script written under
   * `/scripts/mine/` with the line as the levers left it and its build, the
   * line sent (it declares), and the build sent, whose plan, cost and
   * question come in place before anything bills. The machine then stands on
   * its SIZE seat, where the build runs and its receipt lands.
   */
  private async new_build(): Promise<void> {
    const name: string = this.newMachine.newForm.name.trim();
    const net: string = this.newMachine.newForm.net.trim();
    if (!VM_NAME.test(name) || net === '') return;
    const build: string = `vm build ${name}`;
    if (this.hold_derive(build) === 'asks' && this.hooks.elevate_ask !== null && !(await this.hooks.elevate_ask(build))) return;
    this.vm = name;
    this.path = `/scripts/mine/${name}.mise`;
    this.lines = lines_build(vmScript_complete(`${this.newMachine.newLine_text()}\n`, name), []);
    this.unsaved = true;
    this.steps = this.steps_derive(this.lines);
    this.view = 'line-1';
    if (!(await this.line_send(this.lines[0]?.text ?? '', 'line-1'))) return;
    // The script just written is the machine's: kept as it is (never re-derived from a record), its seats read from it.
    await this.vms_read();
    this.steps = this.steps_derive(this.lines);
    this.view = 'line-1';
    this.draw();
    if (await this.line_sendDone(build, 'line-1', true)) this.builtHere = 'line-1';
    this.draw();
  }

  // ---------------------------------------------------------------- drawing

  /** The gutter: a pill per machine and + NEW; the rail: the VM's seats. */
  protected override rail_draw(): void {
    this.railViews_sync();
    this.railStates_mark();
    const seat: HTMLElement = this.frame.seat;
    seat.replaceChildren();
    for (const name of [...this.vms.map((row: VmStatusRow): string => row.name), NEW_KEY]) {
      seat.append(this.seatPill_make(name));
    }
  }

  /**
   * Synchronizes the view tabs in the frame rail when the visible seat keys change.
   */
  private railViews_sync(): void {
    const views: TakeoverView[] = this.steps
      .filter((step: ScriptStep): boolean => !SEATS_UNSHOWN.includes(step.label))
      .map((step: ScriptStep): TakeoverView => ({ key: step.key, label: step.label }));
    if (this.view === READING_KEY) views.length = 0;
    else if (this.vm === '') {
      if (this.vmChosen) views.unshift({ key: NEW_KEY, label: 'NEW · SPEC' });
      views.unshift({ key: TYPE_KEY, label: 'TYPE' });
      if (this.domains_any()) views.unshift({ key: MACHINES_KEY, label: 'TRUSTED DOMAINS' });
    }
    const shown: string[] = [...this.frame.views.keys()];
    if (shown.length !== views.length || views.some((view: TakeoverView, index: number): boolean => shown[index] !== view.key)) {
      this.frame.views_set(views);
    }
  }

  /**
   * Updates `data-state` and `.ss-seat-running` on each view button in the rail.
   */
  private railStates_mark(): void {
    for (const step of this.steps) {
      const seat: HTMLButtonElement | undefined = this.frame.views.get(step.key);
      if (seat === undefined) continue;
      seat.dataset['state'] = step.state ?? 'none';
      const running: boolean = step.running !== null || (this.busy !== null && this.busy.step === step.key);
      seat.classList.toggle('ss-seat-running', running);
    }
  }

  /**
   * Builds one VM selector pill (or `+ NEW`) for the gutter seat list.
   *
   * @param name - The VM name or `NEW_KEY`.
   * @returns The pill button.
   */
  private seatPill_make(name: string): HTMLButtonElement {
    const pill: HTMLButtonElement = el('button', 'tdc-cluster takeover-seat-pill', name === NEW_KEY ? '+ NEW' : name.toUpperCase());
    pill.type = 'button';
    const row: VmStatusRow | undefined = this.vms.find((each: VmStatusRow): boolean => each.name === name);
    pill.dataset['condition'] = row === undefined ? 'NEW' : row.state.toUpperCase();
    if (row?.state === 'found') pill.title = `found in the tenancy: ${row.found?.state ?? ''}`;
    pill.setAttribute('aria-current', (name === NEW_KEY ? this.vm === '' : this.vm === name) ? 'true' : 'false');
    pill.disabled = this.busy !== null || this.view === READING_KEY;
    pill.addEventListener('click', (): void => { this.hooks.voice.pill(pill.textContent ?? ''); void this.vm_open(name === NEW_KEY ? '' : name); });
    return pill;
  }

  /**
   * The header is one band, the same on every seat of a machine: which
   * machine and its condition, the mode, what it costs now, what runs on it,
   * and its lock (the operator, 2026-11-06). What it is in detail is the
   * seat's: the size on SIZE, the ChRIS on CHRIS. On the listing the band is
   * the listing's: how many machines, what they all cost, what runs.
   */
  protected override header_draw(): void {
    const header: HTMLElement = this.parts.header;
    header.replaceChildren();
    header.classList.add('vm-band');
    const row: VmStatusRow | null = this.vmRow_get();
    header.append(this.conditionSection_make(row), this.costSection_make(), this.bandRunning_make());
  }

  /**
   * Builds the `.tdc-head-condition` section of the header band with the condition pill, mode pill, and chips.
   *
   * @param row - The machine status row, or null.
   * @returns The condition section element.
   */
  private conditionSection_make(row: VmStatusRow | null): HTMLElement {
    const listing: boolean = this.vm === '' && this.view === MACHINES_KEY;
    const standing: number = this.vms.filter((one: VmStatusRow): boolean => one.state !== 'gone').length + this.domains.standing_count();
    const condition: HTMLElement = el('section', 'tdc-head-condition');
    const pill: HTMLElement = el('div', 'tdc-condition');
    const word: string = listing ? String(standing) : vmCondition_derive(row, this.busy !== null || this.build.run?.outcome === null);
    pill.dataset['condition'] = listing ? 'DOMAINS' : word;
    if (word.length > 9) pill.classList.add('tdc-condition-long');
    const labelText: string = listing ? `TRUSTED DOMAIN${standing === 1 ? '' : 'S'} IN THE TENANCY` : this.vm === '' ? 'A NEW TRUSTED DOMAIN' : this.vm.toUpperCase();
    pill.append(el('span', 'tdc-condition-label', labelText), el('span', 'tdc-condition-name', word));
    const mode: HTMLElement | null = modeReadout_make(this.hooks.manage_is(), this.hooks.elevate_ask !== null);
    // The head rolled away takes this pill with it: the frame wears its own at the top while it is away.
    modeAway_show(this.frame, this.hooks.manage_is(), this.hooks.elevate_ask !== null);
    condition.append(pill, ...(mode === null ? [] : [mode]));
    const chips: HTMLElement = this.headerChips_make(row);
    if (chips.childElementCount > 0) condition.append(chips);
    return condition;
  }

  /**
   * Builds the `.tdc-chips` container for the header band (keyless/found note, lock state, and edited/unsaved status).
   *
   * @param row - The machine status row, or null.
   * @returns The chips container element.
   */
  private headerChips_make(row: VmStatusRow | null): HTMLElement {
    const chips: HTMLElement = el('div', 'tdc-chips');
    const keyless: boolean = vmKeyless_is(row);
    if (row !== null && keyless) {
      const whyWord: string = row.state === 'found' ? (row.found?.tagged === true ? 'FOUND · NOT READ' : 'MADE OUTSIDE STRATUS') : 'NO SSH KEY IN THE TENANCY';
      chips.append(el('span', 'tdc-chip', whyWord));
    }
    if (row !== null) {
      chips.append(el('span', `tdc-chip tdc-lock${row.protected ? ' tdc-lock-on' : ' tdc-lock-off'}`, row.protected ? 'PROTECTED' : 'UNPROTECTED'));
    }
    if (this.vm === '' || keyless) return chips;
    const editedOn: string[] = this.editedSeats_get();
    if (editedOn.length > 0) chips.append(el('span', 'tdc-chip vm-chip-edited', `${editedOn.join(' · ')} EDITED · NOT BUILT`));
    else if (this.unsaved) chips.append(el('span', 'tdc-chip', 'SCRIPT NOT WRITTEN YET'));
    return chips;
  }

  /** What it costs now, read from the tenancy with when: the machine shown, or on the listing every machine. What a change would cost is SIZE's. */
  protected override costSection_make(): HTMLElement {
    const now: string = this.pricing.standingAt === null ? 'not read from the tenancy yet' : this.pricing.standing === null ? 'not priced' : `${rate_words(this.pricing.standing, HOURS_PER_MONTH)} · READ ${this.pricing.standingAt.slice(11, 16)}`;
    return headSection_make(this.vm === '' ? 'COST · EVERY MACHINE · LIST PRICE' : 'COST · LIST PRICE', [['NOW', now]], 0);
  }

  /** What runs: the build in flight with its step and time, a task followed or not, or nothing; STOP FOLLOWING or FOLLOW beside it. */
  private bandRunning_make(): HTMLElement {
    const running: ScriptStep | undefined = runningStep_find(this.steps);
    return headSection_make('RUNNING', this.bandRunning_rows(running), -1, this.bandRunning_pills(running));
  }

  /**
   * Derives the key-value rows shown inside the header's RUNNING section.
   *
   * @param running - The step with a background task running, if any.
   * @returns The rows array.
   */
  private bandRunning_rows(running: ScriptStep | undefined): Array<[string, string]> {
    if (this.build.run !== null && this.build.run.outcome === null) {
      return this.activeBuild_rows(this.build.run);
    }
    if (this.busy !== null) return [['LINE', this.busy.line], ['FOR', duration_text(Date.now() - this.busy.since)]];
    if (running !== undefined && running.running !== null) {
      return [['TASK', running.running], ['FOR', this.followDeclined ? 'not following: press FOLLOW to follow it' : 'following']];
    }
    return [['NOTHING', 'runs now']];
  }

  /**
   * Formats the `BUILD`, `NOW`, and `FOR` rows for an in-flight `BuildRun` in the header band.
   *
   * @param run - The active build run.
   * @returns The three key-value rows.
   */
  private activeBuild_rows(run: NonNullable<VmBuild['run']>): Array<[string, string]> {
    const going = BUILD_PHASES.find((phase): boolean => run.phases[phase.key] === 'going');
    const at: number = going === undefined ? 0 : BUILD_PHASES.indexOf(going) + 1;
    const nowWords: string = going === undefined
      ? 'starting'
      : going.key === 'prepare'
        ? `${going.label} · ${this.build.preparing_word()} · ${at} OF ${BUILD_PHASES.length}`
        : `${going.label} · ${at} OF ${BUILD_PHASES.length}`;
    return [
      ['BUILD', `${run.vm}${run.change === '' ? '' : ` · ${run.change}`}`],
      ['NOW', nowWords],
      ['FOR', duration_text(Date.now() - run.since)],
    ];
  }

  /**
   * Builds the `STOP FOLLOWING` or `FOLLOW` pill for the header's RUNNING section when applicable.
   *
   * @param running - The step with a background task running, if any.
   * @returns The pill elements.
   */
  private bandRunning_pills(running: ScriptStep | undefined): HTMLElement[] {
    if (this.busy !== null && this.ask === null && this.following_is()) {
      const stop: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet', 'STOP FOLLOWING');
      stop.type = 'button';
      stop.title = 'frees the screen; the task keeps running, and FOLLOW picks it up again';
      stop.addEventListener('click', (): void => { this.hooks.voice.pill('STOP FOLLOWING'); this.followDeclined = true; this.log_add('^C (stops following; the task keeps running)', 'note'); this.hooks.stop(); });
      return [stop];
    }
    if (this.busy === null && running?.running != null && this.followDeclined) {
      const follow: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-plain', 'FOLLOW');
      follow.type = 'button';
      follow.title = `runs: wait ${running.running}`;
      follow.addEventListener('click', (): void => { this.hooks.voice.pill('FOLLOW'); this.followDeclined = false; this.running_follow(); });
      return [follow];
    }
    return [];
  }

  protected override body_draw(): void {
    const own: Record<string, () => HTMLElement[]> = {
      [READING_KEY]: readingTransient_make,
      [MACHINES_KEY]: (): HTMLElement[] => this.machines.machines_make(),
      [FACTS_KEY]: (): HTMLElement[] => this.machines.facts_make(),
      [TYPE_KEY]: (): HTMLElement[] => this.types.types_make(),
      [NEW_KEY]: (): HTMLElement[] => this.newMachine.new_make(),
      [TEARDOWN_KEY]: (): HTMLElement[] => this.teardown.teardown_make(),
    };
    const make: (() => HTMLElement[]) | undefined = own[this.view];
    // A seat whose line the script lacked (CHRIS before its deploy line) gets the line's key once RUN appends it:
    // the view follows its seat by name, so RUN never leaves the screen on no step.
    const shownStep: ScriptStep | undefined = this.steps.find((step: ScriptStep): boolean => step.key === this.view);
    if (shownStep !== undefined) this.viewLabel = shownStep.label;
    else if (make === undefined && this.viewLabel !== '') {
      const same: ScriptStep | undefined = this.steps.find((step: ScriptStep): boolean => step.label === this.viewLabel);
      if (same !== undefined) { this.view = same.key; this.frame.view_mark(same.key); }
    }
    if (make === undefined) {
      super.body_draw();
      const panes: number = [...this.parts.body.children].filter((child: Element): boolean => child.tagName === 'SECTION').length;
      if (this.parts.body.dataset['view'] === 'step') this.parts.body.dataset['view'] = panes <= 1 ? 'vm-one' : 'vm-two';
      return;
    }
    const body: HTMLElement = this.parts.body;
    body.replaceChildren();
    const nodes: HTMLElement[] = make();
    // One pane, or two (TEARDOWN's blocks and its guard); never a log column: the VM LOG is the one log.
    body.dataset['view'] = nodes.length === 1 ? 'vm-one' : 'vm-two';
    body.append(...nodes);
    this.refusal_place();
    this.saved_place();
    this.strip.errand_place();
  }

  // -------------------------------------------------------------- SERVICES

  /**
   * Says why an edit was not made, where the control stands.
   *
   * @param line - The line edited.
   * @param why - Why not.
   */
  private refusal_say(line: string, why: string): void {
    this.refusal = { view: this.view, line, at: new Date().toISOString(), why, declined: false };
    this.draw();
  }

  /**
   * The seats whose lines differ from what the script stood for when read:
   * the header's edited chip names them, and is drawn only while one does
   * (a flag left over from an edit undone, or set on another seat, never draws it).
   * SPEC and SERVICES share the `vm new` line: an edit to its ports or public
   * SSH is SERVICES', any other SPEC's.
   */
  private editedSeats_get(): string[] {
    if (!this.edited) return [];
    const seats: Set<string> = new Set();
    for (const line of this.lines) {
      const stood: string | undefined = this.stoodFor.get(line.number);
      if (stood === line.text) continue;
      const parts = line_parse(line.text);
      if (parts.verb.join(' ') === 'vm new') {
        this.vmNewSeats_add(seats, stood, parts.options);
      } else {
        seats.add(this.lineSeat_label(line.number));
      }
    }
    return [...seats];
  }

  /**
   * Adds `SERVICES` and/or `SPEC` to `seats` depending on which options on a `vm new` line changed.
   *
   * @param seats - The set of edited seat names.
   * @param stood - The original line text before edits, or undefined.
   * @param options - The parsed options of the current `vm new` line.
   */
  private vmNewSeats_add(seats: Set<string>, stood: string | undefined, options: ReadonlyArray<[string, string]>): void {
    const before = stood === undefined ? [] : line_parse(stood).options;
    const option_read = (list: ReadonlyArray<[string, string]>, name: string): string => list.find(([each]): boolean => each === name)?.[1] ?? '';
    const services: string[] = ['--open', '--ssh', '--ssh-user', '--ssh-key', '--ssh-key-file'];
    const options_differ = (names: ReadonlyArray<string>): boolean => names.some((name: string): boolean => option_read(before, name) !== option_read(options, name));
    if (options_differ(services)) seats.add('SERVICES');
    const others: string[] = [...new Set([...before, ...options].map(([name]): string => name))].filter((name: string): boolean => !services.includes(name));
    if (stood === undefined || options_differ(others)) seats.add('SPEC');
  }

  /**
   * Resolves the display seat label for a non-`vm new` script line number.
   *
   * @param lineNumber - The line number in the script.
   * @returns The seat label (`CHRIS`, `BUILD`, `THE SCRIPT`, etc.).
   */
  private lineSeat_label(lineNumber: number): string {
    const seat: ScriptStep | undefined = this.steps.find((step: ScriptStep): boolean => step.lines.some((one: ScriptLine): boolean => one.number === lineNumber));
    return seat?.label === 'USERS' ? 'CHRIS' : seat?.label ?? 'THE SCRIPT';
  }

  // ------------------------------------------------------------------ CHRIS

  // ------------------------------------------------------------- ITS USERS

  // ------------------------------------------------------------------ SIZE

  /** A machine's seats: SIZE is one pane of its own; the others are the script screen's, without the log column (the VM LOG is the one log). */
  protected override step_make(step: ScriptStep): HTMLElement[] {
    if (step.key === SERVICES_KEY) return [this.services.services_make(step)];
    if (step.kind === 'vm new') return [this.build.size_make(step)];
    if (step.kind === 'chris deploy') return [this.deploy.chris_make(step)];
    return super.step_make(step).filter((node: HTMLElement): boolean => !node.classList.contains('tdc-col-steplog'));
  }

  /** A price arrived: SIZE's change block is redrawn in place; + NEW's price column as before. */
  protected override cost_redraw(): void {
    // A price that comes back to a screen that has been left redraws nothing and arms no wait.
    if (this.left) return;
    if (this.view === NEW_KEY) {
      const box: HTMLElement | null = this.parts.body.querySelector('.ss-cost');
      if (box !== null) this.pricing.cost_fill(box, this.newMachine.newStep_get());
      const commit: HTMLButtonElement | null = this.parts.body.querySelector('.vm-new-commit');
      if (commit !== null) this.newMachine.newCommit_redraw(commit);
      return;
    }
    const step: ScriptStep | undefined = this.steps.find((each: ScriptStep): boolean => each.key === this.view);
    if (step?.kind === 'vm new' && step.lines[0] !== undefined) this.build.leverCosts_ask(step.lines[0]);
    this.build.change_redraw();
  }

  /** A slider moved: the change block follows the hand. */
  protected override lineShown_redraw(line: ScriptLine): void {
    super.lineShown_redraw(line);
    // The line's state is redrawn with its text: an edit reads EDITED the moment the hand moves.
    const shown: HTMLElement | null = this.parts.body.querySelector(`.vm-size-lines .ss-line[data-line="${line.number}"]`);
    if (shown !== null) shown.replaceWith(this.rows.lineBoxNumbered_make(line));
    this.build.change_redraw();
    this.header_draw();
  }

  /**
   * A plan that has come back, on the VM controller. Its CHRIS pane says
   * what a deploy would do in places of its own, drawn with the pane, so
   * the pane is drawn again: but only when it is the pane that is showing,
   * and the plan is for the line as it stands there. A plan that comes back
   * after the operator has moved to another pane (SPEC, with a field under
   * the hand) draws nothing: it is kept, and the CHRIS pane reads it when
   * it is next drawn.
   *
   * @param text - The deploy line the plan was read for.
   *
   * @example
   * this.chrisPlan_show(line.text);
   */
  protected override chrisPlan_show(text: string): void {
    const shown: ScriptStep | undefined = this.steps.find((step: ScriptStep): boolean => step.key === this.view);
    if (shown?.kind !== 'chris deploy' || shown.lines[0]?.text !== text) return;
    this.draw();
  }

  /** The script's line as it will run: an edit not built yet never reads as done (the operator, 2026-11-06). */
  protected override lineBox_make(line: ScriptLine): HTMLElement {
    const box: HTMLElement = super.lineBox_make(line);
    // Edited only while its text differs from what the script stood for (or the script is not written yet).
    const differs: boolean = this.stoodFor.has(line.number) ? this.stoodFor.get(line.number) !== line.text : this.unsaved;
    const edited: boolean = differs && line.state === 'done' && line_parse(line.text).verb.join(' ') === 'vm new';
    if (edited && this.busy === null) {
      box.className = 'ss-line ss-line-changed';
      const state: Element | null = box.querySelector('.ss-line-state');
      if (state !== null) state.textContent = '~ EDITED · NOT BUILT: BUILD saves it, then builds it';
      // Its standing was read for the text before the edit: it is not this line's, so it is not said under it.
      box.querySelector('.ss-line-detail')?.remove();
    }
    // A deploy line edited is the deploy's to write and run: said in CHRIS's words, never BUILD's.
    if (differs && this.busy === null && line_parse(line.text).verb.join(' ') === 'chris deploy') {
      const state: Element | null = box.querySelector('.ss-line-state');
      if (state !== null) state.textContent = '~ EDITED · NOT DEPLOYED: its button saves it, then deploys it';
    }
    return box;
  }

  // ------------------------------------------------------------------ the run

  /**
   * The strip: a build's question in the screen's words, answered by buttons
   * that say what each answer does (the console keeps its `[y/N]`); every
   * other question as the script screen draws it.
   */
  protected override strip_draw(): void {
    super.strip_draw();
    // Which question it is, is what the command named it; its sentence is then set out in the screen's words
    // (a wording the screen does not know is shown as it came).
    const buildPurpose: boolean = this.ask?.about.purpose === STRATUS_PROMPT_PURPOSES.vmBuild || this.ask?.about.purpose === STRATUS_PROMPT_PURPOSES.vmBuildHost;
    const build: BuildQuestion | null = buildPurpose && this.ask !== null ? buildQuestion_plain(this.ask.message) : null;
    const deploy: BuildQuestion | null = this.ask?.about.purpose === STRATUS_PROMPT_PURPOSES.chrisDeploy ? chrisQuestion_plain(this.ask.message) : null;
    const plain: BuildQuestion | null = build ?? deploy;
    if (plain === null) return;
    const strip: HTMLElement = this.parts.strip;
    const title: Element | null = strip.querySelector('.tdc-strip-title');
    if (title !== null) title.textContent = build !== null ? 'THE BUILD ASKS' : 'THE DEPLOY ASKS';
    const text: Element | null = strip.querySelector('.tdc-strip-text');
    if (text !== null) text.textContent = plain.text;
    const [yes, no] = [...strip.querySelectorAll<HTMLButtonElement>(':scope > button')];
    if (yes !== undefined) yes.textContent = plain.yes;
    if (no !== undefined) no.textContent = plain.no;
  }

  /**
   * Leaves the screen: its listings let go, and every clock it runs stops
   * with the script screen's (one holder): the run's one-second tick, which
   * would otherwise redraw a screen nobody sees until its line came back,
   * and for ever if it did not, and the lever's wait.
   */
  public override dispose(): void {
    // The listings the screen made let go of what they took; the clocks, this screen's and the script
    // screen's, are one holder's and stop with it (super.dispose).
    this.machines.machineListing?.hold_release();
    this.settings.profileListing?.hold_release();
    this.settings.settingListing?.hold_release();
    this.accounts.accountListing?.hold_release();
    super.dispose();
  }

  /**
   * BUILD on SIZE: the password first when the session must be raised, then
   * the run stands at once with PREPARE under way (the script written, the
   * declaration written and kept in the tenancy, the stacks readied), so no
   * moment of the build is idle; the declaration, then the build.
   */
  protected override async declaredBuild_send(declared: string, built: string, step: string): Promise<void> {
    if (!built.startsWith(`vm build ${this.vm}`) || this.vm === '') {
      await super.declaredBuild_send(declared, built, step);
      return;
    }
    if (this.hold_derive(built) === 'asks' && this.hooks.elevate_ask !== null && !(await this.hooks.elevate_ask(built))) return;
    const validDeclared: string = this.validSpec_rewrite(declared);
    this.build.run_start(this.vm, this.buildChange_words(), Date.now());
    this.build.runTick_set(true);
    this.draw();
    // Built here only when the build line ran to its end: a NO at its question built nothing.
    if (await this.line_send(validDeclared, step) && await this.line_sendDone(built, step, true)) this.builtHere = step;
    if (this.build.run !== null && this.build.run.outcome === null) {
      // Ended before its build line ran (the declaration refused): said where the run stands.
      this.build.run_end({ tone: 'failed', why: this.refusal?.why ?? 'the declaration was refused' }, new Date().toISOString());
    }
    this.build.runTick_set(false);
    this.draw();
  }

  /**
   * Rewrites the `vm new` script line in place if it contains any refused change before declaring and building.
   *
   * @param declared - The declared line text passed to `declaredBuild_send`.
   * @returns The valid declaration text to send.
   */
  private validSpec_rewrite(declared: string): string {
    const spec: ScriptStep | undefined = this.steps.find((each: ScriptStep): boolean => each.kind === 'vm new');
    const specLine: ScriptLine | undefined = spec?.lines[0];
    const { would } = this.build.would_get();
    if (specLine !== undefined && specLine.text === declared && would.some((one: BuildWould): boolean => one.tone === 'refused')) {
      specLine.text = this.build.declaredValid_derive(declared, this.runs_get(this.vm), would);
      return specLine.text;
    }
    return declared;
  }

  /**
   * Combines the valid SPEC lever changes and SERVICES port/SSH changes into a summary string for `run_start`.
   *
   * @returns The combined change summary.
   */
  private buildChange_words(): string {
    const valid: string = this.build.would_get().would
      .filter((one: BuildWould): boolean => one.tone !== 'refused')
      .map((one: BuildWould): string => one.change)
      .join(', ');
    return [valid, this.services.servicesChange_get().join(', ')].filter((words: string): boolean => words !== '').join(', ');
  }

  /** A build's NO or refusal is said once, as the run's outcome on SIZE; any other refusal stands where its control does. */
  protected override refusal_place(): void {
    if (this.build.run !== null && this.build.run.outcome !== null && this.refusal !== null && this.refusal.line.startsWith(`vm build ${this.build.run.vm}`)) return;
    // A deploy's NO or failure is said once too, as its run's outcome on CHRIS.
    if (this.deploy.chrisRun !== null && this.deploy.chrisRun.outcome !== null && this.refusal !== null && this.refusal.line.startsWith(`chris deploy ${this.deploy.chrisRun.vm}`)) return;
    super.refusal_place();
  }

  /** A line printed: the run moves on, in place. */
  protected override log_add(text: string, kind: 'sent' | 'out' | 'ask' | 'answer' | 'note'): void {
    // A question is shown once, on the strip where it is answered; the log carries the answer, named by its line.
    if (kind === 'ask') { this.askedHead = text.split(':')[0] ?? ''; return; }
    if (kind === 'answer' && this.askedHead !== '' && (text === 'y' || text === 'n')) {
      super.log_add(`${this.askedHead}: answered ${text === 'y' ? 'YES' : 'NO'}`, kind);
      this.askedHead = '';
      return;
    }
    super.log_add(text, kind);
  }

  /**
   * A step of a build begun or ended, as the engine says it: the run moves on, in place.
   *
   * @param step - The step event of the line this screen sent.
   *
   * @example
   * ```ts
   * screen.step_take({ vm: 'store', step: 'plan-data', state: 'begun' });
   * ```
   */
  public step_take(step: VmStepEvent): void {
    this.build.runStep_take(step);
  }

  /**
   * The engine's question: a row's own is answered from the row, a run's own moves the run, and it stands on the strip.
   *
   * @param message - The question, for showing.
   * @param kind - What kind of value answers it.
   * @param about - Whose line raised it, and what it is for and about.
   * @returns The answer; null when it is abandoned.
   */
  public override ask_take(message: string, kind: PromptKind, about: AskAbout = ASK_UNNAMED): Promise<string | null> {
    // A password set in its row answers the engine's own questions from the row: nothing reaches the strip or the log.
    const fed: string | null = this.passwords.passwordFeed_answer(about, kind);
    if (fed !== null) return Promise.resolve(fed);
    const before: string = this.view;
    const asked: Promise<string | null> = super.ask_take(message, kind, about);
    // SERVICES and SPEC are one line: a question asked for it stands where it was offered, never moved to SPEC.
    if (before === SERVICES_KEY && this.view !== SERVICES_KEY) { this.view = SERVICES_KEY; this.frame.view_mark(SERVICES_KEY); this.draw(); }
    this.runAsk_follow(about, asked);
    // A question opens the log: what led to it is there.
    if (!this.logOpen) this.logOpen_set(true);
    return asked;
  }

  /**
   * A question that is a run's own moves that run: a build's, or a deploy's,
   * asks; its answer moves it on. Which question it is, is what its line and
   * the command say, never its words.
   *
   * @param about - Whose line raised the question, and what it is for and about.
   * @param asked - The answer, when it comes.
   */
  private runAsk_follow(about: AskAbout, asked: Promise<string | null>): void {
    this.deploy.deployAsk_follow(about, asked);
    this.build.buildAsk_follow(about, asked);
  }

  /** The line a standing question asks for (`vm build store`), for the answer's log line. */
  private askedHead: string = '';

  /** The last follow asked by the screen itself: one task is never followed again in a loop. */
  private followedLast: { task: string; at: number } | null = null;

  /** A task running with nothing following it is followed: its output runs in the VM LOG without a press, unless the operator stopped following. */
  private follow_auto(): void {
    const running: ScriptStep | undefined = runningStep_find(this.steps);
    const task: string | null = running?.running ?? null;
    if (task === null || this.busy !== null || this.followDeclined || this.ask !== null || !task.startsWith('/proc/')) return;
    if (this.followedLast?.task === task && Date.now() - this.followedLast.at < 10_000) return;
    this.followedLast = { task, at: Date.now() };
    this.running_follow();
  }

}
