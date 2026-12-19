/**
 * @file The CHRIS seat of the VM controller (docs/stratus.adoc, D17 revised; a-change-is-a-loop): the deploy line beside what runs of the machine's ChRIS, what a replay re-checks or a change does as `--plan` says, RUN, REPLAY or CHANGE, and the deploy drawn as one run (`chrisRun`) whose question and answer it moves itself. Built and held by the controller; reached through its face.
 *
 * Key components:
 * `ChrisDeploy`: CHRIS's body, the deploy as one run.
 *
 * Typical usage:
 * ```ts
 * const box: HTMLElement = this.deploy.chris_make(step);
 * ```
 *
 * Dependencies: the controller's face (`VmFace`).
 *
 * @module
 */
import { type ChrisPlanModel, type ChrisStatusRow, STRATUS_PROMPT_PURPOSES } from '@fnndsc/menu';

import type { VmFace } from './face.js';
import type { HeldAccount } from './model.js';
import { READ_HELD_SHORT, duration_text } from './parts.js';
import { answer_isYes, lineOption_get, type ScriptLine, type ScriptStep, type AskAbout } from '../script/model.js';
import { el } from '../takeover/el.js';
import { pairs_make, section_make } from '../takeover/sections.js';

/**
 * The VM controller's CHRIS seat: the deploy line beside what runs, what a replay or a change does, and the deploy as one run.
 *
 * @example
 * ```ts
 * private readonly deploy: ChrisDeploy = new ChrisDeploy(this.vmFace);
 * ```
 */
export class ChrisDeploy {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: VmFace) {}

  /** A deploy in flight on CHRIS, or the one that just ended, drawn as one run. */
  public chrisRun: { vm: string; label: string; since: number; ask: 'waiting' | 'going' | 'yes' | 'no' | 'skipped'; deploy: 'waiting' | 'going' | 'done' | 'not done'; outcome: { tone: 'done' | 'declined' | 'failed'; words: string; at: string } | null } | null = null;

  /**
   * CHRIS, one pane (the operator, 2026-11-07): each part of the ChRIS as the
   * line declares it beside what runs, the line's fields, RUN saying what a
   * replay does, then its accounts, each with its host access (the berth
   * porter reads for them: shown, never a control yet).
   *
   * @example
   * ```ts
   * if (step.kind === 'chris deploy') return [this.deploy.chris_make(step)];
   * ```
   */
  public chris_make(step: ScriptStep): HTMLElement {
    const line: ScriptLine = step.lines[0] as ScriptLine;
    const chris: ChrisStatusRow | null = this.face.chrisRow_get(this.face.vm);
    const holds: string | null = this.face.settings.berthsHold_get(line.text, this.face.settings.settingRuns_get(chris), chris?.profile ?? lineOption_get(line.text, '--profile') ?? 'minimal', false);
    const pane: HTMLElement = section_make('THE CHRIS', 'ss-col-wide vm-chris', this.chrisAside_text(chris, holds));
    this.chrisRunning_append(pane, step);
    this.chrisStatus_append(pane, chris);
    pane.append(
      this.chrisProfiles_make(line, chris),
      this.face.settings.settingListing_make(line, this.face.settings.settingRuns_get(chris)),
    );
    this.chrisOffer_append(pane, step, line);
    pane.append(this.chrisUsers_make(step, chris));
    return pane;
  }

  /**
   * Formats the section aside on THE CHRIS with read time and any berth hold note.
   *
   * @param chris - The machine's ChRIS row, or null.
   * @param holds - The berth hold summary, or null.
   * @returns The aside text.
   */
  private chrisAside_text(chris: ChrisStatusRow | null, holds: string | null): string {
    const live = chris?.live ?? null;
    const read: string = live === null ? (chris === null ? 'NONE DEPLOYED' : 'NOT READ') : `READ ${live.at.slice(11, 16)} UTC`;
    return `${read}${holds === null ? '' : ` · ${holds.toUpperCase()}`}`;
  }

  /**
   * Appends the active deploy run or background running note to THE CHRIS pane.
   *
   * @param pane - THE CHRIS section element.
   * @param step - The `chris deploy` step.
   */
  private chrisRunning_append(pane: HTMLElement, step: ScriptStep): void {
    const running: HTMLElement | null = this.face.runningNote_make(step);
    if (this.chrisRun !== null && this.chrisRun.vm === this.face.vm) pane.append(this.chrisRun_make(this.chrisRun));
    else if (running !== null) pane.append(running);
  }

  /**
   * Appends the live CUBE/porter status pairs (or absent pairs) to THE CHRIS pane.
   *
   * @param pane - THE CHRIS section element.
   * @param chris - The machine's ChRIS row, or null.
   */
  private chrisStatus_append(pane: HTMLElement, chris: ChrisStatusRow | null): void {
    if (chris !== null) {
      const cube: string = this.cubeAnswers_text(chris.live);
      const porter: string = this.porterAnswers_text(chris);
      const imageRow: Array<[string, string]> = chris.image !== null
        ? [['IMAGE', `${chris.image}${chris.porterVersion !== null ? ` · porter ${chris.porterVersion}` : ''}`]]
        : [];
      pane.append(pairs_make([
        ['CUBE ANSWERS', `${chris.url} · ${cube}`],
        ['PORTER', porter],
        ...imageRow,
        ['DEPLOYED', `${chris.deployed.slice(0, 16).replace('T', ' ')} UTC (last recorded deploy)`],
      ]));
      return;
    }
    if (this.face.chrisAbsent_read(this.face.vm) !== null) {
      pane.append(pairs_make([['CUBE', `none deployed on ${this.face.vm}`], ['PORTER', 'none deployed']]));
    }
  }

  /**
   * Formats the live CUBE status phrase for THE CHRIS pairs table.
   *
   * @param live - The live ChRIS reading, or null.
   * @returns The status phrase.
   */
  private cubeAnswers_text(live: ChrisStatusRow['live']): string {
    if (live === null) return 'not read';
    if (live.cube.status === null) return 'does not answer';
    const admin: string = live.cube.admin === true ? ' · chris can sign in' : live.cube.admin === false ? ' · chris cannot sign in' : '';
    return `answers ${live.cube.status}${admin}`;
  }

  /**
   * Formats the live porter status phrase for THE CHRIS pairs table.
   *
   * @param chris - The machine's ChRIS row.
   * @returns The status phrase.
   */
  private porterAnswers_text(chris: ChrisStatusRow): string {
    if (chris.porter === null) return 'none deployed';
    const porter = chris.live?.porter ?? null;
    if (porter === null) return 'not read';
    if (porter.status === null) return 'does not answer';
    const version: string = porter.version !== null ? ` · ${porter.version}` : '';
    const sessions: string = porter.sessions !== null ? ` · ${porter.sessions} open` : '';
    return `answers ${porter.status}${version}${sessions}`;
  }

  /**
   * Builds the PROFILE block with its header and profile listing on THE CHRIS.
   *
   * @param line - The `chris deploy` line.
   * @param chris - The machine's ChRIS row, or null.
   * @returns The profiles element.
   */
  private chrisProfiles_make(line: ScriptLine, chris: ChrisStatusRow | null): HTMLElement {
    const chosen: string = lineOption_get(line.text, '--profile') ?? 'minimal';
    const profiles: HTMLElement = el('div', 'vm-chris-profiles');
    const profileHead: HTMLElement = el('div', 'vm-chris-profiles-head');
    profileHead.append(el('span', 'tdc-pair-label', 'PROFILE'));
    if (chris !== null) profileHead.append(el('span', 'ss-field-runs', `RUNS ${(chris.profile ?? 'none').toUpperCase()}`));
    profiles.append(profileHead, this.face.settings.profileListing_make(line, chosen));
    return profiles;
  }

  /**
   * Appends the deploy change block (when non-quiet) and THE SCRIPT block (with quiet replay when applicable).
   *
   * @param pane - THE CHRIS section element.
   * @param step - The `chris deploy` step.
   * @param line - The `chris deploy` line.
   */
  private chrisOffer_append(pane: HTMLElement, step: ScriptStep, line: ScriptLine): void {
    // The offer is spent once pressed: while the deploy runs only its run speaks; after it the offer returns.
    const ours: boolean = this.chrisRun !== null && this.chrisRun.vm === this.face.vm;
    // Nothing differs from what runs: no change block; the replay is one quiet line on the deploy line, still asking before it restarts.
    if (!this.face.chrisSeat.chrisPlans.has(line.text)) this.face.chrisSeat.chrisPlan_ask(line.text);
    const plan: ChrisPlanModel | null | undefined = this.face.chrisSeat.chrisPlans.get(line.text);
    const quiet: boolean = plan != null && plan.first !== true && plan.changes.length === 0;
    const offered: boolean = !ours || this.chrisRun?.outcome != null;
    if (offered && !quiet) pane.append(this.chrisChange_make(step, line));
    // THE SCRIPT after the change it carries, as on SPEC and SERVICES; the accounts, their own block, after it.
    const script: HTMLElement = el('div', 'vm-size-lines');
    script.append(el('span', 'tdc-section-title', `THE SCRIPT · ${this.face.path === '' ? 'NOT WRITTEN YET' : this.face.path}`), this.face.rows.lineBoxNumbered_make(line));
    if (offered && quiet && plan != null) script.append(this.chrisReplay_make(step, line, plan));
    pane.append(script);
  }

  /**
   * Builds the ITS USERS section on THE CHRIS.
   *
   * @param step - The `chris deploy` step.
   * @param chris - The machine's ChRIS row, or null.
   * @returns The users section element.
   */
  private chrisUsers_make(step: ScriptStep, chris: ChrisStatusRow | null): HTMLElement {
    const live = chris?.live ?? null;
    const users: ScriptStep | undefined = this.face.steps.find((each: ScriptStep): boolean => each.kind === 'users');
    const accounts: HTMLElement = el('div', 'vm-chris-users');
    accounts.append(el('span', 'tdc-section-title', 'ITS USERS'));
    if (live?.accounts != null) {
      const held: HeldAccount[] = live.accounts.map((one): HeldAccount => ({ username: one.username, email: one.email, id: one.id ?? null, groups: one.groups ?? [] }));
      const berthsWhy: string | null = live.berths == null ? (live.berthsWhy ?? 'this stratus daemon does not report them') : null;
      accounts.append(...this.face.accounts.accounts_make(step, held, live.groups ?? null, users, live.berths ?? null, berthsWhy, live.berthsOff === true));
    } else if (chris !== null) {
      accounts.append(el('p', 'tdc-prose tdc-quiet', `Could not read CUBE's accounts${live?.accountsWhy ? `: ${live.accountsWhy}` : ''}.`));
    }
    return accounts;
  }

  /**
   * What a deploy line would do, as one change block (the SPEC pattern): the
   * act in large words, what it means, and the button naming the act, read
   * from `chris deploy … --plan`.
   */
  private chrisChange_make(step: ScriptStep, line: ScriptLine): HTMLElement {
    if (!this.face.chrisSeat.chrisPlans.has(line.text)) this.face.chrisSeat.chrisPlan_ask(line.text);
    const plan: ChrisPlanModel | null | undefined = this.face.chrisSeat.chrisPlans.get(line.text);
    // A READ session that cannot raise is told why there is no RUN: a button that cannot be pressed is not drawn.
    const held: boolean = this.face.hold_derive(line.text) === 'held';
    if (plan === null || plan === undefined) return this.unreadChange_make(step, line, held);
    const act = this.planAct_derive(plan);
    const box: HTMLElement = el('div', 'vm-change vm-chris-change');
    box.append(this.planMeans_make(plan, act.quiet));
    if (held) {
      box.append(el('p', 'tdc-prose tdc-quiet vm-commit-says', READ_HELD_SHORT));
      return box;
    }
    // loop: ss-chris-deploy
    const run: HTMLButtonElement = el('button', `tdc-pill ${act.quiet ? 'tdc-pill-quiet' : 'tdc-pill-bill'} ss-run vm-build vm-chris-run`, act.label);
    run.type = 'button';
    run.dataset['line'] = String(line.number);
    run.disabled = this.face.busy !== null;
    run.addEventListener('click', (): void => { this.face.hooks.voice.pill(act.label.split(' · ')[0] ?? 'RUN'); void this.chrisRun_send(step, line, act.label, plan.asks); });
    box.append(run, el('span', 'tdc-prose tdc-quiet vm-commit-says', act.quiet ? 'checks what is there again; nothing restarts' : 'shows the full plan and asks before anything restarts'));
    return box;
  }

  /**
   * Builds the deploy change block before `chris deploy --plan` has answered.
   *
   * @param step - The `chris deploy` step.
   * @param line - The `chris deploy` line.
   * @param held - Whether the session is held in READ mode.
   * @returns The change block element.
   */
  private unreadChange_make(step: ScriptStep, line: ScriptLine, held: boolean): HTMLElement {
    const box: HTMLElement = el('div', 'vm-change vm-chris-change');
    if (held) {
      box.append(el('p', 'tdc-prose tdc-quiet vm-commit-says', READ_HELD_SHORT));
      return box;
    }
    box.append(el('p', 'tdc-prose tdc-quiet', 'the deploy plan is not read yet: RUN shows it and asks before anything changes'));
    // loop: ss-chris-deploy
    const asking: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-bill ss-run vm-build vm-chris-run', 'RUN · asks before it acts');
    asking.type = 'button';
    asking.dataset['line'] = String(line.number);
    asking.disabled = this.face.busy !== null;
    asking.addEventListener('click', (): void => { this.face.hooks.voice.pill('RUN'); void this.chrisRun_send(step, line, 'RUN · asks before it acts', true); });
    box.append(asking);
    return box;
  }

  /**
   * Derives the act summary and button label from a `chris deploy --plan` model.
   *
   * @param plan - The plan model.
   * @returns The act word, button label, and whether nothing restarts or changes.
   */
  private planAct_derive(plan: ChrisPlanModel): { /** The large act word. */ word: string; /** The button label. */ label: string; /** Whether nothing restarts or changes. */ quiet: boolean } {
    if (plan.first === true) return { word: 'A FIRST DEPLOY', label: 'DEPLOY · starts CUBE', quiet: false };
    if (plan.changes.length > 0) {
      const joined: string = plan.changes.join(', ');
      return { word: joined, label: `CHANGE · ${joined}`, quiet: false };
    }
    if (plan.restarts.length > 0) {
      const restarts: string = plan.restarts.map((one: string): string => one.split(/[:(]/)[0]?.trim() ?? one).join(' and ');
      return { word: `REPLAY · RESTARTS ${restarts}`, label: `REPLAY · restarts ${restarts}`, quiet: false };
    }
    return { word: 'NOTHING CHANGES', label: 'REPLAY · checks again, restarts nothing', quiet: true };
  }

  /**
   * Builds the list of change, restart, and porter-session lines inside the deploy change block.
   *
   * @param plan - The plan model.
   * @param quiet - Whether the plan neither changes nor restarts anything.
   * @returns The `.vm-change-lines` element.
   */
  private planMeans_make(plan: ChrisPlanModel, quiet: boolean): HTMLElement {
    const means: HTMLElement = el('div', 'vm-change-lines');
    for (const change of plan.changes) {
      means.append(el('span', 'vm-change-line', plan.first === true ? change.replace(/^a first deploy: /, '') : change));
    }
    for (const restart of plan.restarts) means.append(el('span', 'vm-change-line ss-would-reboot', `restarts ${restart}`));
    const sessionsLine: HTMLElement | null = this.porterSessions_line(plan);
    if (sessionsLine !== null) means.append(sessionsLine);
    if (quiet) means.append(el('span', 'vm-change-line', 'nothing changes: what runs already matches this line'));
    return means;
  }

  /**
   * Builds the porter-session warning or note line when a deploy restarts porter.
   *
   * @param plan - The plan model.
   * @returns The session note element, or null when porter does not restart or sessions are unread.
   */
  private porterSessions_line(plan: ChrisPlanModel): HTMLElement | null {
    if (plan.sessions === null || !plan.restarts.some((one: string): boolean => one.startsWith('porter (') || one.startsWith('CUBE and porter'))) return null;
    const text: string = plan.sessions === 0
      ? 'no porter session is open now'
      : `${plan.sessions} porter session${plan.sessions === 1 ? '' : 's'} open now ${plan.sessions === 1 ? 'ends' : 'end'}`;
    return el('span', `tdc-prose${plan.sessions > 0 ? ' ss-would-reboot' : ' tdc-quiet'}`, text);
  }

  /**
   * The replay when nothing differs from what runs (the operator,
   * 2026-11-07): one quiet line under the deploy line, what a replay does in
   * a few words and a small REPLAY beside it, which still asks before it
   * restarts anything; no change block.
   *
   * @param step - The seat.
   * @param line - The deploy line.
   * @param plan - What the deploy would do.
   * @returns The line.
   */
  private chrisReplay_make(step: ScriptStep, line: ScriptLine, plan: ChrisPlanModel): HTMLElement {
    const restarts: string = plan.restarts.map((one: string): string => one.split(/[:(]/)[0]?.trim() ?? one).join(' and ');
    const sessions: string = plan.sessions !== null && plan.sessions > 0 && plan.restarts.some((one: string): boolean => one.startsWith('porter (') || one.startsWith('CUBE and porter')) ? `; ${plan.sessions} porter session${plan.sessions === 1 ? '' : 's'} open now ${plan.sessions === 1 ? 'ends' : 'end'}` : '';
    const row: HTMLElement = el('div', 'vm-replay-quiet');
    row.append(el('span', 'tdc-prose tdc-quiet', `nothing changes · a replay checks again and restarts ${restarts === '' ? 'nothing' : restarts}${sessions}`));
    if (this.face.hold_derive(line.text) === 'held') return row;
    // loop: ss-chris-deploy
    const replay: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet ss-run vm-chris-run vm-replay-small', 'REPLAY');
    replay.type = 'button';
    replay.dataset['line'] = String(line.number);
    replay.disabled = this.face.busy !== null;
    replay.title = restarts === '' ? 'checks again; restarts nothing' : `asks before it restarts ${restarts}`;
    replay.addEventListener('click', (): void => { this.face.hooks.voice.pill('REPLAY'); void this.chrisRun_send(step, line, restarts === '' ? 'REPLAY · checks again' : `REPLAY · restarts ${restarts}`, plan.asks); });
    row.append(replay);
    return row;
  }

  /**
   * RUN on CHRIS: the run drawn from the press (the password first when the
   * session must be raised), the deploy line sent, its end the run's outcome.
   *
   * @param step - The seat.
   * @param line - The deploy line.
   * @param label - What the button said, the run's name.
   * @param asks - Whether the deploy asks before it acts, as its plan says.
   */
  private async chrisRun_send(step: ScriptStep, line: ScriptLine, label: string, asks: boolean): Promise<void> {
    if (this.face.hold_derive(line.text) === 'asks' && this.face.hooks.elevate_ask !== null && !(await this.face.hooks.elevate_ask(line.text))) return;
    this.chrisRun = { vm: this.face.vm, label, since: Date.now(), ask: asks ? 'waiting' : 'skipped', deploy: asks ? 'waiting' : 'going', outcome: null };
    this.face.screen_draw();
    const ok: boolean = await this.face.line_send(line.text, step.key);
    this.chrisRun_finish(line, label, ok);
  }

  /**
   * Settles `chrisRun` after `chris deploy` completes, opening the log on failure and redrawing.
   *
   * @param line - The deploy script line that ran.
   * @param label - The button label that started the run.
   * @param ok - Whether the command succeeded.
   */
  private chrisRun_finish(line: ScriptLine, label: string, ok: boolean): void {
    if (this.chrisRun === null) return;
    const declined: boolean = this.face.refusal?.declined === true && this.face.refusal.line === line.text;
    const tone: 'done' | 'declined' | 'failed' = !ok ? 'failed' : declined ? 'declined' : 'done';
    this.chrisRun = {
      ...this.chrisRun,
      deploy: tone === 'done' ? 'done' : 'not done',
      ask: this.chrisRun.ask === 'going' ? (declined ? 'no' : 'yes') : this.chrisRun.ask,
      outcome: { tone, words: this.chrisOutcome_words(label, tone), at: new Date().toISOString() },
    };
    if (!ok && !this.face.logOpen) this.face.logOpen_set(true);
    this.face.screen_draw();
  }

  /**
   * Formats the outcome banner text for a completed `chris deploy` run.
   *
   * @param label - The button label that started the run.
   * @param tone - Whether the run finished `done`, `declined`, or `failed`.
   * @returns The outcome banner words.
   */
  private chrisOutcome_words(label: string, tone: 'done' | 'declined' | 'failed'): string {
    if (tone === 'done') {
      const doneVerbs: ReadonlyMap<string, string> = new Map([['DEPLOY', 'DEPLOYED'], ['REPLAY', 'REPLAYED'], ['CHANGE', 'CHANGED']]);
      const head: string = label.split(' · ')[0] ?? '';
      const word: string = doneVerbs.get(head) ?? 'DONE';
      return `${word} · ${this.face.vm.toUpperCase()}'S CHRIS`;
    }
    if (tone === 'declined') return 'STOPPED BEFORE THE DEPLOY · NOTHING CHANGED';
    const why: string = (this.face.refusal?.why ?? '').split(/(?=chris deploy: )/).at(-1)?.replace(/^chris deploy: /, '').trim() ?? '';
    return `FAILED · ${why || 'the session refused it'}`;
  }

  /** The deploy as one run: its question and the deploy, each with its state, the outcome large when it ends. */
  private chrisRun_make(run: NonNullable<ChrisDeploy['chrisRun']>): HTMLElement {
    const box: HTMLElement = el('div', `vm-run vm-run-${run.outcome === null ? 'going' : run.outcome.tone}`);
    const head: HTMLElement = el('div', 'vm-run-head');
    head.append(el('span', 'tdc-section-title', `THE DEPLOY · ${run.label.toUpperCase()}`), el('span', 'vm-run-time', run.outcome === null ? `SINCE ${new Date(run.since).toISOString().slice(11, 16)} UTC` : `ENDED ${run.outcome.at.slice(11, 16)} UTC · TOOK ${duration_text(Date.parse(run.outcome.at) - run.since)}`));
    const strip: HTMLElement = el('div', 'vm-run-strip');
    const block = (name: string, tone: string, word: string): HTMLElement => { const one: HTMLElement = el('div', `tdc-strip-step vm-run-step ${tone}`); one.append(el('span', 'tdc-strip-name', name), el('span', 'tdc-strip-word', word)); return one; };
    const askWord: Record<string, [string, string]> = { waiting: ['vm-step-waiting', 'WAITING'], going: ['tdc-step-asking', 'ASKING'], yes: ['tdc-step-done', 'ANSWERED YES'], no: ['tdc-step-skipped', 'ANSWERED NO'], skipped: ['tdc-step-skipped', 'NOT NEEDED'] };
    const deployWord: Record<string, [string, string]> = { waiting: ['vm-step-waiting', 'WAITING'], going: ['tdc-step-going', 'UNDER WAY'], done: ['tdc-step-done', 'DONE'], 'not done': ['tdc-step-skipped', 'NOT DONE'] };
    const [askTone, askText] = askWord[run.ask] as [string, string];
    const [deployTone, deployText] = deployWord[run.deploy] as [string, string];
    strip.append(block('ASKS', askTone, askText), block('DEPLOY', deployTone, deployText));
    box.append(head, strip);
    if (run.outcome !== null) box.append(el('div', 'vm-run-outcome', run.outcome.words));
    return box;
  }

  /**
   * The deploy run's own question moves it: ASKING, then its answer.
   *
   * @param about - Whose line raised the question, and what it is for and about.
   * @param asked - The answer, when it comes.
   *
   * @example
   * ```ts
   * this.deploy.deployAsk_follow(about, asked);
   * ```
   */
  public deployAsk_follow(about: AskAbout, asked: Promise<string | null>): void {
    if (this.chrisRun !== null && this.chrisRun.outcome === null && about.mine && about.purpose === STRATUS_PROMPT_PURPOSES.chrisDeploy && about.subject['vm'] === this.chrisRun.vm) {
      this.chrisRun = { ...this.chrisRun, ask: 'going' };
      this.face.screen_draw();
      void asked.then((value: string | null): void => {
        if (this.chrisRun === null || this.chrisRun.outcome !== null) return;
        const yes: boolean = answer_isYes(value);
        this.chrisRun = { ...this.chrisRun, ask: yes ? 'yes' : 'no', deploy: yes ? 'going' : this.chrisRun.deploy };
        this.face.screen_draw();
      });
    }
  }
}
