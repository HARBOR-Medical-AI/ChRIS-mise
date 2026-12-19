/**
 * @file The USERS seat of the script screen (docs/stratus.adoc, D17): the script's user lines, ADD's form (kept across draws in `userForm`), and beside them the accounts CUBE holds as `chris status` read them. Built and held by the screen; reached through its face.
 *
 * Key components:
 * `UsersSeat`: USERS' body and side column, ADD's form.
 *
 * Typical usage:
 * ```ts
 * const nodes: HTMLElement[] = this.usersSeat.users_make(step);
 * ```
 *
 * Dependencies: the screen's face (`ScriptFace`).
 *
 * @module
 */
import { EMAIL, USER_NAME, type ChrisStatusRow } from '@fnndsc/menu';

import type { ScriptFace } from './face.js';
import { line_parse, lineOption_get, userLine_build, workingCopy_derive, type ScriptLine, type ScriptStep } from './model.js';
import { el } from '../takeover/el.js';
import { section_make, pairs_make } from '../takeover/sections.js';
import { READ_ASKS, READ_HELD, type ReadHold } from '../takeover/tier.js';

/**
 * The script screen's USERS seat: the user lines, ADD's form, and what CUBE holds beside them.
 *
 * @example
 * ```ts
 * protected readonly usersSeat: UsersSeat = new UsersSeat(this.face);
 * ```
 */
export class UsersSeat {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: ScriptFace) {}

  /** The USERS form's words, kept across redraws. */
  private userForm: { name: string; email: string; passwordFile: string } = { name: '', email: '', passwordFile: '' };

  /**
   * CUBE's accounts beside the script's user lines (a-change-is-a-loop,
   * clause 1): each line wears whether CUBE holds its account, and an account
   * CUBE holds with no line is said too; after ADD they are read again, so
   * the new account appearing is the receipt.
   *
   * @param step - The USERS seat.
   * @param chris - What runs, as `chris status` read it.
   * @returns The side column.
   *
   * @example
   * ```ts
   * : step.kind === 'users' && chris !== null ? this.usersSeat.usersSide_make(step, chris) : this.state_make(step);
   * ```
   */
  public usersSide_make(step: ScriptStep, chris: ChrisStatusRow): HTMLElement {
    const live = chris.live;
    const side: HTMLElement = section_make('IN THE CHRIS · ITS ACCOUNTS', 'ss-col-side', live === null ? 'NOT READ' : `READ ${live.at.slice(11, 16)} UTC`);
    if (live?.accounts == null) {
      side.append(el('p', 'tdc-prose tdc-quiet', `CUBE's accounts were not read${live?.accountsWhy ? `: ${live.accountsWhy}` : ''}.`));
      return side;
    }
    const lined: Set<string> = new Set(step.lines.map((line: ScriptLine): string => line_parse(line.text).subject ?? '').filter((name: string): boolean => name !== ''));
    const held: Set<string> = new Set(live.accounts.map((one): string => one.username));
    const rows: Array<[string, string]> = [
      ...[...lined].map((name: string): [string, string] => [name.toUpperCase(), held.has(name) ? 'IN CUBE · IN THE SCRIPT' : 'NOT IN CUBE YET · ITS LINE ADDS IT']),
      ...live.accounts.filter((one): boolean => !lined.has(one.username)).map((one): [string, string] => [one.username.toUpperCase(), `IN CUBE · NO LINE${one.username === 'chris' ? ' (the admin)' : ''}`]),
    ];
    side.append(pairs_make(rows), el('p', 'tdc-prose tdc-quiet', `${live.accounts.length} account${live.accounts.length === 1 ? '' : 's'} in CUBE (its all_users group). An existing name is left unchanged.`));
    return side;
  }

  public users_make(step: ScriptStep): HTMLElement[] {
    const nodes: HTMLElement[] = [];
    const list: HTMLElement = el('div', 'ss-users');
    for (const line of step.lines) {
      const row: HTMLElement = this.face.rows.lineBoxNumbered_make(line);
      const commands: HTMLElement = el('div', 'tdc-commands');
      // loop: ss-user-add
      const run: HTMLButtonElement = this.face.rows.linePill_make('RUN', line.text, step.key, 'quiet');
      run.classList.add('ss-run');
      run.dataset['line'] = String(line.number);
      commands.append(run);
      row.append(commands);
      list.append(row);
    }
    nodes.push(list);
    const form: HTMLElement = el('div', 'tdc-lever-group ss-user-form');
    form.append(el('span', 'tdc-section-title', 'THE NEXT USER'));
    const field = (key: 'name' | 'email' | 'passwordFile', label: string, placeholder: string): HTMLElement => {
      const row: HTMLElement = el('div', 'tdc-name-row');
      const tag: HTMLElement = el('label', 'tdc-pair-label', label);
      const input: HTMLInputElement = el('input', 'tdc-name-input');
      input.id = `ss-user-${key}`;
      tag.setAttribute('for', input.id);
      input.value = this.userForm[key];
      input.placeholder = placeholder;
      input.spellcheck = false;
      input.autocomplete = 'off';
      input.disabled = this.face.busy !== null;
      input.addEventListener('input', (): void => { this.userForm[key] = input.value.trim(); this.userAdd_redraw(step); });
      row.append(tag, input);
      return row;
    };
    form.append(field('name', 'NAME', 'a login, e.g. rudolph'), field('email', 'EMAIL', 'where CUBE sends mail'), field('passwordFile', 'PASSWORD FILE', 'a file on the host; leave empty to be asked when the line runs'));
    // The ChRIS the account goes to: the seat's lines' own, else the machine the screen is on (never left to the kernel to pick).
    const on: string = step.lines.map((line: ScriptLine): string | null => lineOption_get(line.text, '--on')).find((value): value is string => value !== null) ?? this.face.usersVm_get(step);
    const commands: HTMLElement = el('div', 'tdc-commands ss-user-add');
    form.append(commands);
    nodes.push(form, el('p', 'tdc-prose tdc-quiet', 'Each user is a line of the script, so the accounts are written down, not remembered. ADD appends the line, saves the working copy, then runs it. Stratus asks first, naming the account and the ChRIS; answering no makes nothing and the line stays in the script. A name CUBE already has is left unchanged, without asking. The password never shows here: it is asked hidden, or read from the file the line names.'));
    this.userAdd_fill(commands, step, on);
    return nodes;
  }

  private userAdd_redraw(step: ScriptStep): void {
    const commands: HTMLElement | null = this.face.parts.body.querySelector('.ss-user-add');
    if (commands === null) return;
    // The ChRIS the account goes to: the seat's lines' own, else the machine the screen is on (never left to the kernel to pick).
    const on: string = step.lines.map((line: ScriptLine): string | null => lineOption_get(line.text, '--on')).find((value): value is string => value !== null) ?? this.face.usersVm_get(step);
    this.userAdd_fill(commands, step, on);
  }

  /**
   * Derives the first refusal reason for the current user form and target ChRIS, or null when valid.
   *
   * @param step - The USERS seat.
   * @param chrisWhy - Any ChRIS deployment refusal reason.
   * @returns The refusal label, or null when the form can run.
   */
  private userAddRefusal_derive(step: ScriptStep, chrisWhy: string | null): string | null {
    const { name, email } = this.userForm;
    if (name === '') return 'NAME';
    if (!USER_NAME.test(name)) return 'NAME IS 4–32 OF A-Z 0-9 . @ + - _, NOT LEADING - OR @';
    if (email === '') return 'EMAIL';
    if (!EMAIL.test(email)) return 'EMAIL MUST BE AN ADDRESS';
    if (step.lines.some((line: ScriptLine): boolean => line_parse(line.text).subject === name)) return 'ALREADY A LINE';
    return chrisWhy;
  }

  /**
   * Appends the new user line, saves the working copy, and sends the line once permitted.
   *
   * @param line - The built `chris user add` line.
   */
  private async userAdd_submit(line: string): Promise<void> {
    // A READ session that can be raised asks the password first; the line is appended only once it may run.
    if (this.face.hold_derive(line) === 'asks' && this.face.hooks.elevate_ask !== null && !(await this.face.hooks.elevate_ask(line))) return;
    const number: number = (this.face.lines.at(-1)?.number ?? 0) + 1;
    const added: ScriptLine = { number, text: line, state: 'ready', detail: '', running: null };
    this.face.lines.push(added);
    this.face.steps = this.face.steps_derive(this.face.lines);
    this.face.edited = true;
    this.userForm = { name: '', email: '', passwordFile: '' };
    // The line is written before it runs, so the account it makes is always declared (a-change-is-a-loop, clause 3):
    // a save refused runs nothing. The engine's question, naming the account and the ChRIS, is the confirm (clause 4).
    await this.face.save_send();
    if (this.face.edited) return;
    await this.face.line_send(line, 'users');
  }

  /**
   * Resolves the display host name for the target ChRIS deployment.
   *
   * @param on - The target VM name or empty string.
   * @returns The host name or fallback phrase.
   */
  private userHost_resolve(on: string): string {
    try {
      const target: string = on === '' ? [...this.face.chrisSeen.keys()][0] ?? '' : on;
      return new URL(this.face.chrisRow_get(target)?.url ?? '').host;
    } catch {
      return on === '' ? 'the ChRIS' : `${on}'s ChRIS`;
    }
  }

  /**
   * Appends the explanatory offer or ChRIS refusal note beneath the ADD command row.
   *
   * @param commands - The command container element.
   * @param on - The target VM name or empty string.
   * @param chrisWhy - Any ChRIS deployment refusal reason.
   * @param refusal - The overall refusal reason, or null.
   * @param heldByDoor - Whether the session tier blocks the command.
   */
  private userOffer_append(commands: HTMLElement, on: string, chrisWhy: string | null, refusal: string | null, heldByDoor: boolean): void {
    const { name, email } = this.userForm;
    const host: string = this.userHost_resolve(on);
    if (chrisWhy !== null && refusal === chrisWhy) {
      const targetText: string = on === '' ? 'No ChRIS is deployed' : `No ChRIS is deployed on ${on}`;
      commands.append(el('p', 'tdc-prose ss-user-offer', chrisWhy === 'WHICH CHRIS'
        ? `stratus runs ${this.face.chrisSeen.size} ChRIS (${[...this.face.chrisSeen.keys()].join(', ')}): add --on to the line to pick one. Nothing is made until you do.`
        : `${targetText} (per chris status), so the line would be refused. Deploy one first on the CHRIS DEPLOY seat.`));
    } else if (refusal === null && !heldByDoor) {
      const editSuffix: string = this.face.edited ? ', with the script\'s other edits' : '';
      commands.append(el('p', 'tdc-prose ss-user-offer', `ADD makes ${name} (${email}) on ${host}, a login that can sign in. The line is saved to ${workingCopy_derive(this.face.path)} first${editSuffix}, then run, and stratus asks before the account is made. stratus cannot remove an account; CUBE's admin can.`));
    }
  }

  /**
   * Sets `title` and `type` on the ADD button in the exact attribute order used by the seat.
   *
   * @param add - The ADD button element.
   * @param line - The composed `chris user add` line.
   * @param heldByDoor - Whether READ mode blocks the button.
   * @param asksFirst - Whether READ mode asks for elevation before running.
   */
  private addButton_configure(add: HTMLButtonElement, line: string, heldByDoor: boolean, asksFirst: boolean): void {
    if (heldByDoor) add.title = `refused: ${READ_HELD}`;
    else if (asksFirst) add.title = `${READ_ASKS}: the user line`;
    add.type = 'button';
    if (!heldByDoor && !asksFirst) add.title = `appends, saves, then runs; stratus asks first: ${line}`;
  }

  private userAdd_fill(commands: HTMLElement, step: ScriptStep, on: string): void {
    commands.replaceChildren();
    const { name, email, passwordFile } = this.userForm;
    // A refusal the line would meet, when the screen can know it, is said on ADD before the press (a-change-is-a-loop, clause 2).
    const chrisWhy: string | null = this.face.userAddChris_why(on);
    const refusal: string | null = this.userAddRefusal_derive(step, chrisWhy);
    const line: string = userLine_build(name || '<name>', email || '<email>', passwordFile, on);
    // The door's hold comes before the form's: in a READ session that cannot be raised ADD is refused whatever the form holds; one that can asks first.
    const doorHold: ReadHold = this.face.hold_derive('chris user add');
    const heldByDoor: boolean = doorHold === 'held';
    const asksFirst: boolean = doorHold === 'asks' && refusal === null;
    // loop: ss-user-add
    const add: HTMLButtonElement = el('button', `tdc-pill tdc-pill-plain${asksFirst ? ' tdc-pill-asks' : ''}`, heldByDoor ? 'ADD · REFUSED' : refusal === null ? 'ADD' : `ADD · ${refusal}`);
    this.addButton_configure(add, line, heldByDoor, asksFirst);
    add.disabled = heldByDoor || refusal !== null || this.face.busy !== null;
    add.addEventListener('click', (): void => {
      this.face.hooks.voice.pill('ADD');
      void this.userAdd_submit(line);
    });
    commands.append(add, el('span', 'tdc-mono ss-user-line', line));
    // What ADD would do, or why it is refused, stands under it before the press (clause 2).
    this.userOffer_append(commands, on, chrisWhy, refusal, heldByDoor);
  }
}
