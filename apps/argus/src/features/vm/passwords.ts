/**
 * @file An account's password on ITS USERS (docs/stratus.adoc, D17 revised): typed and typed again or GENERATE'd (shown once, until it is set), SET in the row, the admin's restart asked in the row, the receipt in the row, and the engine's hidden questions while its line runs answered from the row (`passwordFeed`), never the log, the strip or a command line. Built and held by the controller; reached through its face.
 *
 * Key components:
 * `VmPasswords`: a row's password, its SET and receipt, the engine answered from it.
 *
 * Typical usage:
 * ```ts
 * const parts: HTMLElement[] = this.passwords.passwordSet_make('jennings');
 * ```
 *
 * Dependencies: the controller's face (`VmFace`).
 *
 * @module
 */
import { type PromptKind, STRATUS_PROMPT_PURPOSES } from '@fnndsc/menu';

import type { VmFace } from './face.js';
import { CHRIS_ADMIN_NAME, passwordPair_why } from './model.js';
import { READ_HELD_SHORT } from './parts.js';
import type { AskAbout } from '../script/model.js';
import { el } from '../takeover/el.js';
import type { ReadHold } from '../takeover/tier.js';

/**
 * An account's password, set in its row: typed twice or generated, SET, and the engine's hidden questions answered from the row.
 *
 * @example
 * ```ts
 * private readonly passwords: VmPasswords = new VmPasswords(this.vmFace);
 * ```
 */
export class VmPasswords {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: VmFace) {}

  /**
   * A machine opened: no password being written or set is the new machine's.
   *
   * @example
   * ```ts
   * this.passwords.machine_take();
   * ```
   */
  public machine_take(): void {
    this.passwordDrafts = new Map();
    this.passwordRuns = new Map();
  }

  /** A password being written in its row: typed, typed again, and the one GENERATE made (shown once, until it is set). */
  public passwordDrafts: Map<string, { typed: string; again: string; generated: string | null }> = new Map();

  /** Each row's password act: asking in the row (the admin's), setting, set (the receipt), refused or declined. */
  public passwordRuns: Map<string, { state: 'confirm' | 'setting' | 'set' | 'failed' | 'declined'; at: string; why: string }> = new Map();

  /** What answers the engine's hidden password questions while its line runs: never the log, the strip or a command line. */
  private passwordFeed: { line: string; account: string; secret: string } | null = null;

  /**
   * What the PASSWORD cell says: never the password; while it is set, that;
   * after, the receipt with when.
   *
   * @param name - The account.
   * @returns The cell's words.
   *
   * @example
   * ```ts
   * password: this.face.passwords.passwordCell_words(account.username),
   * ```
   */
  public passwordCell_words(name: string): string {
    const run = this.passwordRuns.get(name);
    if (run === undefined || run.state === 'confirm') return '•••• set';
    if (run.state === 'setting') return 'setting…';
    if (run.state === 'set') return `password set · ${run.at.slice(11, 16)}`;
    return run.state === 'declined' ? '•••• set · not changed' : '•••• set · not changed (refused)';
  }

  /**
   * The admin's password, asked once in its row: CUBE restarts to take it.
   *
   * @param name - The account.
   * @returns The question, YES and NO.
   */
  private passwordConfirm_make(name: string): HTMLElement {
    const ask: HTMLElement = el('div', 'vm-password-ask');
    ask.append(el('span', 'tdc-prose ss-would-reboot', `Set ${name}'s new password? CUBE restarts to apply it and is down for about a minute. The password is saved on this host and in the tenancy.`));
    // loop: vm-user-passwd
    const yes: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-bill vm-password-yes', 'YES · SET AND RESTART CUBE');
    yes.type = 'button';
    yes.addEventListener('click', (): void => { this.face.hooks.voice.pill('YES'); void this.passwordSet_send(name); });
    const no: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet vm-password-no', 'NO');
    no.type = 'button';
    no.addEventListener('click', (): void => { this.face.hooks.voice.pill('NO'); this.passwordRuns.set(name, { state: 'declined', at: new Date().toISOString(), why: '' }); this.face.screen_draw(); });
    ask.append(yes, no);
    return ask;
  }

  /**
   * The receipt in the row: setting, set, declined or refused; for the admin before any, that CUBE restarts.
   *
   * @param name - The account.
   * @param admin - Whether it is the admin.
   * @param run - The row's password act, when there was one.
   * @returns The receipt, or null when there is none to say.
   */
  private passwordReceipt_make(name: string, admin: boolean, run: { state: 'confirm' | 'setting' | 'set' | 'failed' | 'declined'; at: string; why: string } | undefined): HTMLElement | null {
    if (run !== undefined && run.state !== 'confirm') {
      const tone: string = run.state === 'failed' ? ' ss-would-refused' : ' tdc-quiet';
      return el('span', `tdc-prose vm-password-receipt${tone}`, this.receiptWords_derive(name, admin, run));
    }
    if (admin && run === undefined) {
      return el('span', 'tdc-prose tdc-quiet', 'a new password for chris restarts CUBE; you are asked here first');
    }
    return null;
  }

  /**
   * Formats the receipt words for an account's password act.
   *
   * @param name - The account.
   * @param admin - Whether it is the admin.
   * @param run - The active or finished password run.
   * @returns The receipt text.
   */
  private receiptWords_derive(name: string, admin: boolean, run: NonNullable<ReturnType<VmPasswords['passwordRuns']['get']>>): string {
    if (run.state === 'setting') return `setting ${name}'s password${admin ? ': CUBE is restarting' : ''}…`;
    if (run.state === 'set') return `password set · ${run.at.slice(11, 16)} UTC${admin ? ' · CUBE restarted with it' : ''}`;
    if (run.state === 'declined') return 'NO: the password was not changed';
    return `not set: ${run.why}`;
  }

  /**
   * Formats the note beside SET PASSWORD explaining whether it asks or acts immediately.
   *
   * @param hold - Whether the line is held, asks for elevation, or runs directly.
   * @param why - Why the password pair is invalid, or null.
   * @param admin - Whether the account is the ChRIS admin.
   * @param hidden - Whether the SET button is currently hidden.
   * @returns The note text.
   */
  private passwordSays_derive(hold: ReadHold, why: string | null, admin: boolean, hidden: boolean): string {
    if (hidden) return hold === 'held' && why === null ? READ_HELD_SHORT : '';
    const prefix: string = hold === 'asks' ? 'asks your password first, then ' : '';
    const act: string = admin ? 'asks here first: CUBE restarts to apply it' : 'sets it now, nothing else changes';
    return `${prefix}${act}`;
  }

  /**
   * A row's password, set in the row (the operator, 2026-11-07): NEW
   * PASSWORD and RETYPE, masked, their match checked as they are typed;
   * GENERATE fills both and shows the one it made, once; one button, SET
   * PASSWORD, drawn only once the two can be set. An ordinary account's
   * password is set at the press, unasked (reversible, bills nothing, makes
   * no account: a-change-is-a-loop 4a); the admin's restarts CUBE, so the row
   * asks once, in place. The receipt stands in the row.
   *
   * @param name - The account.
   * @returns The section's parts.
   *
   * @example
   * ```ts
   * password.append(...this.face.passwords.passwordSet_make(account.username));
   * ```
   */
  public passwordSet_make(name: string): HTMLElement[] {
    const admin: boolean = name === CHRIS_ADMIN_NAME;
    const draft = (): { typed: string; again: string; generated: string | null } => this.passwordDrafts.get(name) ?? { typed: '', again: '', generated: null };
    const run = this.passwordRuns.get(name);
    const parts: HTMLElement[] = [];
    const field = (id: string, label: string, value: string, set: (value: string) => void): { row: HTMLElement; input: HTMLInputElement } => {
      const row: HTMLElement = el('div', 'tdc-name-row');
      const tag: HTMLElement = el('label', 'tdc-pair-label', label);
      const input: HTMLInputElement = el('input', 'tdc-name-input vm-password-input');
      input.id = `vm-account-${id}`;
      input.type = 'password';
      input.autocomplete = 'new-password';
      input.spellcheck = false;
      input.value = value;
      input.disabled = this.face.busy !== null || run?.state === 'setting' || run?.state === 'confirm';
      tag.setAttribute('for', input.id);
      input.addEventListener('input', (): void => { set(input.value); refresh(); });
      row.append(tag, input);
      return { row, input };
    };
    const typed = field('password', 'NEW PASSWORD', draft().typed, (value: string): void => { this.passwordDrafts.set(name, { ...draft(), typed: value, generated: null }); });
    const again = field('retype', 'RETYPE', draft().again, (value: string): void => { this.passwordDrafts.set(name, { ...draft(), again: value, generated: null }); });
    const check: HTMLElement = el('span', 'tdc-prose vm-password-check', '');
    const shown: HTMLElement = el('span', 'tdc-prose vm-password-generated', '');
    const commands: HTMLElement = el('div', 'tdc-commands vm-password-commands');
    const generate: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet vm-password-generate', 'GENERATE');
    generate.type = 'button';
    generate.disabled = this.face.busy !== null;
    const hold: ReadHold = this.face.hold_derive(`chris passwd ${name}`);
    // loop: vm-user-passwd
    const set: HTMLButtonElement = el('button', `tdc-pill tdc-pill-plain${hold === 'asks' ? ' tdc-pill-asks' : ''} vm-password-set`, `SET PASSWORD · ${name}`);
    set.type = 'button';
    set.disabled = this.face.busy !== null;
    const says: HTMLElement = el('span', 'tdc-prose tdc-quiet vm-password-says', '');
    const refresh = (): void => {
      const current = draft();
      const why: string | null = passwordPair_why(current.typed, current.again);
      const started: boolean = current.typed !== '' || current.again !== '';
      check.textContent = !started ? '' : why ?? 'the two match';
      check.classList.toggle('ss-would-refused', started && why !== null);
      const generated: string | null = current.generated;
      shown.textContent = generated === null ? '' : `generated: ${generated} · shown only once: save it now`;
      shown.hidden = generated === null;
      // SET stands only when the two can be set and this session can set them.
      set.hidden = why !== null || hold === 'held' || run?.state === 'setting' || run?.state === 'confirm';
      says.textContent = this.passwordSays_derive(hold, why, admin, set.hidden);
    };
    generate.addEventListener('click', (): void => {
      this.face.hooks.voice.pill('GENERATE');
      const made: string = password_generate();
      this.passwordDrafts.set(name, { typed: made, again: made, generated: made });
      typed.input.value = made;
      again.input.value = made;
      refresh();
    });
    set.addEventListener('click', (): void => {
      this.face.hooks.voice.pill('SET PASSWORD');
      if (admin) { this.passwordRuns.set(name, { state: 'confirm', at: new Date().toISOString(), why: '' }); this.face.screen_draw(); return; }
      void this.passwordSet_send(name);
    });
    parts.push(typed.row, again.row, check, shown);
    // The admin's is asked once, here, in the row: CUBE restarts to take it.
    if (run?.state === 'confirm') {
      parts.push(this.passwordConfirm_make(name));
    } else {
      commands.append(generate, set, says);
      parts.push(commands);
    }
    // The receipt, in the row.
    const receipt: HTMLElement | null = this.passwordReceipt_make(name, admin, run);
    if (receipt !== null) parts.push(receipt);
    refresh();
    return parts;
  }

  /**
   * SET PASSWORD: the password first when the session must be raised, then
   * `chris passwd <name>`, its hidden questions answered from the row
   * (passwordFeed_answer); the password is dropped from the screen as it is
   * sent, and the row's receipt is the engine's answer.
   *
   * @param name - The account.
   */
  private async passwordSet_send(name: string): Promise<void> {
    const context = this.face.accounts.accountContext;
    const draft = this.passwordDrafts.get(name);
    if (context === null || draft === undefined || passwordPair_why(draft.typed, draft.again) !== null) return;
    const line: string = `chris passwd ${name} --on ${this.face.vm}`;
    if (this.face.hold_derive(line) === 'asks' && this.face.hooks.elevate_ask !== null && !(await this.face.hooks.elevate_ask(line))) {
      this.passwordRuns.delete(name);
      this.face.screen_draw();
      return;
    }
    this.passwordFeed = { line, account: name, secret: draft.typed };
    this.passwordDrafts.delete(name);
    this.passwordRuns.set(name, { state: 'setting', at: new Date().toISOString(), why: '' });
    this.face.accounts.open_set(name);
    this.face.screen_draw();
    let ok: boolean = false;
    try {
      ok = await this.face.line_send(line, context.step.key);
    } finally {
      this.passwordFeed = null;
    }
    this.passwordOutcome_record(name, line, ok);
  }

  /**
   * Records the outcome of `chris passwd`, redraws the screen, and keeps the editor in view.
   *
   * @param name - The account.
   * @param line - The command line that ran.
   * @param ok - Whether the command succeeded.
   */
  private passwordOutcome_record(name: string, line: string, ok: boolean): void {
    const declined: boolean = this.face.refusal?.declined === true && this.face.refusal.line === line;
    const at: string = new Date().toISOString();
    this.passwordRuns.set(
      name,
      ok && !declined
        ? { state: 'set', at, why: '' }
        : { state: declined ? 'declined' : 'failed', at, why: (this.face.refusal?.why ?? 'the session refused it').replace(/^chris passwd: /, '') },
    );
    this.face.screen_draw();
    // The row stays in view: its receipt is where the press was.
    const editor: HTMLElement | null = this.face.parts.body.querySelector('.vm-account-edit');
    if (editor !== null && typeof editor.scrollIntoView === 'function') editor.scrollIntoView({ block: 'nearest' });
  }

  /**
   * The answer the row gives the engine while its password line runs: the
   * password to its hidden questions (asked, then asked again), and yes to
   * the admin's restart question, which the row already asked. Anything
   * else is the operator's to answer.
   *
   * @param about - Whose line raised the question, and what it is for and about.
   * @param kind - Its kind.
   * @returns The answer, or null when the row has none.
   *
   * @example
   * ```ts
   * const fed: string | null = this.passwords.passwordFeed_answer(about, kind);
   * ```
   */
  public passwordFeed_answer(about: AskAbout, kind: PromptKind): string | null {
    const feed = this.passwordFeed;
    // Only the question of the row's own line, in flight now, about this machine and this account, for the
    // purpose the row asked it for, and of the kind expected: anything else is the operator's to answer.
    if (feed === null || this.face.busy?.line !== feed.line || !about.mine || about.line !== feed.line) return null;
    if (about.subject['vm'] !== this.face.vm || about.subject['account'] !== feed.account) return null;
    if (kind === 'secret' && about.purpose === STRATUS_PROMPT_PURPOSES.chrisPasswordNew) return feed.secret;
    if (kind === 'confirm' && feed.account === CHRIS_ADMIN_NAME && about.purpose === STRATUS_PROMPT_PURPOSES.chrisPasswordRestart) return 'y';
    return null;
  }
}

/**
 * A new password, made here: 24 random bytes as base64url, 32 characters.
 *
 * @returns The password.
 */
function password_generate(): string {
  const bytes: Uint8Array = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
