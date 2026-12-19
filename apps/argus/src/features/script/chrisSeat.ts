/**
 * @file The CHRIS DEPLOY seat of the script screen (docs/stratus.adoc, D17): the deploy line's form, what runs of the machine's ChRIS beside it, and what `chris deploy --plan` says the line would do, asked once per line text and kept (`chrisPlans`), forgotten whenever the screen reads its standing again. Built and held by the screen; reached through its face.
 *
 * Key components:
 * `ChrisSeat`: CHRIS DEPLOY's body and side column, `chrisPlans`.
 *
 * Typical usage:
 * ```ts
 * const nodes: HTMLElement[] = this.chrisSeat.chrisDeploy_make(step);
 * ```
 *
 * Dependencies: the screen's face (`ScriptFace`), `chris deploy --plan`.
 *
 * @module
 */
import { CHRIS_PROFILE_OFFERS, chrisPlanModelSchema, STRATUS_CHRIS_PLAN_MODEL_KIND, type ChrisPlanModel, type ChrisStatusRow } from '@fnndsc/menu';

import type { ScriptFace } from './face.js';
import type { QuietAnswer, ChrisAbsence } from './hooks.js';
import { line_parse, lineOption_get, lineOption_set, type ScriptLine, type ScriptStep } from './model.js';
import { answerModel_extract } from '../../calypso/answerModel.js';
import { el } from '../takeover/el.js';
import { section_make, pairs_make } from '../takeover/sections.js';

/**
 * How CUBE's live standing reads in the side column.
 *
 * @param live - What `chris status` read from the running ChRIS, or null.
 * @returns The CUBE value text.
 */
function cubeStanding_text(live: ChrisStatusRow['live']): string {
  if (live === null) return '—';
  if (live.cube.status === null) return 'DOES NOT ANSWER';
  const admin: string = live.cube.admin === true ? ' · CHRIS SIGNS IN' : live.cube.admin === false ? ' · CHRIS DOES NOT SIGN IN' : '';
  return `ANSWERS ${live.cube.status}${admin}`;
}

/**
 * How porter's live standing reads in the side column.
 *
 * @param chris - What `chris status` read of the ChRIS.
 * @returns The PORTER value text.
 */
function porterStanding_text(chris: ChrisStatusRow): string {
  const porter = chris.live?.porter ?? null;
  if (porter === null) return chris.porter === null ? 'none deployed' : '—';
  if (porter.status === null) return 'DOES NOT ANSWER';
  const sessions: string = porter.sessions !== null ? ` · ${porter.sessions} OPEN` : '';
  const version: string = porter.version !== null ? ` · ${porter.version}` : '';
  return `ANSWERS ${porter.status}${sessions}${version}`;
}

/**
 * The key-value rows describing what runs of a deployed ChRIS.
 *
 * @param chris - What `chris status` read of the ChRIS.
 * @returns The pairs for `pairs_make`.
 */
function chrisPairs_build(chris: ChrisStatusRow): Array<[string, string]> {
  const live = chris.live;
  const image: string = chris.image === null
    ? 'not recorded by the deploy'
    : `${chris.image}${chris.porterVersion !== null ? ` · porter ${chris.porterVersion}` : ''} (as deployed)`;
  const accounts: string = live?.accounts == null
    ? `not read${live?.accountsWhy ? `: ${live.accountsWhy}` : ''}`
    : String(live.accounts.length);
  return [
    ['CUBE', cubeStanding_text(live)],
    ['PORTER', porterStanding_text(chris)],
    ['IMAGE', image],
    ['ACCOUNTS', accounts],
    ['DEPLOYED', chris.deployed.slice(0, 16).replace('T', ' ')],
  ];
}

/**
 * The note line for open porter sessions affected by a deploy restart, or null when porter does not restart.
 *
 * @param plan - The deploy plan.
 * @returns The span element, or null.
 */
function porterSessions_note(plan: ChrisPlanModel): HTMLElement | null {
  const restartsPorter: boolean = plan.restarts.some((one: string): boolean => one.startsWith('porter (') || one.startsWith('CUBE and porter'));
  if (plan.sessions === null || !restartsPorter) return null;
  const cls: string = `tdc-prose${plan.sessions > 0 ? ' ss-would-reboot' : ' tdc-quiet'}`;
  const text: string = plan.sessions === 0
    ? 'no porter session is open now'
    : `${plan.sessions} porter session${plan.sessions === 1 ? '' : 's'} open now ${plan.sessions === 1 ? 'ends' : 'end'}`;
  return el('span', cls, text);
}

/**
 * Appends the changes, restarts, session impact and confirmation prose of an active deploy plan.
 *
 * @param note - The note element to populate.
 * @param plan - The deploy plan.
 * @param lineText - The deploy command line text.
 */
function planChanges_append(note: HTMLElement, plan: ChrisPlanModel, lineText: string): void {
  note.append(el('span', 'tdc-note-title', 'DEPLOY WOULD'));
  for (const change of plan.changes) note.append(el('span', 'tdc-prose', change));
  for (const restart of plan.restarts) note.append(el('span', 'tdc-prose ss-would-reboot', `restarts ${restart}`));
  const sessionsNote: HTMLElement | null = porterSessions_note(plan);
  if (sessionsNote !== null) note.append(sessionsNote);
  const pwClause: string = lineOption_get(lineText, '--admin-password-file') !== null ? ', unless the line names a password file' : '';
  const footer: string = plan.first === true
    ? `RUN shows all of this and asks before anything is deployed; the admin password is asked after you say yes${pwClause}.`
    : 'RUN shows all of this and asks before anything restarts.';
  note.append(el('span', 'tdc-prose tdc-quiet', footer));
}

/**
 * The script screen's CHRIS DEPLOY seat: its form, what runs of the ChRIS beside it, and what a deploy would do.
 *
 * @example
 * ```ts
 * protected readonly chrisSeat: ChrisSeat = new ChrisSeat(this.face);
 * ```
 */
export class ChrisSeat {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: ScriptFace) {}

  /**
   * Forgets what every deploy line would do: asked again when its seat draws it, after any line.
   *
   * @example
   * ```ts
   * this.chrisSeat.plans_forget();
   * ```
   */
  public plans_forget(): void {
    this.chrisPlans.clear();
  }

  /** What a `chris deploy` line would do, by the line's text, as `--plan` answered it (null while asked or when it did not answer). */
  public readonly chrisPlans: Map<string, ChrisPlanModel | null> = new Map();

  public chrisDeploy_make(step: ScriptStep): HTMLElement[] {
    const line: ScriptLine = step.lines[0] as ScriptLine;
    const name: string = line_parse(line.text).subject ?? '';
    const profiles: HTMLElement = el('div', 'tdc-families');
    profiles.append(el('span', 'tdc-pair-label', 'PROFILE'));
    const chosen: string = lineOption_get(line.text, '--profile') ?? 'minimal';
    // Every profile stratus knows, from the one list it deploys from; one not built yet is shown and never offered (a-control-offers-only-what-can-be-done).
    for (const offer of CHRIS_PROFILE_OFFERS) {
      const pill: HTMLButtonElement = el('button', `tdc-family${offer.name === chosen ? ' tdc-family-on' : ''}`, offer.name.toUpperCase());
      pill.type = 'button';
      pill.disabled = this.face.busy !== null || !offer.built;
      if (!offer.built) pill.title = 'not built yet';
      pill.addEventListener('click', (): void => { this.face.hooks.voice.pill(offer.name); line.text = lineOption_set(line.text, '--profile', offer.name); this.face.edited = true; this.face.screen_draw(); });
      profiles.append(pill);
    }
    return [
      this.face.rows.lineBoxNumbered_make(line),
      // loop: ss-chris-deploy
      this.face.rows.runRow_make(step, line, 'bill'),
      pairs_make([['ON', name], ['DEPLOYS', 'CUBE with its workers, Postgres, dragonfly, nats and pfcon, through the bastion; asks the admin password once, hidden']]),
      profiles,
      this.face.edits.optionField_make(line, '--compute', 'COMPUTE', `the pfcon resource's name (default ${name})`),
      this.face.edits.optionField_make(line, '--host', 'HOST', 'cube.example.org · writes the A record, or waits until it is set at the registrar'),
      this.face.edits.optionField_make(line, '--porter', 'PORTER', 'porter.example.org · the mise web door for this ChRIS'),
      this.face.edits.optionField_make(line, '--admin-password-file', 'PASSWORD FILE', 'a file on the host; leave empty to be asked'),
      el('p', 'tdc-prose tdc-quiet', 'Running it again resumes where it stopped: a deploy waiting on DNS reads ready and continues from there.'),
    ];
  }

  /**
   * What runs of the ChRIS, beside its deploy line (a-change-is-a-loop,
   * clauses 1, 2 and 5): CUBE's answer and the admin's sign-in, porter's
   * health, sessions and version, the image deployed, CUBE's accounts, with
   * when they were read; then what the line would do as `chris deploy
   * --plan` says it (the changes, the restarts, the sessions a porter
   * restart ends). After a deploy both are read again: the render is the receipt.
   *
   * @param step - The seat.
   * @param chris - What runs, as `chris status` read it.
   * @returns The side column.
   *
   * @example
   * ```ts
   * : step.kind === 'chris deploy' && chris !== null ? this.chrisSeat.chrisSide_make(step, chris)
   * ```
   */
  public chrisSide_make(step: ScriptStep, chris: ChrisStatusRow): HTMLElement {
    const aside: string = chris.live === null ? 'NOT READ' : `READ ${chris.live.at.slice(11, 16)} UTC`;
    const side: HTMLElement = section_make('THE CHRIS · AS IT RUNS', 'ss-col-side', aside);
    const running: HTMLElement | null = this.face.runningNote_make(step);
    if (running !== null) side.append(running);
    side.append(pairs_make(chrisPairs_build(chris)));
    const line: ScriptLine | undefined = step.lines[0];
    if (line === undefined) return side;
    side.append(this.chrisPlanNote_make(line));
    side.append(this.face.edits.editedSlot_make());
    return side;
  }

  /**
   * A deploy seat where nothing is deployed yet (a-change-is-a-loop, clauses
   * 1 and 2): no ChRIS stands on the machine, as `chris status` read it, with
   * when; then what the first deploy would put up, as `--plan` says it.
   *
   * @param step - The seat.
   * @param vm - The VM.
   * @param absent - When it was read absent.
   * @returns The side column.
   *
   * @example
   * ```ts
   * const side: HTMLElement = this.chrisSeat.chrisFirstSide_make(step, vm, absent);
   * ```
   */
  public chrisFirstSide_make(step: ScriptStep, vm: string, absent: ChrisAbsence): HTMLElement {
    const side: HTMLElement = section_make('THE CHRIS · AS IT RUNS', 'ss-col-side', absent.at === null ? 'READ' : `READ ${absent.at.slice(11, 16)} UTC`);
    const running: HTMLElement | null = this.face.runningNote_make(step);
    if (running !== null) side.append(running);
    side.append(pairs_make([['CUBE', `none deployed on ${vm}`], ['PORTER', 'none deployed'], ['ACCOUNTS', 'none: no CUBE yet']]));
    const line: ScriptLine | undefined = step.lines[0];
    if (line !== undefined) side.append(this.chrisPlanNote_make(line));
    side.append(this.face.edits.editedSlot_make());
    return side;
  }

  /**
   * What a deploy line would do, as `chris deploy … --plan` says it.
   *
   * @param line - The deploy line.
   * @returns The note.
   *
   * @example
   * ```ts
   * side.append(this.chrisPlanNote_make(line));
   * ```
   */
  public chrisPlanNote_make(line: ScriptLine): HTMLElement {
    if (!this.chrisPlans.has(line.text)) this.chrisPlan_ask(line.text);
    const plan: ChrisPlanModel | null | undefined = this.chrisPlans.get(line.text);
    const note: HTMLElement = el('div', `tdc-note ss-note-deploy${plan?.asks === true ? ' tdc-note-bill' : ''}`);
    if (plan === null || plan === undefined) {
      note.append(el('span', 'tdc-note-title', 'DEPLOY WOULD'), el('span', 'tdc-prose tdc-quiet', 'reading what a deploy would do: chris deploy … --plan'));
      return note;
    }
    if (!plan.asks) {
      note.append(el('span', 'tdc-note-title', 'ALREADY DEPLOYED AS WRITTEN'), el('span', 'tdc-prose tdc-quiet', 'running it again changes and restarts nothing; it only checks what is there'));
      return note;
    }
    planChanges_append(note, plan, line.text);
    return note;
  }

  /**
   * Asks what a deploy line would do, once per text of it.
   *
   * @param text - The `chris deploy` line.
   *
   * @example
   * ```ts
   * if (!this.chrisPlans.has(line.text)) this.chrisPlan_ask(line.text);
   * ```
   */
  public chrisPlan_ask(text: string): void {
    this.chrisPlans.set(text, null);
    void this.face.hooks.ask(`${text} --plan`).then((answer: QuietAnswer): void => {
      this.chrisPlans.set(text, answerModel_extract(answer, STRATUS_CHRIS_PLAN_MODEL_KIND, (data: unknown) => chrisPlanModelSchema.safeParse(data)));
      this.face.chrisPlan_show(text);
    }, (): void => undefined);
  }
}
