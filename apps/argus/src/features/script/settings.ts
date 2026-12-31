/**
 * @file The script screen's SETTINGS seat: a field for each `@param` of the
 * script, the passwords its accounts will need, and PLAY, which runs every
 * line with those values.
 *
 * A script's values are typed here, never written into it: the screen hands
 * them to `play --status`, so each line is read and shown as it will run,
 * and to `play`. This browser keeps them for the script. A password is never
 * one of them: its pill sends `chris user password`, which asks for it
 * hidden and keeps it on the stratus host.
 *
 * Key components:
 * - `ScriptSettings`: the values, what is missing, and the seat.
 * - `SETTINGS_VIEW`: the seat's key on the rail.
 *
 * Typical usage:
 * ```ts
 * this.settings.script_set(path, text);
 * const line: string = `play ${path_write(path)} --status${this.settings.words_get()}`;
 * ```
 *
 * Dependencies: the script's own `@param` reader (`@fnndsc/menu`), the screen's face.
 */
import { path_write, scriptParams_read, word_write, type ScriptParamAbout } from '@fnndsc/menu';

import type { ScriptFace } from './face.js';
import { line_parse, lineOption_get, lineYes_drop, scriptName_derive, type ScriptLine, type ScriptStep } from './model.js';
import { el } from '../takeover/el.js';
import { section_make } from '../takeover/sections.js';

/** The seat's key on the rail. */
export const SETTINGS_VIEW: string = 'settings';

/** The localStorage key the values are kept under, by script. */
const SETTINGS_STORAGE_KEY: string = 'argus.script.settings';

/** How long after the last key the lines are read again with the values, in milliseconds. */
const SETTLE_MS: number = 500;

/** How often the lines are read again while a script plays, in milliseconds. */
const PLAY_POLL_MS: number = 10_000;

/** The lines whose machines bill once they have run. */
const BILLING_LINE: RegExp = /^(?:cluster|vm) build\b/;

/** An account a line will make whose password no file gives. */
interface PasswordNeed {
  /** The account. */
  readonly username: string;
  /** The ChRIS it will be on, `''` when the line does not say. */
  readonly on: string;
  /** Whether its password is saved. */
  readonly saved: boolean;
}

/**
 * Every script's values as this browser keeps them.
 *
 * @returns The values by script path; none when nothing readable is kept.
 */
function kept_read(): Record<string, Record<string, string>> {
  try {
    const read: unknown = JSON.parse(window.localStorage.getItem(SETTINGS_STORAGE_KEY) ?? '{}');
    return typeof read === 'object' && read !== null ? read as Record<string, Record<string, string>> : {};
  } catch {
    return {};
  }
}

/**
 * The script screen's settings.
 *
 * @example
 * ```ts
 * protected readonly settings: ScriptSettings = new ScriptSettings(this.face);
 * ```
 */
export class ScriptSettings {
  /** The script's settings, in its order. */
  private params: ScriptParamAbout[] = [];
  /** What is typed for each. */
  private values: Map<string, string> = new Map();
  /** The script they are of. */
  private path: string = '';

  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: ScriptFace) {}

  /**
   * Takes the script now on the screen: its settings, and what this browser
   * kept for them. A working copy just written keeps what is typed.
   *
   * @param path - The script.
   * @param text - Its text.
   *
   * @example
   * ```ts
   * this.settings.script_set(path, text);
   * ```
   */
  public script_set(path: string, text: string): void {
    const carried: Map<string, string> = scriptName_derive(this.path) === scriptName_derive(path) ? this.values : new Map<string, string>();
    this.path = path;
    this.params = scriptParams_read(text);
    const kept: Record<string, string> = kept_read()[path] ?? {};
    this.values = new Map(this.params.map((param: ScriptParamAbout): [string, string] => [param.name, carried.get(param.name) ?? kept[param.name] ?? param.fallback ?? '']));
  }

  /**
   * Whether the script asks for any.
   *
   * @returns True when it has a SETTINGS seat.
   *
   * @example
   * ```ts
   * if (this.settings.shown_is()) views.push({ key: SETTINGS_VIEW, label: 'SETTINGS' });
   * ```
   */
  public shown_is(): boolean {
    return this.params.length > 0;
  }

  /**
   * The settings that must be given and are not.
   *
   * @returns Their names, as a field's label has them.
   *
   * @example
   * ```ts
   * const missing: string[] = this.settings.missing_list(); // ['NAME']
   * ```
   */
  public missing_list(): string[] {
    return this.params.filter((param: ScriptParamAbout): boolean => param.fallback === undefined && this.value_get(param) === '').map((param: ScriptParamAbout): string => param.name.replaceAll('_', ' '));
  }

  /**
   * The values as `play` takes them: each that is not the script's own default.
   *
   * @returns ` --param NAME=hub …`, or `''`.
   *
   * @example
   * ```ts
   * `play ${path_write(path)}${this.settings.words_get()}`;
   * ```
   */
  public words_get(): string {
    return this.params.map((param: ScriptParamAbout): string => {
      const value: string = this.value_get(param);
      return value === '' || value === param.fallback ? '' : ` --param ${word_write(`${param.name}=${value}`)}`;
    }).join('');
  }

  /**
   * Reads the lines again now and then while a script plays, so the rail follows it.
   *
   * @example
   * ```ts
   * if (line.startsWith('play ')) this.settings.play_follow();
   * ```
   */
  public play_follow(): void {
    this.face.timers.timeout_set('play', PLAY_POLL_MS, (): void => {
      if (this.face.left || this.face.busy?.line.startsWith('play ') !== true) return;
      void this.face.standings_refresh().then((): void => {
        if (this.face.left) return;
        // A question may stand with a word half typed in it: the frame moves, the body stays.
        if (this.face.ask === null) this.face.screen_draw();
        this.play_follow();
      });
    });
  }

  /**
   * The seat: the fields, the passwords and PLAY, beside what a play prints.
   *
   * @returns Its columns.
   *
   * @example
   * ```ts
   * body.append(...this.settings.settings_make());
   * ```
   */
  public settings_make(): HTMLElement[] {
    const form: HTMLElement = section_make('SETTINGS', 'ss-col-form', this.aside_derive());
    form.append(el('p', 'tdc-prose', 'What this script needs to know. The values are used when it runs and are not written into it. This browser remembers them.'));
    for (const param of this.params) form.append(this.field_make(param));
    const side: HTMLElement = section_make('RUN IT', 'ss-col-side ss-settings-side');
    this.side_fill(side);
    const seat: ScriptStep = { key: SETTINGS_VIEW, label: 'SETTINGS', kind: 'other', lines: [], state: null, running: null };
    return [form, side, this.face.log.stepLog_make(seat)];
  }

  /**
   * What is typed for a setting, without the spaces around it.
   *
   * @param param - The setting.
   * @returns Its value, `''` for none.
   */
  private value_get(param: ScriptParamAbout): string {
    return (this.values.get(param.name) ?? '').trim();
  }

  /**
   * What the seat's head says beside its title.
   *
   * @returns What is missing, or that nothing is.
   */
  private aside_derive(): string {
    const missing: string[] = this.missing_list();
    return missing.length === 0 ? 'ALL GIVEN' : `NEEDS ${missing.join(', ')}`;
  }

  /**
   * One setting: its field and what the script's author says of it.
   *
   * @param param - The setting.
   * @returns The field's block.
   */
  private field_make(param: ScriptParamAbout): HTMLElement {
    const block: HTMLElement = el('div', 'ss-setting');
    const row: HTMLElement = el('div', 'tdc-name-row');
    const input: HTMLInputElement = el('input', 'tdc-name-input');
    input.id = `ss-setting-${param.name}`;
    const label: HTMLElement = el('label', 'tdc-pair-label', param.name.replaceAll('_', ' '));
    label.setAttribute('for', input.id);
    input.value = this.values.get(param.name) ?? '';
    input.placeholder = param.fallback === undefined ? 'needed' : param.fallback === '' ? 'optional' : `empty: ${param.fallback}`;
    input.required = param.fallback === undefined;
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.disabled = this.face.busy !== null || this.face.reading !== null;
    input.addEventListener('input', (): void => { this.value_take(param.name, input.value); });
    row.append(label, input);
    block.append(row);
    if (param.about !== '') {
      const about: HTMLElement = el('p', 'tdc-prose tdc-quiet', param.about);
      about.id = `${input.id}-about`;
      input.setAttribute('aria-describedby', about.id);
      block.append(about);
    }
    return block;
  }

  /**
   * Takes what is typed into a field: kept, said at once in what is still
   * missing, and the lines read again once the hand rests.
   *
   * @param name - The setting.
   * @param value - What the field holds.
   */
  private value_take(name: string, value: string): void {
    this.values.set(name, value);
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ ...kept_read(), [this.path]: Object.fromEntries(this.values) }));
    } catch {
      // A browser that keeps nothing still has them for as long as the screen stands.
    }
    this.seat_redraw();
    this.face.timers.timeout_set('settings', SETTLE_MS, (): void => {
      if (this.face.left) return;
      void this.face.standings_refresh().then((): void => {
        if (!this.face.left) this.seat_redraw();
      });
    });
  }

  /** Draws again what the values change, and never the field under the hand. */
  private seat_redraw(): void {
    this.face.rail_draw();
    this.face.header_draw();
    const aside: Element | null = this.face.parts.body.querySelector('.ss-col-form .tdc-section-aside');
    const side: HTMLElement | null = this.face.parts.body.querySelector('.ss-settings-side');
    if (this.face.view !== SETTINGS_VIEW || side === null) return;
    if (aside !== null) aside.textContent = this.aside_derive();
    for (const old of [...side.children].slice(1)) old.remove();
    this.side_fill(side);
  }

  /**
   * The accounts the lines will make whose password no file gives, each once.
   *
   * @returns The accounts, in the script's order.
   */
  private passwords_list(): PasswordNeed[] {
    const needs: Map<string, PasswordNeed> = new Map();
    for (const line of this.face.lines) {
      if (line.password === undefined) continue;
      const { verb, subject } = line_parse(line.text);
      const admin: boolean = verb[1] === 'deploy';
      const need: PasswordNeed = { username: admin ? 'chris' : subject ?? '', on: admin ? subject ?? '' : lineOption_get(line.text, '--on') ?? '', saved: line.password === 'saved' };
      // An account CUBE holds already keeps its own.
      if (need.username !== '' && line.state !== 'done') needs.set(`${need.on}/${need.username}`, need);
    }
    return [...needs.values()];
  }

  /**
   * Fills the seat's side: PLAY and what it will do, then the passwords it needs.
   *
   * @param side - The column, its head in it.
   */
  private side_fill(side: HTMLElement): void {
    const missing: string[] = this.missing_list();
    if (missing.length > 0) {
      side.append(el('p', 'tdc-prose', `Fill in ${missing.join(' and ')} first. The lines are then shown as they will run, with where each one stands.`), this.playRow_make(missing));
      return;
    }
    const needs: PasswordNeed[] = this.passwords_list();
    side.append(this.playRow_make([]), ...this.playNotes_make(needs));
    if (needs.length > 0) side.append(this.passwords_make(needs));
  }

  /**
   * The passwords the script's accounts need: each saved, or a pill to save it.
   *
   * @param needs - The accounts.
   * @returns The block.
   */
  private passwords_make(needs: ReadonlyArray<PasswordNeed>): HTMLElement {
    const block: HTMLElement = el('div', 'ss-passwords');
    block.append(el('span', 'tdc-section-title', 'PASSWORDS'), el('p', 'tdc-prose tdc-quiet', 'Each new account needs one. It is typed hidden, kept on the stratus host, and removed once the account is made.'));
    for (const need of needs) block.append(this.passwordRow_make(need));
    return block;
  }

  /**
   * One account's password: whether it is saved, and the pills that change that.
   *
   * @param need - The account.
   * @returns The row.
   */
  private passwordRow_make(need: PasswordNeed): HTMLElement {
    const row: HTMLElement = el('div', 'ss-password');
    row.dataset['saved'] = need.saved ? 'yes' : 'no';
    const line: string = `chris user password ${word_write(need.username)} --on ${word_write(need.on)}`;
    const commands: HTMLElement = el('div', 'tdc-commands');
    if (need.on !== '') {
      // loop: ss-user-password
      commands.append(this.face.rows.linePill_make(need.saved ? 'CHANGE' : 'SET PASSWORD', line, SETTINGS_VIEW, need.saved ? 'quiet' : 'plain'));
      // loop: ss-user-password
      if (need.saved) commands.append(this.face.rows.linePill_make('REMOVE', `${line} --forget`, SETTINGS_VIEW, 'quiet'));
    }
    row.append(el('span', 'ss-password-name', need.username), el('span', 'ss-password-state', need.saved ? 'SAVED' : 'NOT SET'), commands);
    return row;
  }

  /**
   * Why the script cannot be run now.
   *
   * @param missing - The settings still missing.
   * @returns The reason, as its pill says it, or null.
   */
  private playWhyNot_derive(missing: ReadonlyArray<string>): string | null {
    if (missing.length > 0) return `NEEDS ${missing.join(', ')}`;
    if (this.face.edited) return 'SAVE FIRST';
    const goesOn: boolean = this.face.busy === null && this.face.lines.some((line: ScriptLine): boolean => line.running !== null);
    return goesOn ? 'A STEP IS RUNNING' : null;
  }

  /**
   * PLAY, or why it cannot be pressed yet.
   *
   * @param missing - The settings still missing.
   * @returns The row.
   */
  private playRow_make(missing: ReadonlyArray<string>): HTMLElement {
    const commands: HTMLElement = el('div', 'tdc-commands');
    const why: string | null = this.playWhyNot_derive(missing);
    // loop: ss-play
    const play: HTMLButtonElement = this.face.rows.linePill_make(why === null ? 'RUN THE SCRIPT' : `RUN THE SCRIPT · ${why}`, `play ${path_write(this.path)}${this.words_get()}`, SETTINGS_VIEW, 'bill');
    play.classList.add('ss-play');
    if (why !== null) play.disabled = true;
    commands.append(play);
    return commands;
  }

  /**
   * What a play will do: every line in order, which of them bill unasked, and where it will stop to ask.
   *
   * @param needs - The accounts that need a password.
   * @returns The notes.
   */
  private playNotes_make(needs: ReadonlyArray<PasswordNeed>): HTMLElement[] {
    const notes: HTMLElement[] = [el('p', 'tdc-prose', `Runs the ${String(this.face.lines.length)} lines in order and stops at the first that fails. Running it again does only what is missing.`)];
    const billing: string[] = this.face.lines.filter((line: ScriptLine): boolean => line.state !== 'done' && BILLING_LINE.test(line.text) && lineYes_drop(line.text) !== line.text).map((line: ScriptLine): string => lineYes_drop(line.text));
    if (billing.length > 0) {
      const note: HTMLElement = el('div', 'tdc-note tdc-note-bill ss-play-bills');
      note.append(el('span', 'tdc-note-title', 'STARTS BILLING WITHOUT ASKING'), el('span', 'tdc-prose', `${billing.join(' and ')} is marked --yes, so the script answers its question about cost for you. To see the plan and the price first, run that line from its own step: there it asks.`));
      notes.push(note);
    }
    const unset: string[] = needs.filter((need: PasswordNeed): boolean => !need.saved).map((need: PasswordNeed): string => need.username);
    if (unset.length > 0) notes.push(el('p', 'tdc-prose ss-play-waits', `It will stop and wait for the password of ${unset.join(' and ')}. Set ${unset.length === 1 ? 'it' : 'them'} below to leave it running alone.`));
    return notes;
  }
}
