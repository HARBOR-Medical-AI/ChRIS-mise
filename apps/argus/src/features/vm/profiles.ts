/**
 * @file PROFILE and the settings on the VM controller's CHRIS seat (docs/stratus.adoc, D17 revised): the profiles a deploy may name as a listing, the deploy line's settings as a listing (FIELD · SET TO · RUNS) with one row edited in place, and the berths the shape holds. Each listing's mount is kept across draws. Built and held by the controller; reached through its face.
 *
 * Key components:
 * `ChrisSettings`: PROFILE and the settings as listings.
 *
 * Typical usage:
 * ```ts
 * const listing: HTMLElement = this.settings.settingListing_make(line, runs);
 * ```
 *
 * Dependencies: the controller's face (`VmFace`).
 *
 * @module
 */
import { type ChrisStatusRow, CHRIS_PROFILE_OFFERS } from '@fnndsc/menu';

import type { VmFace } from './face.js';
import { profileRows_derive, berthsHold_words, settingRows_derive, type SettingRuns, settingValue_why, type SettingRow, type ProfileRow } from './model.js';
import { indexTrack_fold } from './parts.js';
import { Listing } from '../roster/listing.js';
import { lineOption_get, lineOption_set, type ScriptLine, type ScriptStep } from '../script/model.js';
import { el } from '../takeover/el.js';

/**
 * The CHRIS seat's PROFILE and settings: each a listing kept across draws, a value edited in place.
 *
 * @example
 * ```ts
 * private readonly settings: ChrisSettings = new ChrisSettings(this.vmFace);
 * ```
 */
export class ChrisSettings {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: VmFace) {}

  /** PROFILE's listing, kept across draws as MACHINES' is, and the line a press writes. */
  public profileListing: Listing<ProfileRow> | null = null;

  private profileListingMount: HTMLElement | null = null;

  private profileLine: ScriptLine | undefined = undefined;

  /** CHRIS's settings as a listing, kept across draws; the row being edited in place, and the line it writes. */
  public settingListing: Listing<SettingRow> | null = null;

  private settingListingMount: HTMLElement | null = null;

  private settingOpen: string | null = null;

  private settingLine: ScriptLine | undefined = undefined;

  /** What runs, for the settings' rows. */
  private settingRunsFor: SettingRuns | null = null;

  /**
   * PROFILE as an ARGUS listing (a-control-offers-only-what-can-be-done): every
   * profile stratus knows, a row each (what it puts up, what it needs, whether
   * it can be chosen), from the one list the engine deploys from. A press
   * chooses a row only when it is built and the machine is big enough for it;
   * any other row is shown with why, never offered.
   *
   * @param line - The `chris deploy` line.
   * @param chosen - The profile it declares.
   * @returns The listing's mount.
   *
   * @example
   * ```ts
   * profiles.append(profileHead, this.face.settings.profileListing_make(line, chosen));
   * ```
   */
  public profileListing_make(line: ScriptLine, chosen: string): HTMLElement {
    const rows: ProfileRow[] = profileRows_derive(CHRIS_PROFILE_OFFERS, this.face.vmRow_get()?.stands ?? null, chosen);
    if (this.profileListingMount === null) {
      this.profileListingMount = el('section', 'vm-listing vm-profile-listing');
      this.profileListingMount.setAttribute('aria-label', 'The ChRIS profiles stratus knows');
      this.profileListing = new Listing<ProfileRow>({
        mount: this.profileListingMount,
        traits: [
          { key: 'name', label: 'NAME', className: 'vm-cell-name', width: 'minmax(6em, 8em)', cell: (row: ProfileRow): string => row.name.toUpperCase() },
          { key: 'puts', label: 'WHAT IT PUTS UP', className: 'vm-cell-puts', width: 'minmax(12em, 1fr)', shed: 2, cell: (row: ProfileRow): string => row.puts },
          { key: 'needs', label: 'NEEDS', className: 'vm-cell-needs', width: 'minmax(10em, 15em)', shed: 1, cell: (row: ProfileRow): string => row.needs },
          { key: 'state', label: 'STATE', className: 'vm-cell-state', width: 'minmax(8em, 14em)', cell: (row: ProfileRow): string => row.state },
        ],
        key: (row: ProfileRow): string => row.name,
        caps: 'root',
        activate: (row: ProfileRow): void => {
          if (this.face.busy !== null || row.why !== null || row.chosen) return;
          this.face.hooks.voice.pill(row.name.toUpperCase());
          const target: ScriptLine | undefined = this.profileLine;
          if (target === undefined) return;
          target.text = lineOption_set(target.text, '--profile', row.name);
          this.face.edited = true;
          this.face.screen_draw();
        },
        row: {
          className: (row: ProfileRow): string => `vm-profile-row${row.chosen ? ' vm-profile-chosen' : ''}${row.why !== null ? ' vm-row-unoffered' : ''}`,
          decorate: (element: HTMLElement, row: ProfileRow): void => { element.title = row.why !== null ? `not offered: ${row.why}` : row.chosen ? 'the profile set on the deploy line' : `chooses ${row.name}`; },
        },
        empty: (): HTMLElement => el('p', 'tdc-prose tdc-quiet', 'stratus has no ChRIS profiles.'),
      });
    }
    this.profileLine = line;
    this.profileListing?.rows_set([{ key: 'profiles', rows }], { field: 'profiles' });
    indexTrack_fold(this.profileListingMount);
    return this.profileListingMount;
  }

  /**
   * The deploy's settings as an ARGUS listing (the operator, 2026-11-07):
   * FIELD · SET TO · RUNS, a row each; a press edits the value in place
   * (Enter or leaving the field keeps it), a value the
   * engine would refuse marked where it is typed and never kept; a row whose
   * line differs from what runs is marked, a replay changes it.
   *
   * @param line - The `chris deploy` line.
   * @param runs - What the deploy that runs was given, or null when none runs.
   * @returns The listing's mount.
   *
   * @example
   * ```ts
   * this.face.settings.settingListing_make(line, this.face.settings.settingRuns_get(chris)),
   * ```
   */
  public settingListing_make(line: ScriptLine, runs: SettingRuns | null): HTMLElement {
    this.settingLine = line;
    if (this.settingListingMount === null) {
      this.settingListingMount = el('section', 'vm-listing vm-setting-listing');
      this.settingListingMount.setAttribute('aria-label', 'Deploy line settings and what runs');
      this.settingListing = new Listing<SettingRow>({
        mount: this.settingListingMount,
        traits: [
          { key: 'field', label: 'FIELD', className: 'vm-cell-field', width: 'minmax(5em, 9em)', cell: (row: SettingRow): string => row.field },
          { key: 'set', label: 'SET TO', className: 'vm-cell-set', width: 'minmax(6em, 1fr)', cell: (row: SettingRow): string | HTMLElement => (row.word === this.settingOpen ? this.settingInput_make(row) : row.edited ? `${row.setTo} · changes` : row.setTo) },
          { key: 'runs', label: 'RUNS', className: 'vm-cell-runs', width: 'minmax(6em, 1fr)', cell: (row: SettingRow): string => row.runs },
        ],
        key: (row: SettingRow): string => row.word,
        caps: 'root',
        activate: (row: SettingRow): void => {
          if (this.face.busy !== null || this.settingOpen === row.word) return;
          this.face.hooks.voice.pill(row.field);
          this.settingOpen = row.word;
          this.settingRows_set();
          this.settingListingMount?.querySelector<HTMLInputElement>('.vm-setting-input')?.focus();
        },
        row: {
          className: (row: SettingRow): string => `vm-setting-row${row.edited ? ' vm-setting-edited' : ''}${row.word === this.settingOpen ? ' vm-setting-open' : ''}`,
          decorate: (element: HTMLElement, row: SettingRow): void => { element.title = row.word === this.settingOpen ? 'press Enter to keep it' : `edits ${row.field.toLowerCase()}`; },
        },
        empty: (): HTMLElement => el('p', 'tdc-prose tdc-quiet', 'The deploy line sets nothing.'),
      });
    }
    this.settingRunsFor = runs;
    this.settingRows_set();
    return this.settingListingMount;
  }

  /**
   * What the deploy that runs was given, for the settings' RUNS column and the berth count.
   *
   * @param chris - The ChRIS `chris status` read, or null when none is deployed.
   * @returns What runs, or null when none does.
   *
   * @example
   * ```ts
   * this.face.settings.settingListing_make(line, this.face.settings.settingRuns_get(chris)),
   * ```
   */
  public settingRuns_get(chris: ChrisStatusRow | null): SettingRuns | null {
    if (chris === null) return null;
    return { compute: chris.compute, host: chris.host ?? null, porter: chris.porter ?? null, berths: chris.berths ?? null, berthLimits: chris.berthLimits ?? null };
  }

  /**
   * The machine's shape: the one it stands in (CHRIS) or the one the SPEC line declares (SPEC) first, the other when that is not known.
   *
   * @param declaredFirst - Whether the `vm new` line's shape outranks what the tenancy runs, else the other way.
   * @param newText - The `vm new` line to read the declared shape from; the script's own when absent.
   * @returns Its vCPUs and GiB of memory, or null when neither is known.
   */
  private shape_get(declaredFirst: boolean, newText?: string): { vcpu: number | null; memory: number | null } | null {
    const stands: { vcpu: number | null; memory: number | null } | null = this.face.runs_get(this.face.vm);
    const sourceText: string | undefined = newText ?? this.face.steps.find((each: ScriptStep): boolean => each.kind === 'vm new')?.lines[0]?.text;
    const number_read = (word: string): number | null => { const value: number = Number(sourceText === undefined ? NaN : lineOption_get(sourceText, word) ?? NaN); return Number.isFinite(value) ? value : null; };
    const declared: { vcpu: number | null; memory: number | null } = { vcpu: number_read('--vcpu'), memory: number_read('--memory') };
    const known = (shape: { vcpu: number | null; memory: number | null } | null): boolean => shape !== null && shape.vcpu !== null && shape.memory !== null;
    const order = declaredFirst ? [declared, stands] : [stands, declared];
    return order.find(known) ?? null;
  }

  /**
   * How many berths the machine holds, as the bands say it: of its shape, the
   * profile's floor and the limits that run, else the line's; the CHRIS band
   * adds the count at the line's limits when they differ from what runs.
   *
   * @param deployText - The `chris deploy` line, or null when the script has none.
   * @param runs - What the deploy that runs was given.
   * @param profile - The profile.
   * @param declaredFirst - Whether the `vm new` line's shape outranks what the tenancy runs (SPEC), else the other way.
   * @param newText - The `vm new` line to read the declared shape from; the machine's own when absent.
   * @returns `holds N berths`, or null when berths are off or the shape is unknown.
   *
   * @example
   * ```ts
   * const holds: string | null = this.face.settings.berthsHold_get(line.text, runs, profile, false);
   * ```
   */
  public berthsHold_get(deployText: string | null, runs: SettingRuns | null, profile: string, declaredFirst: boolean, newText?: string): string | null {
    return berthsHold_words(this.shape_get(declaredFirst, newText), deployText, runs, profile, !declaredFirst);
  }

  /** The settings into their listing, the index track folded. */
  private settingRows_set(): void {
    const line: ScriptLine | undefined = this.settingLine;
    if (line === undefined || this.settingListing === null || this.settingListingMount === null) return;
    this.settingListing.rows_set([{ key: 'settings', rows: settingRows_derive(line.text, this.face.vm, this.settingRunsFor) }], { field: 'settings' });
    indexTrack_fold(this.settingListingMount);
  }

  /**
   * A setting's value as a field in its row: Enter or leaving it keeps a
   * value the engine takes; a value it would refuse
   * is marked, with why, and never kept.
   *
   * @param row - The setting.
   * @returns The field and its hint.
   */
  private settingInput_make(row: SettingRow): HTMLElement {
    const wrap: HTMLElement = el('span', 'vm-setting-edit');
    const input: HTMLInputElement = el('input', 'tdc-name-input vm-setting-input');
    input.id = `vm-setting-${row.word.slice(2)}`;
    input.value = row.value;
    input.placeholder = row.placeholder;
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.setAttribute('aria-label', row.field);
    const hint: HTMLElement = el('span', 'vm-lever-hint', '');
    const line = (): ScriptLine | undefined => this.settingLine;
    const why = (): string | null => settingValue_why(row.word, input.value.trim(), line()?.text ?? '', this.shape_get(false));
    const mark = (): void => { const wrong: string | null = why(); input.classList.toggle('vm-lever-wrong', wrong !== null); hint.textContent = wrong ?? ''; };
    let done: boolean = false;
    const close = (): void => {
      if (done) return;
      if (why() !== null) { mark(); return; }
      done = true;
      const target: ScriptLine | undefined = line();
      if (target !== undefined && input.value.trim() !== row.value) {
        target.text = lineOption_set(target.text, row.word, input.value.trim());
        this.face.edited = true;
      }
      this.settingOpen = null;
      this.face.screen_draw();
    };
    input.addEventListener('click', (event: Event): void => { event.stopPropagation(); });
    input.addEventListener('input', mark);
    input.addEventListener('keydown', (event: KeyboardEvent): void => {
      if (event.key === 'Enter') { event.preventDefault(); close(); }
    });
    input.addEventListener('blur', (): void => { if (why() === null) close(); });
    wrap.append(input, hint);
    return wrap;
  }
}
