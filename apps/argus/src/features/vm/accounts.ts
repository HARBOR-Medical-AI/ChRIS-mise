/**
 * @file ITS USERS on the VM controller's CHRIS seat (docs/stratus.adoc, D17 revised): the accounts CUBE holds and those the script declares as a listing, one row open in its editor (name, email, groups, password), what the operator changed of each and the new ones written (`accountEdits`, `accountDrafts`), collected into one change block, and APPLY running each change in turn as a line (`accountRun`). A machine's pending changes are that machine's. Built and held by the controller; reached through its face.
 *
 * Key components:
 * `VmAccounts`: ITS USERS' listing, editor, change block and APPLY.
 *
 * Typical usage:
 * ```ts
 * const nodes: HTMLElement[] = this.accounts.accounts_make(step, held, groups, users, berths, null);
 * ```
 *
 * Dependencies: the controller's face (`VmFace`).
 *
 * @module
 */
import type { ChrisBerthModel } from '@fnndsc/menu';

import type { VmFace } from './face.js';
import { accountChanges_derive, access_words, groupsMove_words, ALL_USERS_GROUP, CHRIS_ADMIN_NAME, type AccountChange, type AccountDraft, type AccountEdit, type AccountRow, type HeldAccount } from './model.js';
import { indexTrack_fold } from './parts.js';
import { Listing } from '../roster/listing.js';
import { line_parse, lineOption_get, lineOption_set, type ScriptLine, type ScriptStep } from '../script/model.js';
import { el } from '../takeover/el.js';
import { READ_HELD, type ReadHold } from '../takeover/tier.js';

/**
 * ITS USERS on the VM controller: CUBE's accounts as a listing, a row edited in place, the changes collected into one block and APPLY.
 *
 * @example
 * ```ts
 * private readonly accounts: VmAccounts = new VmAccounts(this.vmFace);
 * ```
 */
export class VmAccounts {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: VmFace) {}

  /**
   * A machine opened: an account's pending change is the machine's it was written on, and the editor shuts.
   *
   * @param name - The machine opened.
   *
   * @example
   * ```ts
   * this.accounts.machine_take(name);
   * ```
   */
  public machine_take(name: string): void {
    this.accountEdits = new Map();
    this.accountDrafts = [];
    this.accountOpen = null;
    if (this.accountRun !== null && this.accountRun.vm !== name) this.accountRun = null;
  }

  /**
   * Opens a row's editor.
   *
   * @param name - The account.
   *
   * @example
   * ```ts
   * this.face.accounts.open_set(name);
   * ```
   */
  public open_set(name: string): void {
    this.accountOpen = name;
  }

  /** ITS USERS: the listing (kept across draws), what the operator changed of each account and the new ones written, not yet applied; the row open in the editor; the change block's mount, redrawn as a field is typed. */
  public accountListing: Listing<AccountRow> | null = null;

  private accountListingMount: HTMLElement | null = null;

  public accountEdits: Map<string, AccountEdit> = new Map();

  public accountDrafts: AccountDraft[] = [];

  public accountOpen: string | null = null;

  private accountChangeMount: HTMLElement | null = null;

  /** What the listing's press and the editor read: the seat, the accounts and groups CUBE holds, the script's user lines. */
  public accountContext: { step: ScriptStep; held: ReadonlyArray<HeldAccount>; groups: ReadonlyArray<string> | null; users: ScriptStep | undefined; berths: ReadonlyArray<ChrisBerthModel> | null } | null = null;

  /** APPLY in flight, or the one that just ended: each change and where it stands. */
  public accountRun: { vm: string; changes: Array<{ words: string; state: 'waiting' | 'going' | 'done' | 'declined' | 'failed' | 'skipped' }>; outcome: { tone: 'done' | 'declined' | 'failed'; words: string } | null } | null = null;

  /**
   * ITS USERS (a-control-offers-only-what-can-be-done): CUBE's accounts as an
   * ARGUS listing (NAME · UID · GID · GROUPS · EMAIL · PASSWORD · HOST ACCESS, UID CUBE's
   * own id and GID the same, the user-private group chell's `id` projects),
   * the script's user lines CUBE does not hold yet and the new ones written
   * here as rows of their own; a press opens a row's editor; every edit is a
   * pending change, collected into one change block with one APPLY.
   *
   * @param step - The CHRIS seat.
   * @param held - The accounts CUBE holds.
   * @param groups - CUBE's groups, or null when they were not read.
   * @param users - The script's user lines' seat.
   * @param berths - Porter's berths as it answered, or null when they were not read.
   * @param berthsWhy - Why they were not read, or null when they were.
   * @param berthsOff - True when porter answered that it starts no berths: an answer, said as `berths are off`, not a failed read.
   * @returns The listing, the editor, + NEW USER, the change block and the user lines.
   *
   * @example
   * ```ts
   * accounts.append(...this.face.accounts.accounts_make(step, held, groups, users, berths, berthsWhy, berthsOff));
   * ```
   */
  public accounts_make(step: ScriptStep, held: ReadonlyArray<HeldAccount>, groups: ReadonlyArray<string> | null, users: ScriptStep | undefined, berths: ReadonlyArray<ChrisBerthModel> | null, berthsWhy: string | null, berthsOff: boolean = false): HTMLElement[] {
    this.accountContext = { step, held, groups, users, berths };
    this.spentEdits_prune(held);
    const mount: HTMLElement = this.accountListing_ensure();
    this.accountRows_set();
    const nodes: HTMLElement[] = [mount];
    this.openEditor_append(nodes);
    nodes.push(this.newUserCommands_make());
    this.accountChangeMount = el('div', 'vm-change vm-account-change');
    this.accountChange_fill();
    nodes.push(this.accountChangeMount);
    this.accessNotes_append(nodes, users, berthsWhy, berthsOff);
    return nodes;
  }

  /**
   * Prunes pending edits and drafts that CUBE now reflects in its held accounts.
   *
   * @param held - The accounts CUBE currently holds.
   */
  private spentEdits_prune(held: ReadonlyArray<HeldAccount>): void {
    // An edit CUBE now holds is spent: what it asked is what stands.
    for (const [name, edit] of [...this.accountEdits]) {
      const account: HeldAccount | undefined = held.find((one: HeldAccount): boolean => one.username === name);
      if (account === undefined) { this.accountEdits.delete(name); continue; }
      const kept: AccountEdit = this.unspentEdit_filter(account, edit);
      if (Object.keys(kept).length === 0) this.accountEdits.delete(name); else this.accountEdits.set(name, kept);
    }
    this.accountDrafts = this.accountDrafts.filter((draft: AccountDraft): boolean => !held.some((one: HeldAccount): boolean => one.username === draft.name));
  }

  /**
   * Retains only the email or group fields of an edit that still differ from the held account.
   *
   * @param account - The held account.
   * @param edit - The pending edit.
   * @returns The remaining unspent edit fields.
   */
  private unspentEdit_filter(account: HeldAccount, edit: AccountEdit): AccountEdit {
    const emailChanged: boolean = edit.email !== undefined && edit.email !== account.email;
    const groupsChanged: boolean = edit.groups !== undefined && groupsMove_words(account.groups, [...new Set([ALL_USERS_GROUP, ...edit.groups])]) !== '';
    return { ...(emailChanged ? { email: edit.email } : {}), ...(groupsChanged ? { groups: edit.groups } : {}) };
  }

  /**
   * Ensures the ITS USERS `Listing<AccountRow>` and its mount exist across redraws.
   *
   * @returns The listing mount element.
   */
  private accountListing_ensure(): HTMLElement {
    if (this.accountListingMount !== null) return this.accountListingMount;
    this.accountListingMount = el('section', 'vm-listing vm-account-listing');
    this.accountListingMount.setAttribute('aria-label', 'ChRIS users');
    this.accountListing = new Listing<AccountRow>({
      mount: this.accountListingMount,
      traits: [
        { key: 'name', label: 'NAME', className: 'vm-cell-name', width: 'minmax(7em, 11em)', cell: (row: AccountRow): string => row.name },
        { key: 'uid', label: 'UID', className: 'vm-cell-uid', width: 'minmax(3em, 4em)', shed: 3, cell: (row: AccountRow): string => row.uid },
        { key: 'gid', label: 'GID', className: 'vm-cell-gid', width: 'minmax(3em, 4em)', shed: 4, cell: (row: AccountRow): string => row.gid },
        { key: 'groups', label: 'GROUPS', className: 'vm-cell-groups', width: 'minmax(10em, 1fr)', cell: (row: AccountRow): string => row.groups },
        { key: 'email', label: 'EMAIL', className: 'vm-cell-email', width: 'minmax(10em, 16em)', shed: 1, cell: (row: AccountRow): string => row.email },
        { key: 'password', label: 'PASSWORD', className: 'vm-cell-password', width: 'minmax(7em, 10em)', shed: 2, cell: (row: AccountRow): string => row.password },
        { key: 'access', label: 'HOST ACCESS', className: 'vm-cell-access', width: 'minmax(9em, 16em)', shed: 5, cell: (row: AccountRow): string => row.access },
      ],
      key: (row: AccountRow): string => row.key,
      caps: 'root',
      activate: (row: AccountRow): void => {
        if (this.face.busy !== null || row.kind === 'lined') return;
        this.face.hooks.voice.pill(row.name.toUpperCase());
        this.accountOpen = this.accountOpen === row.key ? null : row.key;
        this.face.screen_draw();
      },
      row: {
        className: (row: AccountRow): string => `vm-account-row vm-account-${row.kind}${row.pending ? ' vm-account-pending' : ''}${row.key === this.accountOpen ? ' vm-account-open' : ''}`,
        decorate: (element: HTMLElement, row: AccountRow): void => { element.title = row.kind === 'lined' ? 'added when its script line runs' : row.key === this.accountOpen ? 'closes the editor' : `edits ${row.name}`; },
      },
      empty: (): HTMLElement => el('p', 'tdc-prose tdc-quiet', 'CUBE has no accounts.'),
    });
    return this.accountListingMount;
  }

  /**
   * Appends the open row's editor to `nodes` if a row is currently open and still exists.
   *
   * @param nodes - The section nodes array.
   */
  private openEditor_append(nodes: HTMLElement[]): void {
    const open: string | null = this.accountOpen;
    if (open === null) return;
    const editor: HTMLElement | null = this.accountEditor_make(open);
    if (editor === null) this.accountOpen = null; else nodes.push(editor);
  }

  /**
   * Builds the `+ NEW USER` command bar.
   *
   * @returns The commands element.
   */
  private newUserCommands_make(): HTMLElement {
    const commands: HTMLElement = el('div', 'tdc-commands');
    const add: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-plain vm-account-new', '+ NEW USER');
    add.type = 'button';
    add.disabled = this.face.busy !== null;
    add.addEventListener('click', (): void => {
      this.face.hooks.voice.pill('NEW USER');
      const key: string = `new-${Date.now()}`;
      this.accountDrafts.push({ key, name: '', email: '', groups: [ALL_USERS_GROUP] });
      this.accountOpen = key;
      this.accountRunEnded_clear();
      this.face.screen_draw();
    });
    commands.append(add);
    return commands;
  }

  /**
   * Appends the host access notes and script user lines to `nodes`.
   *
   * @param nodes - The section nodes array.
   * @param users - The script's `users` step, if any.
   * @param berthsWhy - Why berths were not read, or null.
   * @param berthsOff - Whether berths are configured off.
   */
  private accessNotes_append(nodes: HTMLElement[], users: ScriptStep | undefined, berthsWhy: string | null, berthsOff: boolean): void {
    if (berthsOff) nodes.push(el('p', 'tdc-prose tdc-quiet vm-access-why', 'berths are off'));
    else if (berthsWhy !== null) nodes.push(el('p', 'tdc-prose tdc-quiet vm-access-why', `Could not read HOST ACCESS: ${berthsWhy}.`));
    nodes.push(el('p', 'tdc-prose tdc-quiet vm-access-note', 'You cannot start or stop a berth, or remove a user\'s home, from here yet.'));
    // The script's user lines, the accounts it declares; THE SCRIPT shows them as written.
    if (users !== undefined && users.lines.length > 0) {
      const lines: HTMLElement = el('div', 'vm-size-lines');
      lines.append(el('span', 'tdc-section-title', 'THE SCRIPT · USER LINES'));
      for (const line of users.lines) lines.append(this.face.rows.lineBoxNumbered_make(line));
      nodes.push(lines);
    }
  }

  /**
   * The listing's rows: each account CUBE holds with its pending change shown
   * in place, each script user line CUBE does not hold yet, each new account
   * written here.
   */
  private accountRows_set(): void {
    const context = this.accountContext;
    if (context === null || this.accountListing === null) return;
    const rows: AccountRow[] = context.held.map((account: HeldAccount): AccountRow => this.heldRow_build(account, context.berths));
    const heldNames: Set<string> = new Set(context.held.map((one: HeldAccount): string => one.username));
    for (const line of context.users?.lines ?? []) {
      const name: string = line_parse(line.text).subject ?? '';
      if (name === '' || heldNames.has(name)) continue;
      rows.push(this.linedRow_build(line, name, context.berths));
    }
    for (const draft of this.accountDrafts) {
      rows.push(this.draftRow_build(draft, context.berths));
    }
    this.accountListing.rows_set([{ key: 'accounts', rows }], { field: 'accounts' });
    if (this.accountListingMount !== null) indexTrack_fold(this.accountListingMount);
  }

  /**
   * Builds one listing row for a held CUBE account, folding in any pending edit.
   *
   * @param account - The held account.
   * @param berths - The berths porter answered, or null.
   * @returns The account row.
   */
  private heldRow_build(account: HeldAccount, berths: ReadonlyArray<ChrisBerthModel> | null): AccountRow {
    const edit: AccountEdit | undefined = this.accountEdits.get(account.username);
    const wanted: ReadonlyArray<string> | null = edit?.groups === undefined ? null : [...new Set([ALL_USERS_GROUP, ...edit.groups])];
    const moved: string = wanted === null ? '' : groupsMove_words(account.groups, wanted);
    const email: string = edit?.email !== undefined && edit.email !== account.email ? `${edit.email} (was ${account.email || 'none'})` : account.email || '—';
    const id: string = account.id === null ? '—' : String(account.id);
    const groups: string = moved === ''
      ? account.groups.join(', ')
      : `${account.groups.filter((name: string): boolean => wanted?.includes(name) ?? true).join(', ')} · ${moved}`;
    return {
      key: account.username,
      kind: 'held',
      uid: id,
      gid: id,
      name: account.username === CHRIS_ADMIN_NAME ? `${account.username} · admin` : account.username,
      groups,
      email,
      password: this.face.passwords.passwordCell_words(account.username),
      access: access_words(berths, account.username),
      pending: moved !== '' || email.includes('(was '),
    };
  }

  /**
   * Builds one listing row for a `chris user add` script line not yet held by CUBE.
   *
   * @param line - The script line.
   * @param name - The subject username on the line.
   * @param berths - The berths porter answered, or null.
   * @returns The account row.
   */
  private linedRow_build(line: ScriptLine, name: string, berths: ReadonlyArray<ChrisBerthModel> | null): AccountRow {
    const extraGroups: string[] = (lineOption_get(line.text, '--groups') ?? '').split(',').filter((one: string): boolean => one !== '' && one !== ALL_USERS_GROUP);
    return {
      key: `line-${line.number}`,
      kind: 'lined',
      name: `${name} · added by its script line`,
      uid: '—',
      gid: '—',
      groups: [ALL_USERS_GROUP, ...extraGroups].join(', '),
      email: lineOption_get(line.text, '--email') ?? '—',
      password: 'asked when it runs',
      access: access_words(berths, name),
      pending: true,
    };
  }

  /**
   * Builds one listing row for a new account draft written in the UI.
   *
   * @param draft - The new account draft.
   * @param berths - The berths porter answered, or null.
   * @returns The account row.
   */
  private draftRow_build(draft: AccountDraft, berths: ReadonlyArray<ChrisBerthModel> | null): AccountRow {
    return {
      key: draft.key,
      kind: 'new',
      name: `${draft.name || '(no name yet)'} · new`,
      uid: '—',
      gid: '—',
      groups: [...new Set([ALL_USERS_GROUP, ...draft.groups])].join(', '),
      email: draft.email || '—',
      password: 'asked at APPLY',
      access: access_words(berths, draft.name),
      pending: true,
    };
  }

  /** Every pending change, the script's user lines CUBE does not hold yet first (each is an account its line adds). */
  private accountChanges_get(): AccountChange[] {
    const context = this.accountContext;
    if (context === null) return [];
    const heldNames: Set<string> = new Set(context.held.map((one: HeldAccount): string => one.username));
    const lined: AccountChange[] = (context.users?.lines ?? []).filter((line: ScriptLine): boolean => { const name: string = line_parse(line.text).subject ?? ''; return name !== '' && !heldNames.has(name); })
      .map((line: ScriptLine): AccountChange => ({ account: line_parse(line.text).subject ?? '', words: `add user ${line_parse(line.text).subject ?? ''} · from the script`, line: line.text, why: null, declares: false }));
    return [...lined, ...accountChanges_derive(context.held, this.accountEdits, this.accountDrafts, this.face.vm)];
  }

  /**
   * Writes a held account's change, or forgets it when nothing is left of it.
   *
   * @param key - The account.
   * @param next - What the operator changed of it.
   */
  private accountEdit_set(key: string, next: AccountEdit): void {
    if (Object.keys(next).length === 0) this.accountEdits.delete(key); else this.accountEdits.set(key, next);
  }

  /**
   * The editor's GROUPS: only the groups CUBE holds are offered; all_users is every account's and never a choice.
   *
   * @param held - The groups CUBE holds; null when they were not read.
   * @param account - The held account the row is, or undefined for a new one.
   * @param draftAt - The new one's place among the drafts.
   * @param key - The row.
   * @returns The block.
   */
  private accountGroups_make(held: ReadonlyArray<string> | null, account: HeldAccount | undefined, draftAt: number, key: string): HTMLElement {
    const draft_read = (): AccountDraft => this.accountDrafts[draftAt] as AccountDraft;
    const edit_read = (): AccountEdit => this.accountEdits.get(key) ?? {};
    const edit_set = (next: AccountEdit): void => { this.accountEdit_set(key, next); };
    const groups: HTMLElement = el('div', 'tdc-families vm-account-groups');
    groups.append(el('span', 'tdc-pair-label', 'GROUPS'));
    if (held === null) {
      groups.append(el('span', 'tdc-prose tdc-quiet', 'Could not read CUBE\'s groups, so none are offered'));
    } else {
      const chosen = (): ReadonlyArray<string> => (account === undefined ? draft_read().groups : edit_read().groups ?? account.groups);
      for (const name of held) {
        // all_users is every account's: a state shown, never a button.
        if (name === ALL_USERS_GROUP) {
          const chip: HTMLElement = el('span', 'tdc-family tdc-family-on vm-account-group-fixed', name);
          chip.title = 'every account is in all_users';
          groups.append(chip);
          continue;
        }
        const on: boolean = chosen().includes(name);
        const pill: HTMLButtonElement = el('button', `tdc-family${on ? ' tdc-family-on' : ''}`, name);
        pill.type = 'button';
        pill.disabled = this.face.busy !== null;
        pill.title = on ? `leaves ${name}` : `joins ${name}`;
        pill.addEventListener('click', (): void => {
          this.face.hooks.voice.pill(name);
          const next: string[] = on ? chosen().filter((one: string): boolean => one !== name) : [...chosen(), name];
          if (account === undefined) this.accountDrafts[draftAt] = { ...draft_read(), groups: next };
          else { const { groups: _was, ...rest } = edit_read(); edit_set(groupsMove_words(account.groups, [...new Set([ALL_USERS_GROUP, ...next])]) === '' ? rest : { ...rest, groups: next }); }
          this.accountRunEnded_clear();
          this.face.screen_draw();
        });
        groups.append(pill);
      }
    }
    return groups;
  }

  /**
   * The editor's CLOSE, and DROP or UNDO: UNDO stands only when the row has a change to undo.
   *
   * @param account - The held account the row is, or undefined for a new one.
   * @param key - The row.
   * @param draftAt - The new one's place among the drafts.
   * @returns The commands.
   */
  private accountCommands_make(account: HeldAccount | undefined, key: string, draftAt: number): HTMLElement {
    const commands: HTMLElement = el('div', 'tdc-commands');
    const done: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet vm-account-close', 'CLOSE');
    done.type = 'button';
    done.addEventListener('click', (): void => { this.face.hooks.voice.pill('CLOSE'); this.accountOpen = null; this.face.screen_draw(); });
    const drop: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet vm-account-drop', account === undefined ? 'DROP THIS USER' : 'UNDO ITS CHANGES');
    drop.type = 'button';
    drop.disabled = this.face.busy !== null;
    // UNDO stands only when the row has a change to undo.
    drop.hidden = account !== undefined && this.accountEdits.get(key) === undefined;
    drop.addEventListener('click', (): void => {
      this.face.hooks.voice.pill('UNDO');
      if (account === undefined) { this.accountDrafts.splice(draftAt, 1); this.accountOpen = null; } else this.accountEdits.delete(key);
      this.face.screen_draw();
    });
    commands.append(done, drop);
    return commands;
  }

  /**
   * The editor of the row open: a new account's NAME, then EMAIL, GROUPS (only
   * the groups CUBE holds; `all_users` always on) and, for a held account, a
   * new PASSWORD (asked hidden at APPLY, never shown here).
   *
   * @param key - The row: an account's name or a new one's key.
   * @returns The editor, or null when the row is gone.
   */
  private accountEditor_make(key: string): HTMLElement | null {
    const context = this.accountContext;
    if (context === null) return null;
    const account: HeldAccount | undefined = context.held.find((one: HeldAccount): boolean => one.username === key);
    const draftAt: number = this.accountDrafts.findIndex((one: AccountDraft): boolean => one.key === key);
    if (account === undefined && draftAt < 0) return null;
    const draft = (): AccountDraft => this.accountDrafts[draftAt] as AccountDraft;
    const edit = (): AccountEdit => this.accountEdits.get(key) ?? {};
    const edit_set = (next: AccountEdit): void => { this.accountEdit_set(key, next); };
    const box: HTMLElement = el('div', 'tdc-lever-group vm-account-edit');
    box.append(el('span', 'tdc-section-title', account === undefined ? 'A NEW USER' : `EDIT ${account.username}`));
    const field = (word: string, label: string, value: string, placeholder: string, set: (value: string) => void, why: () => string | null): void => {
      const row: HTMLElement = el('div', 'tdc-name-row');
      const tag: HTMLElement = el('label', 'tdc-pair-label', label);
      const input: HTMLInputElement = el('input', 'tdc-name-input');
      input.id = `vm-account-${word}`;
      tag.setAttribute('for', input.id);
      input.value = value;
      input.placeholder = placeholder;
      input.spellcheck = false;
      input.autocomplete = 'off';
      input.disabled = this.face.busy !== null;
      const hint: HTMLElement = el('span', 'tdc-quiet vm-lever-hint', '');
      const mark = (): void => { const wrong: string | null = why(); input.classList.toggle('vm-lever-wrong', wrong !== null && input.value !== ''); hint.textContent = wrong !== null && input.value !== '' ? wrong : ''; };
      input.addEventListener('input', (): void => { set(input.value.trim()); this.accountRunEnded_clear(); mark(); this.accountRows_set(); this.accountChange_fill(); });
      mark();
      row.append(tag, input, hint);
      box.append(row);
    };
    const whyOf = (name: string): (() => string | null) => (): string | null => this.accountChanges_get().find((one: AccountChange): boolean => one.account === name && one.why !== null)?.why ?? null;
    if (account === undefined) {
      field('name', 'NAME', draft().name, 'a login, e.g. ana.lima', (value: string): void => { this.accountDrafts[draftAt] = { ...draft(), name: value }; }, (): string | null => whyOf(draft().name)());
      field('email', 'EMAIL', draft().email, 'where CUBE sends mail', (value: string): void => { this.accountDrafts[draftAt] = { ...draft(), email: value }; }, (): string | null => whyOf(draft().name)());
    } else {
      field('email', 'EMAIL', edit().email ?? account.email, account.email, (value: string): void => { const { email: _was, ...rest } = edit(); edit_set(value === '' || value === account.email ? rest : { ...rest, email: value }); }, whyOf(account.username));
    }
    box.append(this.accountGroups_make(context.groups, account, draftAt, key));
    // PASSWORD: set in this row, never batched; never shown, except a generated one, once, until it is set.
    const password: HTMLElement = el('div', 'vm-account-password');
    if (account === undefined) {
      password.append(el('span', 'tdc-pair-label', 'PASSWORD'), el('span', 'tdc-prose tdc-quiet', 'asked at APPLY, hidden and typed twice; leave it empty to generate one, shown once'));
    } else {
      password.append(...this.face.passwords.passwordSet_make(account.username));
    }
    box.append(password);
    box.append(this.accountCommands_make(account, key, draftAt));
    return box;
  }

  /**
   * The change block of ITS USERS: one line a change, those CUBE would refuse
   * said with why and left out, then APPLY naming what it does; the note
   * under it only while it can be pressed. While APPLY runs, each change with
   * where it stands.
   */
  private accountChange_fill(): void {
    const box: HTMLElement | null = this.accountChangeMount;
    if (box === null) return;
    box.replaceChildren();
    const changes: AccountChange[] = this.accountChanges_get();
    const run = this.accountRun !== null && this.accountRun.vm === this.face.vm ? this.accountRun : null;
    if (run !== null && !this.accountRun_append(box, run)) return;
    const valid: AccountChange[] = changes.filter((one: AccountChange): boolean => one.why === null);
    const refused: AccountChange[] = changes.filter((one: AccountChange): boolean => one.why !== null);
    this.pendingLines_append(box, changes);
    // APPLY stands only when a change is pending that this session can apply; a button that cannot be pressed is not drawn.
    box.hidden = changes.length === 0 && run === null;
    if (valid.length === 0) return;
    const hold: ReadHold = this.face.hold_derive((valid[0] as AccountChange).line);
    if (hold === 'held') { box.append(el('p', 'tdc-prose tdc-quiet', `not applied: ${READ_HELD}`)); return; }
    const label: string = valid.length === 1 ? `APPLY · ${(valid[0] as AccountChange).words}` : `APPLY · ${valid.length} changes`;
    // loop: ss-user-add
    const apply: HTMLButtonElement = el('button', `tdc-pill tdc-pill-plain${hold === 'asks' ? ' tdc-pill-asks' : ''} vm-account-apply`, label);
    apply.type = 'button';
    apply.disabled = this.face.busy !== null;
    apply.addEventListener('click', (): void => { this.face.hooks.voice.pill('APPLY'); void this.accounts_apply(valid); });
    box.append(apply, el('span', 'tdc-prose tdc-quiet vm-commit-says', this.applyCommit_say(hold, valid, refused)));
  }

  /**
   * Appends the in-flight or ended APPLY run lines to the change box.
   *
   * @param box - The account change container.
   * @param run - The active or ended account run.
   * @returns True when the run has ended (so pending changes can also be shown), false while still running.
   */
  private accountRun_append(box: HTMLElement, run: NonNullable<VmAccounts['accountRun']>): boolean {
    const lines: HTMLElement = el('div', 'vm-change-lines vm-account-run');
    for (const change of run.changes) {
      const suffix: string = change.state === 'going' ? 'asking, then applying' : change.state === 'skipped' ? 'not done: stopped earlier' : change.state;
      lines.append(el('span', `vm-change-line vm-account-${change.state}`, `${change.words} · ${suffix}`));
    }
    box.append(lines);
    if (run.outcome === null) return false;
    box.append(el('p', `tdc-prose ${run.outcome.tone === 'done' ? 'tdc-quiet' : 'ss-would-refused'}`, run.outcome.words));
    return true;
  }

  /**
   * Appends the list of pending account changes (including refused ones with their reason) to the change box.
   *
   * @param box - The account change container.
   * @param changes - All pending account changes.
   */
  private pendingLines_append(box: HTMLElement, changes: ReadonlyArray<AccountChange>): void {
    if (changes.length === 0) return;
    const lines: HTMLElement = el('div', 'vm-change-lines');
    for (const change of changes) {
      const text: string = change.why !== null ? `${change.words} · not applied: ${change.why}` : change.words;
      lines.append(el('span', `vm-change-line${change.why !== null ? ' ss-would-refused' : ''}`, text));
    }
    box.append(lines);
  }

  /**
   * Composes the explanatory note beside the APPLY button.
   *
   * @param hold - Whether the first line asks for elevation or runs directly.
   * @param valid - The valid changes that APPLY will run.
   * @param refused - The refused changes left out of APPLY.
   * @returns The note text.
   */
  private applyCommit_say(hold: ReadHold, valid: ReadonlyArray<AccountChange>, refused: ReadonlyArray<AccountChange>): string {
    const declaresAny: boolean = valid.some((one: AccountChange): boolean => one.declares);
    const intro: string = hold === 'asks' ? 'asks your password first, then applies each change in turn' : 'applies each change in turn';
    const passwdNote: string = declaresAny ? '; a new user\'s password is asked there, hidden and typed twice, or left empty to generate one shown once' : '';
    const said: string[] = [`${intro}, asking on the strip before each one${passwdNote}`];
    if (declaresAny) said.push('a new user\'s line is saved to the script first');
    const lined: Set<string> = new Set((this.accountContext?.users?.lines ?? []).map((line: ScriptLine): string => line_parse(line.text).subject ?? ''));
    if (valid.some((one: AccountChange): boolean => one.line.startsWith('chris user mod ') && lined.has(one.account))) {
      said.push('if the script declares an account, its line is updated to match and saved first');
    }
    said.push('a NO stops there and leaves the rest unchanged');
    if (refused.length > 0) {
      said.push(`${refused.map((one: AccountChange): string => one.account || 'the new user').join(', ')} ${refused.length === 1 ? 'is' : 'are'} left out`);
    }
    return said.join('; ');
  }

  /** An ended APPLY is its receipt until the next edit, which replaces it with the change it writes. */
  private accountRunEnded_clear(): void {
    if (this.accountRun?.outcome != null) this.accountRun = null;
  }

  /**
   * APPLY: the password first when the session must be raised; a new user's
   * line written into the script and saved (a-change-is-a-loop, clause 3);
   * then each change sent in turn, the engine asking each (clause 4); a NO or
   * a refusal stops the rest. The accounts read again after each are the
   * receipt.
   *
   * @param changes - The changes APPLY carries.
   */
  private async accounts_apply(changes: ReadonlyArray<AccountChange>): Promise<void> {
    const context = this.accountContext;
    if (context === null || changes.length === 0) return;
    const first: string = (changes[0] as AccountChange).line;
    if (this.face.hold_derive(first) === 'asks' && this.face.hooks.elevate_ask !== null && !(await this.face.hooks.elevate_ask(first))) return;
    const declared: AccountChange[] = changes.filter((one: AccountChange): boolean => one.declares);
    const rewritten: boolean = this.scriptUserLines_rewrite(changes);
    if (declared.length > 0 || rewritten) {
      this.declaredLines_stage(declared);
      await this.face.save_send();
      if (this.face.edited) return;
    }
    const run: NonNullable<VmAccounts['accountRun']> = {
      vm: this.face.vm,
      changes: changes.map((one: AccountChange) => ({ words: one.words, state: 'waiting' as const })),
      outcome: null,
    };
    this.accountRun = run;
    this.accountOpen = null;
    for (const [at, change] of changes.entries()) {
      const shown = run.changes[at];
      if (shown === undefined) continue;
      shown.state = 'going';
      this.face.screen_draw();
      const ok: boolean = await this.face.line_send(change.line, context.step.key);
      if (!this.changeResult_record(run, at, change, ok)) break;
    }
    run.outcome = this.applyOutcome_derive(run);
    this.face.screen_draw();
  }

  /**
   * Rewrites any existing `chris user add` lines in the script to match `chris user mod` changes.
   *
   * @param changes - The changes being applied.
   * @returns True when at least one script line was rewritten.
   */
  private scriptUserLines_rewrite(changes: ReadonlyArray<AccountChange>): boolean {
    let rewritten: boolean = false;
    for (const change of changes) {
      if (!change.line.startsWith('chris user mod ')) continue;
      const own: ScriptLine | undefined = this.face.lines.find((line: ScriptLine): boolean => {
        const parts = line_parse(line.text);
        return parts.verb.join(' ') === 'chris user add' && parts.subject === change.account;
      });
      if (own !== undefined && this.userLine_update(own, change.line)) rewritten = true;
    }
    return rewritten;
  }

  /**
   * Updates one `chris user add` script line with `--email` and `--groups` from a `chris user mod` line.
   *
   * @param own - The `chris user add` line in the script.
   * @param modLine - The `chris user mod` command line.
   * @returns True when `own.text` changed.
   */
  private userLine_update(own: ScriptLine, modLine: string): boolean {
    const email: string | null = lineOption_get(modLine, '--email');
    const groups: string | null = lineOption_get(modLine, '--groups');
    let text: string = own.text;
    if (email !== null) text = lineOption_set(text, '--email', email);
    if (groups !== null) text = lineOption_set(text, '--groups', groups === ALL_USERS_GROUP ? '' : groups);
    if (text === own.text) return false;
    own.text = text;
    return true;
  }

  /**
   * Appends newly declared user lines to the script and removes their drafts before saving.
   *
   * @param declared - The new account changes that declare `chris user add` lines.
   */
  private declaredLines_stage(declared: ReadonlyArray<AccountChange>): void {
    for (const change of declared) {
      const number: number = (this.face.lines.at(-1)?.number ?? 0) + 1;
      this.face.lines.push({ number, text: change.line, state: 'ready', detail: '', running: null });
    }
    this.face.steps = this.face.steps_derive(this.face.lines);
    this.face.edited = true;
    this.accountDrafts = this.accountDrafts.filter((draft: AccountDraft): boolean => !declared.some((one: AccountChange): boolean => one.account === draft.name));
  }

  /**
   * Records the result of one applied account change and marks subsequent changes skipped if it did not complete.
   *
   * @param run - The active account run.
   * @param at - The index of the change in `run.changes`.
   * @param change - The account change that ran.
   * @param ok - Whether `line_send` succeeded.
   * @returns True when the change completed (`done`), false when it stopped the batch.
   */
  private changeResult_record(run: NonNullable<VmAccounts['accountRun']>, at: number, change: AccountChange, ok: boolean): boolean {
    const shown = run.changes[at];
    if (shown === undefined) return true;
    const declined: boolean = ok && this.face.refusal?.declined === true && this.face.refusal.line === change.line;
    shown.state = !ok ? 'failed' : declined ? 'declined' : 'done';
    if (shown.state === 'done') {
      if (!change.declares) this.accountEdits.delete(change.account);
      return true;
    }
    for (const rest of run.changes.slice(at + 1)) rest.state = 'skipped';
    return false;
  }

  /**
   * Derives the final outcome summary for an `accountRun` once the loop finishes.
   *
   * @param run - The account run.
   * @returns The outcome object.
   */
  private applyOutcome_derive(run: NonNullable<VmAccounts['accountRun']>): NonNullable<VmAccounts['accountRun']>['outcome'] {
    const last = run.changes.find((one): boolean => one.state !== 'done');
    if (last === undefined) {
      const countWords: string = run.changes.length === 1 ? 'done' : `all ${run.changes.length} done`;
      return { tone: 'done', words: `${countWords}; CUBE re-read at ${new Date().toISOString().slice(11, 16)} UTC` };
    }
    if (last.state === 'declined') {
      return { tone: 'declined', words: `${last.words}: answered NO, nothing changed; later changes were not made` };
    }
    const refusalWhy: string = this.face.refusal?.why ? ` (${this.face.refusal.why})` : '';
    return { tone: 'failed', words: `${last.words}: refused${refusalWhy}; later changes were not made` };
  }
}
