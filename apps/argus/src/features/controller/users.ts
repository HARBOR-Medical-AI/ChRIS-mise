/**
 * @file USERS on the TD controller's CHRIS: the accounts of the ChRIS on
 * a cluster, read from it by a quiet `chris status`, each with the lines that
 * change its password or delete it, and the form that adds one. Every change
 * is a line the engine asks about; a password is asked by the engine, hidden,
 * and never held here.
 *
 * Key components:
 * - `TdUsers`: the accounts as read, and the section.
 * - `userLine_build`, `userRefusal_derive`: the ADD line and why it is held, pure of DOM.
 *
 * Typical usage:
 * ```ts
 * body.append(this.face.users.users_make(cluster.name, chris));
 * ```
 *
 * Dependencies: `@fnndsc/menu` (the names' grammar), the controller's face.
 *
 * @module
 */

import { EMAIL, GROUP_NAME, USER_NAME, word_write, type ChrisStatusRow, type FoundationChris } from '@fnndsc/menu';

import type { TdFace } from './face.js';
import { pacsProfile_is } from './route.js';
import { el } from '../takeover/el.js';
import { readingNote_make, section_make } from '../takeover/sections.js';

/** The admin CUBE makes: its password is the deploy's, and it is never deleted. */
const ADMIN: string = 'chris';

/** The group every account is in, so not said of one. */
const EVERYONE: string = 'all_users';

/** What runs of a ChRIS, as `chris status` answered it. */
type LiveRead = NonNullable<ChrisStatusRow['live']>;

/** One account, as CUBE holds it. */
type Account = NonNullable<LiveRead['accounts']>[number];

/**
 * The account being written in the form.
 *
 * @example
 * const draft: UserDraft = { name: 'jorge', email: 'jorge@example.org', groups: '' };
 */
export interface UserDraft {
  /** Its user name. */
  name: string;
  /** Its email address. */
  email: string;
  /** Its groups beside `all_users`, comma-separated. */
  groups: string;
}

/** The group whose members may search the PACS. */
const PACS_GROUP: string = 'pacs_users';

/**
 * The groups named in the form.
 *
 * @param groups - The field, comma-separated.
 * @returns Each name, trimmed.
 */
function groups_split(groups: string): string[] {
  return groups.split(',').map((one: string): string => one.trim()).filter((one: string): boolean => one !== '');
}

/**
 * The line that adds an account.
 *
 * @param chris - The ChRIS.
 * @param draft - The account.
 * @returns The line.
 *
 * @example
 * userLine_build('blt', { name: 'jorge', email: 'jorge@example.org', groups: '' }); // 'chris user add jorge --email jorge@example.org --on blt'
 */
export function userLine_build(chris: string, draft: UserDraft): string {
  const groups: string[] = groups_split(draft.groups);
  return `chris user add ${word_write(draft.name)} --email ${word_write(draft.email)}${groups.length === 0 ? '' : ` --groups ${word_write(groups.join(','))}`} --on ${word_write(chris)}`;
}

/**
 * Why an account cannot be added as it is written, as an instruction, or null.
 *
 * @param draft - The account.
 * @param held - The accounts CUBE holds.
 * @returns What to correct.
 *
 * @example
 * userRefusal_derive({ name: 'jo', email: '', groups: '' }, []); // 'Change USER NAME to add: …'
 */
export function userRefusal_derive(draft: UserDraft, held: ReadonlyArray<Account>): string | null {
  if (!USER_NAME.test(draft.name)) return 'Change USER NAME to add: use 4 to 32 letters, digits or . @ + - _, not beginning with - or @.';
  if (held.some((one: Account): boolean => one.username === draft.name)) return `Change USER NAME to add: ${draft.name} already exists.`;
  if (!EMAIL.test(draft.email)) return 'Change EMAIL to add: every account needs an email address.';
  const owner: Account | undefined = held.find((one: Account): boolean => one.email === draft.email);
  if (owner !== undefined) return `Change EMAIL to add: ${draft.email} belongs to ${owner.username}.`;
  const wrong: string | undefined = groups_split(draft.groups).find((one: string): boolean => !GROUP_NAME.test(one));
  return wrong === undefined ? null : `Change GROUPS to add: ${wrong} is not a group name.`;
}

/**
 * The TD controller's USERS.
 *
 * @example
 * private readonly users: TdUsers = new TdUsers(this.face);
 */
export class TdUsers {
  /** What each ChRIS's status last answered, by its name; null when it answered nothing. */
  private readonly reads: Map<string, LiveRead | null> = new Map();
  /** The ChRIS being read now. */
  private readonly reading: Set<string> = new Set();
  /** The account being written, by ChRIS. */
  private readonly drafts: Map<string, UserDraft> = new Map();

  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: TdFace) {}

  /**
   * Forgets what was read once a line may have changed it, so the next draw reads again.
   *
   * @param line - The line that ended.
   *
   * @example
   * this.users.line_ended('chris user add jorge --email jorge@example.org --on blt');
   */
  public line_ended(line: string): void {
    if (!/^chris (user|passwd|deploy) /.test(line)) return;
    this.reads.clear();
    const added: string | undefined = /^chris user add (\S+)/.exec(line)?.[1];
    for (const [chris, draft] of this.drafts) if (draft.name === added) this.added_check(chris, draft);
  }

  /**
   * Reads again after an ADD, and empties the form once CUBE holds the account.
   *
   * @param chris - The ChRIS.
   * @param draft - The account written.
   */
  private added_check(chris: string, draft: UserDraft): void {
    void this.accounts_read(chris).then((): void => {
      if (this.reads.get(chris)?.accounts?.some((one: Account): boolean => one.username === draft.name) !== true) return;
      this.drafts.delete(chris);
      this.face.screen_draw();
    });
  }

  /**
   * Asks the ChRIS for its accounts, once at a time, and draws them.
   *
   * @param chris - The ChRIS.
   */
  private async accounts_read(chris: string): Promise<void> {
    if (this.reading.has(chris)) return;
    this.reading.add(chris);
    const row: ChrisStatusRow | null = await this.face.hooks.chris_read(chris);
    this.reading.delete(chris);
    this.reads.set(chris, row?.live ?? null);
    this.face.screen_draw();
  }

  /**
   * USERS: the accounts, and the form that adds one.
   *
   * @param cluster - The cluster the ChRIS stands on.
   * @param chris - The ChRIS.
   * @returns The section.
   *
   * @example
   * body.append(this.face.users.users_make(cluster.name, chris));
   */
  public users_make(cluster: string, chris: FoundationChris): HTMLElement {
    const section: HTMLElement = section_make('CHRIS · USERS', 'tdc-col-steps');
    const live: LiveRead | null | undefined = this.reads.get(chris.name);
    if (live === undefined) {
      section.append(readingNote_make('READING USERS', `chris status ${chris.name}: the accounts CUBE holds.`));
      if (!this.reading.has(chris.name)) void this.accounts_read(chris.name);
      return section;
    }
    const accounts: ReadonlyArray<Account> | null = live?.accounts ?? null;
    section.append(this.form_make(cluster, chris, accounts ?? [], live?.groups ?? null));
    if (accounts === null) section.append(el('p', 'tdc-prose', `Its users could not be read: ${live?.accountsWhy ?? 'the session did not answer'}. ADD USER still works.`), this.readAgain_make(chris.name));
    else section.append(...accounts.map((one: Account): HTMLElement => this.account_make(chris.name, one)));
    return section;
  }

  /**
   * READ AGAIN, after a read that failed.
   *
   * @param chris - The ChRIS.
   * @returns The pill.
   */
  private readAgain_make(chris: string): HTMLButtonElement {
    const pill: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet', 'READ AGAIN');
    pill.type = 'button';
    pill.addEventListener('click', (): void => { this.face.hooks.voice.pill('READ AGAIN'); this.reads.delete(chris); this.face.screen_draw(); });
    return pill;
  }

  /**
   * One account: who it is, its groups, and what can be done to it.
   *
   * @param chris - The ChRIS.
   * @param account - The account.
   * @returns The row.
   */
  private account_make(chris: string, account: Account): HTMLElement {
    const row: HTMLElement = el('div', 'tdc-user');
    const who: HTMLElement = el('div', 'tdc-user-who');
    const groups: string[] = (account.groups ?? []).filter((one: string): boolean => one !== EVERYONE);
    who.append(el('span', 'tdc-user-name', account.username), el('span', 'tdc-pair-value', [account.email, ...groups].filter((one: string): boolean => one !== '').join(' · ')));
    row.append(who);
    if (account.username === ADMIN) { row.append(el('span', 'tdc-prose tdc-quiet', 'THE ADMIN')); return row; }
    const on: string = `${word_write(account.username)} --on ${word_write(chris)}`;
    const acts: HTMLElement = el('div', 'tdc-user-acts');
    // loop: td-chris-users
    acts.append(this.face.linePill_make('NEW PASSWORD', `chris passwd ${on}`, 'quiet'), this.face.linePill_make('DELETE', `chris user rm ${on}`, 'destroy'));
    row.append(acts);
    return row;
  }

  /**
   * The form that adds an account: its fields, the line they make, and ADD USER, held until they can be sent.
   *
   * @param cluster - The cluster, which the session's lines are held by.
   * @param on - The ChRIS.
   * @param held - The accounts CUBE holds.
   * @param groups - The groups CUBE holds, or null when they were not read: then the field is typed.
   * @returns The form.
   */
  private form_make(cluster: string, on: FoundationChris, held: ReadonlyArray<Account>, groups: ReadonlyArray<string> | null): HTMLElement {
    const chris: string = on.name;
    const draft: UserDraft = this.drafts.get(chris) ?? { name: '', email: '', groups: '' };
    this.drafts.set(chris, draft);
    const form: HTMLElement = el('div', 'tdc-user-form');
    form.setAttribute('role', 'group');
    form.setAttribute('aria-label', `Add a user to ${chris} on ${cluster}`);
    const send: HTMLElement = el('div', 'tdc-user-send');
    const fields: HTMLElement = el('div', 'tdc-user-fields');
    fields.append(
      this.field_make('USER NAME', 'name', draft, 'username', (): void => { this.send_draw(send, chris, draft, held); }),
      this.field_make('EMAIL', 'email', draft, 'name@example.org', (): void => { this.send_draw(send, chris, draft, held); }),
    );
    const send_refresh = (): void => { this.send_draw(send, chris, draft, held); };
    if (groups === null) fields.append(this.field_make('GROUPS', 'groups', draft, 'optional', send_refresh));
    form.append(fields);
    if (groups !== null) form.append(this.groups_make(groups, draft, pacsProfile_is(on.profile), send_refresh));
    form.append(send);
    this.send_draw(send, chris, draft, held);
    return form;
  }

  /**
   * GROUPS: a button for each group CUBE holds. `all_users` is every account's, so it is shown and not offered.
   *
   * @param held - The groups CUBE holds.
   * @param draft - The account being written.
   * @param hasPacs - Whether this ChRIS has a PACS, which `pacs_users` opens.
   * @param changed - Called after each press.
   * @returns The row.
   */
  private groups_make(held: ReadonlyArray<string>, draft: UserDraft, hasPacs: boolean, changed: () => void): HTMLElement {
    const row: HTMLElement = el('div', 'tdc-families');
    row.append(el('span', 'tdc-pair-label', 'GROUPS'));
    if (held.includes(EVERYONE)) {
      const fixed: HTMLElement = el('span', 'tdc-family tdc-family-on', EVERYONE);
      fixed.title = 'Every account is in all_users';
      row.append(fixed);
    }
    for (const name of held.filter((one: string): boolean => one !== EVERYONE)) {
      const pill: HTMLButtonElement = el('button', 'tdc-family', name);
      pill.type = 'button';
      const state_draw = (): void => {
        const isOn: boolean = groups_split(draft.groups).includes(name);
        pill.classList.toggle('tdc-family-on', isOn);
        pill.setAttribute('aria-pressed', String(isOn));
      };
      pill.addEventListener('click', (): void => {
        this.face.hooks.voice.pill(name);
        const had: string[] = groups_split(draft.groups);
        draft.groups = (had.includes(name) ? had.filter((one: string): boolean => one !== name) : [...had, name]).join(',');
        state_draw();
        changed();
      });
      state_draw();
      row.append(pill);
    }
    if (hasPacs && held.includes(PACS_GROUP)) row.append(el('span', 'tdc-prose tdc-quiet', `Members of ${PACS_GROUP} can search the PACS.`));
    return row;
  }

  /**
   * ADD USER beside the line it sends, or beside what holds it back.
   *
   * @param send - Where they stand.
   * @param chris - The ChRIS.
   * @param draft - The account being written.
   * @param held - The accounts CUBE holds.
   */
  private send_draw(send: HTMLElement, chris: string, draft: UserDraft, held: ReadonlyArray<Account>): void {
    const refusal: string | null = userRefusal_derive(draft, held);
    const empty: boolean = draft.name === '' && draft.email === '';
    const said: string = empty ? 'You are asked for a password next. Leave it empty to generate one, which is shown once.' : refusal ?? userLine_build(chris, draft);
    // loop: td-chris-users
    const add: HTMLButtonElement = this.face.linePill_make('ADD USER', userLine_build(chris, draft));
    if (refusal !== null) add.disabled = true;
    const acts: HTMLElement = el('div', 'tdc-user-acts');
    acts.append(add);
    send.replaceChildren(acts, el('span', 'tdc-prose tdc-quiet', said));
  }

  /**
   * One field of the form.
   *
   * @param label - Its label.
   * @param key - What it writes.
   * @param draft - The account being written.
   * @param placeholder - What an empty field shows.
   * @param changed - Called after each key.
   * @returns The row.
   */
  private field_make(label: string, key: keyof UserDraft, draft: UserDraft, placeholder: string, changed: () => void): HTMLElement {
    const row: HTMLElement = el('div', 'tdc-user-field');
    const input: HTMLInputElement = el('input', 'tdc-name-input');
    input.id = `tdc-user-${key}`;
    input.value = draft[key];
    input.placeholder = placeholder;
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.addEventListener('input', (): void => { draft[key] = input.value.trim(); changed(); });
    const name: HTMLElement = el('label', 'tdc-pair-label', label);
    name.setAttribute('for', input.id);
    row.append(name, input);
    return row;
  }
}
