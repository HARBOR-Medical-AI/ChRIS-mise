/**
 * @file SIZE on the TD controller (docs/stratus.adoc, D13): a cluster's spec as levers (family, zone, the counts and sizes of its nodes), what fits in each zone as sized, and what it costs an hour from the price list, read once (`cluster size`) and again for another family; for a new cluster its name and zone, and the one commit that declares it. It owns the spec on the levers and what it is sized against. Built and held by the controller; reached through its face.
 *
 * Key components:
 * `TdSizing`: SIZE's levers, zones, fit and cost, BUILD for a new cluster.
 *
 * Typical usage:
 * ```ts
 * const nodes: HTMLElement[] = this.sizing.size_make(cluster);
 * ```
 *
 * Dependencies: the controller's face (`TdFace`).
 *
 * @module
 */
import { CLUSTER_NODE_MINIMUMS, wallClock_text, type ClusterSizeModel, type ClusterSpecModel, type ClusterSummary, type NodeMinimum } from '@fnndsc/menu';

import type { TdFace } from './face.js';
import { NEW_KEY } from './hooks.js';
import { CLUSTER_TIERS, cubeHostRefusal_derive, signInRefusal_derive, fipsPill_text, HOURS_PER_MONTH, LINES, money_text, nameRefusal_derive, newLine_build, sizeCost_compute, spec_copy, sizeFit_compute, tier_apply, TIER_CUSTOM, tierKey_derive, tierShape_render, TIER_START, zoneShort_format, type ClusterTier, type ZoneFitLook } from './model.js';
import { unbuilt_is } from './sections.js';
import { el } from '../takeover/el.js';
import { pairs_make, readingNote_make, section_make } from '../takeover/sections.js';
import { READ_ASKS, READ_HELD, type ReadHold } from '../takeover/tier.js';

/** One lever on SIZE: a slider over a number of the spec. */
interface Lever {
  /** The slider's id, under `tdc-`. */
  readonly id: string;
  /** Its label. */
  readonly name: string;
  /** Its least. */
  readonly min: number;
  /** Its most. */
  readonly max: number;
  /** Its step. */
  readonly step: number;
  /** Reads its value off the spec. */
  readonly value_read: () => number;
  /** Writes a value to the spec. */
  readonly value_write: (value: number) => void;
  /** What its ends say between them. */
  readonly note?: string;
  /** Red Hat's least for it, marked on the track; absent where Red Hat says none. */
  readonly least?: number;
  /** The value the tier a new cluster opens on gives it, marked on the track. */
  readonly suggested?: number;
}

/** What each block of levers sizes, one plain line under its title. */
interface LeverWhat {
  /** CONTROL PLANE's line. */
  readonly controlPlane: string;
  /** WORKERS' line. */
  readonly workers: string;
  /** CHRIS's line. */
  readonly chris: string;
}

/** Each block's line. */
const LEVER_WHAT: LeverWhat = {
  controlPlane: 'Runs OpenShift itself: the API, scheduling, etcd. OpenShift\'s control plane is 1 or 3 nodes, never 2; stratus builds 3, one per zone.',
  workers: 'Run CUBE, its services and the plugins. FreeSurfer-class plugins need 16 GiB each, so size memory first. With no workers, the control plane runs them too.',
  chris: 'The volumes ChRIS uses on the cluster: DATA holds its files and feeds, DATABASE holds CUBE\'s Postgres.',
};

/** How near an end of the track, in percent, a mark's word hangs inward rather than centred. */
const MARK_EDGE: number = 12;

/**
 * A lever's marks: Red Hat's least and the suggested value, each a tick and
 * a word at its place on the track.
 *
 * @param lever - The lever.
 * @returns The marks' row, or nothing when the lever has no mark.
 */
function leverMarks_make(lever: Lever): HTMLElement[] {
  const marks: LeverMark[] = [];
  // A least at the lever's own floor is said at its end (`4 · RED HAT MIN`); only one above it takes a tick of its own.
  if (lever.least !== undefined && lever.least !== lever.min) marks.push({ className: 'tdc-slider-mark-least', words: `RED HAT MIN ${String(lever.least)}`, value: lever.least });
  if (lever.suggested !== undefined) marks.push({ className: 'tdc-slider-mark-suggested', words: `SUGGESTED ${String(lever.suggested)}`, value: lever.suggested });
  if (marks.length === 0 || lever.max === lever.min) return [];
  const row: HTMLElement = el('div', 'tdc-slider-marks');
  for (const one of marks) {
    const mark: HTMLElement = el('span', `tdc-slider-mark ${one.className}`, one.words);
    mark_place(mark, Math.min(100, Math.max(0, ((one.value - lever.min) / (lever.max - lever.min)) * 100)));
    row.append(mark);
  }
  return [row];
}

/** One mark on a lever's track. */
interface LeverMark {
  /** Its class beside `tdc-slider-mark`. */
  readonly className: string;
  /** What it says. */
  readonly words: string;
  /** The value it stands at. */
  readonly value: number;
}

/** How a mark's word hangs from its tick. */
interface MarkHang {
  /** The word's shift from its place. */
  readonly translate: string;
  /** The tick's place along the word. */
  readonly tick: string;
}

/** Where a mark's word hangs from its tick, by where on the track it stands. */
const MARK_HANGS: Readonly<Record<'start' | 'centre' | 'end', MarkHang>> = {
  start: { translate: '0 0', tick: '0' },
  centre: { translate: '-50% 0', tick: '50%' },
  end: { translate: '-100% 0', tick: 'calc(100% - 2px)' },
};

/**
 * Places a mark at its value on the track: centred on its tick, or near an end hanging inward, never past the track.
 *
 * @param mark - The mark.
 * @param at - Its place along the track, in percent.
 */
function mark_place(mark: HTMLElement, at: number): void {
  const hang: MarkHang = MARK_HANGS[at < MARK_EDGE ? 'start' : at > 100 - MARK_EDGE ? 'end' : 'centre'];
  mark.style.left = `${String(at)}%`;
  mark.style.translate = hang.translate;
  mark.style.setProperty('--tick', hang.tick);
}

/**
 * The TD controller's SIZE: the family, zone and levers of a cluster's spec, sized against each zone's free room and the price list.
 *
 * @example
 * ```ts
 * private readonly sizing: TdSizing = new TdSizing(this.face);
 * ```
 */

/**
 * The FIPS pill's title: fixed at install, not offered, held while on, or what it does.
 *
 * @param existing - Whether the cluster stands.
 * @param unoffered - Whether FIPS on is not offered here.
 * @param onRefused - Whether FIPS is on (or may go back on) while stratus refuses it.
 * @param refused - Why FIPS on cannot be had, or undefined.
 * @returns The title.
 */
function fipsTitle_derive(existing: boolean, unoffered: boolean, onRefused: boolean, refused: string | undefined): string {
  if (existing) return 'set at install; changing it means a rebuild';
  if (unoffered) return `FIPS on is not offered: ${refused ?? ''}`;
  if (onRefused) return `FIPS on cannot be installed now: ${refused ?? ''}. BUILD is held while it is on.`;
  return 'OpenShift installs in FIPS mode. Set at install; cannot be changed later.';
}
/** What BUILD would send as the levers stand, and what holds it back. */
interface CommitLook {
  /** Why BUILD is held, or null. */
  readonly refusal: string | null;
  /** The spec's line (cluster new …). */
  readonly line: string;
  /** The tenant's play. */
  readonly tenant: string;
}

export class TdSizing {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: TdFace) {}

  /**
   * Another cluster chosen on SIZE: the levers are set again from its spec.
   *
   * @example
   * ```ts
   * if (this.view === 'size' && this.sizing.levers !== null) this.sizing.levers_forget();
   * ```
   */
  public levers_forget(): void {
    this.levers = null;
  }

  public size: ClusterSizeModel | null = null;

  private sizeAsked: boolean = false;

  public levers: ClusterSpecModel | null = null;

  public newName: string = '';

  /** CUBE's public host for a new Trusted Domain, as CUBE ADDRESS holds it; empty, the cluster's own `cube.apps.<name>.<zone>`. */
  public newCubeHost: string = '';
  /** What SIGN-IN ADDRESS holds: where people sign in; empty for the cluster's own. */
  public newSignIn: string = '';
  /** What CERTIFICATE EMAIL holds: the Let's Encrypt account. */
  public newEmail: string = '';

  /** The DNS zone a new cluster's names go under: the session's default until another is pressed. */
  public zone: string | null = null;

  /** When what SIZE is sized against (each zone's free room, the price) was read from the cloud. */
  public sizeReadAt: string | null = null;

  /** The `cluster size` line in flight, or null: SIZE says it reads, never draws the last family's fit as the new one's. */
  public reading: string | null = null;

  /** The `cluster size` line that last answered nothing, or null: said, and asked again when SIZE is pressed. */
  private unread: string | null = null;

  /** Whether the levers hold a standing cluster's spec, copied when it was shown. */
  private leversStanding: boolean = false;

  /** The torn-down cluster SIZE sizes again under its name, or null. */
  private rebuildOf: string | null = null;

  /** For a spec written and not built, the spec kept, which BUILD's line changes (cluster new replays over it); null for a torn-down one, which starts from the session's start spec. */
  private rebuildBase: ClusterSpecModel | null = null;

  /** Whether the torn-down cluster was FIPS on: its SIZE may return to that, refused or not, and BUILD says why it is held. */
  private rebuildFips: boolean = false;

  /** The tier the levers stand at on a new cluster, or `custom` once a lever has moved off it. */
  public tier: string = TIER_START;

  /**
   * The levers a new cluster opens on: the session's start spec (its family, boot and ChRIS volumes), at the tier it opens on.
   *
   * @param size - What `cluster size` read.
   * @returns The levers.
   */
  private leversStart_make(size: ClusterSizeModel): ClusterSpecModel {
    const levers: ClusterSpecModel = spec_copy(size.start);
    const start: ClusterTier | undefined = CLUSTER_TIERS.find((tier: ClusterTier): boolean => tier.key === TIER_START);
    if (start !== undefined) tier_apply(levers, start);
    this.tier = tierKey_derive(levers);
    return levers;
  }

  /**
   * The tier the levers stand at, its pill lit in place: a lever moved makes it CUSTOM without drawing SIZE again under the hand.
   *
   * @param key - The tier's key, or `custom`.
   */
  private tier_set(key: string): void {
    this.tier = key;
    this.face.parts.body.querySelectorAll<HTMLElement>('.tdc-tier').forEach((pill: HTMLElement): void => {
      pill.classList.toggle('tdc-family-on', pill.dataset['tier'] === key);
    });
  }

  /**
   * TIER: a pill per tier and CUSTOM, the tier the levers stand at lit; a tier pressed sets the levers to it. A tier
   * stratus cannot build is drawn greyed with why, pressing nothing; CUSTOM is where the levers stand once moved, never
   * pressed. FIPS stands at the row's end ({@link fipsPill_make}). Under the pills, each tier's shape, its rate from
   * the price list and what it holds.
   *
   * @param spec - The spec on the levers.
   * @param size - What it is sized against.
   * @param existing - Whether the cluster stands (its spec is written; the pills only say which tier it is).
   * @returns The row and the tiers' lines.
   */
  private tiers_make(spec: ClusterSpecModel, size: ClusterSizeModel, existing: boolean): HTMLElement[] {
    const shown: string = existing ? tierKey_derive(spec) : this.tier;
    const row: HTMLElement = el('div', 'tdc-families tdc-tiers');
    row.append(el('span', 'tdc-pair-label', 'TIER'));
    for (const tier of CLUSTER_TIERS) {
      const pill: HTMLButtonElement = el('button', `tdc-family tdc-tier${tier.key === shown ? ' tdc-family-on' : ''}${tier.unbuilt !== null ? ' vm-row-unoffered' : ''}`, tier.label);
      pill.type = 'button';
      pill.dataset['tier'] = tier.key;
      pill.disabled = existing;
      pill.title = tier.unbuilt !== null ? `not offered: ${tier.unbuilt}` : `sets the sliders to ${tierShape_render(tier)}`;
      pill.addEventListener('click', (): void => {
        if (tier.unbuilt !== null || this.levers === null) return;
        this.face.hooks.voice.pill(tier.label);
        tier_apply(this.levers, tier);
        this.tier = tier.key;
        this.face.screen_draw();
      });
      row.append(pill);
    }
    const custom: HTMLElement = el('span', `tdc-family tdc-tier${shown === TIER_CUSTOM ? ' tdc-family-on' : ''}`, 'CUSTOM');
    custom.dataset['tier'] = TIER_CUSTOM;
    custom.title = 'any slider moved away from a tier';
    row.append(custom, el('span', 'tdc-flex'), this.fipsPill_make(spec, existing, size.fipsRefused));
    const lines: Array<[string, string]> = CLUSTER_TIERS.map((tier: ClusterTier): [string, string] => [tier.label, this.tierLine_text(tier, spec, size)]);
    return [row, pairs_make(lines, 'tdc-tier-lines')];
  }

  /**
   * FIPS: whether OpenShift installs in FIPS mode, a pill in the tier pills' markup. On a new cluster it reads
   * `FIPS: OFF` (orange) or `FIPS: ON` (green), and pressing it turns it over; BUILD's line carries `--fips on` or off.
   * When stratus says FIPS cannot be had (`fipsRefused`), an OFF pill is greyed with the reason as its title and
   * presses nothing: a control that cannot act is not offered. An ON pill there (a torn-down cluster built again as
   * it was) still reads ON and presses one way, to OFF, while BUILD says it is held. FIPS is set at install, so on a
   * cluster that stands the pill only says which it is, pressing nothing.
   *
   * @param spec - The spec on the levers.
   * @param existing - Whether the cluster stands.
   * @param refused - Why FIPS on cannot be had, from `cluster size`, or undefined when it can.
   * @returns The pill.
   */
  private fipsPill_make(spec: ClusterSpecModel, existing: boolean, refused: string | undefined): HTMLButtonElement {
    const fips: boolean = spec.fips;
    // A torn-down cluster that was FIPS on may go back to it: its own state, held at BUILD while refused.
    const back: boolean = this.rebuildOf !== null && this.rebuildFips;
    const unoffered: boolean = !existing && refused !== undefined && !fips && !back;
    const onRefused: boolean = !existing && refused !== undefined && (fips || back);
    const pill: HTMLButtonElement = el('button', `tdc-family tdc-fips${fips ? '' : ' tdc-fips-off'}${unoffered ? ' vm-row-unoffered' : ''}`, fipsPill_text(fips));
    pill.type = 'button';
    pill.disabled = existing || unoffered;
    pill.title = fipsTitle_derive(existing, unoffered, onRefused, refused);
    pill.addEventListener('click', (): void => {
      if (existing || unoffered || this.levers === null) return;
      // Where FIPS on is refused, the pill turns it off, and back on only to the torn-down cluster's own state.
      if (refused !== undefined && !this.levers.fips && !back) return;
      this.levers.fips = !this.levers.fips;
      this.face.hooks.voice.pill(fipsPill_text(this.levers.fips));
      this.face.screen_draw();
    });
    return pill;
  }

  /**
   * One tier's line under the pills: its shape, its rate from the price list as the spec would stand at it, what it holds, and why not when it is not offered.
   *
   * @param tier - The tier.
   * @param spec - The spec on the levers (its family and volumes price the tier).
   * @param size - What it is sized against.
   * @returns The line.
   */
  private tierLine_text(tier: ClusterTier, spec: ClusterSpecModel, size: ClusterSizeModel): string {
    const at: ClusterSpecModel = spec_copy(spec);
    tier_apply(at, tier);
    const cost = sizeCost_compute(size, at);
    const rate: string = cost.hourly === null ? 'NOT PRICED' : `${money_text(cost.hourly, cost.currency)} AN HOUR`;
    return `${tierShape_render(tier)} · ${rate} · ${tier.holds}${tier.unbuilt !== null ? ` · ${tier.unbuilt.toUpperCase()}` : ''}`;
  }

  public async size_need(family?: string): Promise<void> {
    if (this.sizeAsked && family === undefined) return;
    this.sizeAsked = true;
    this.reading = LINES.size(family);
    this.unread = null;
    this.face.screen_draw();
    let read: ClusterSizeModel | null = null;
    try {
      read = await this.face.hooks.size_read(family);
    } finally {
      this.reading = null;
    }
    if (read === null) {
      this.unread = LINES.size(family);
      this.sizeAsked = false;
      this.face.screen_draw();
      return;
    }
    this.size = read;
    this.sizeReadAt = new Date().toISOString();
    if (this.zone === null || !(read.dnsZones ?? [this.zone]).includes(this.zone)) this.zone = read.baseDomain;
    const keep: ClusterSpecModel | null = this.levers;
    this.levers = keep === null ? this.leversStart_make(read) : { ...keep, family: read.family };
    this.face.screen_draw();
  }

  /** The DNS zones a new cluster's names may go under: a pill each, the chosen one lit. */
  private zones_make(size: ClusterSizeModel): HTMLElement {
    const row: HTMLElement = el('div', 'tdc-families tdc-zones');
    row.append(el('span', 'tdc-pair-label', 'ZONE'));
    const zones: string[] = size.dnsZones ?? (size.baseDomain === null ? [] : [size.baseDomain]);
    if (zones.length === 0) row.append(el('span', 'tdc-quiet', 'NO DNS ZONE IN THE TENANCY'));
    for (const zone of zones) {
      const pill: HTMLButtonElement = el('button', `tdc-family${zone === this.zone ? ' tdc-family-on' : ''}`, zone);
      pill.type = 'button';
      pill.addEventListener('click', (): void => { this.face.hooks.voice.pill('ZONE'); this.zone = zone; this.face.screen_draw(); });
      row.append(pill);
    }
    return row;
  }

  /**
   * A lever: its label, the slider over its range with the range's ends and a note, Red Hat's least and the suggested value marked on its track, and its value; moving it redraws the fit and cost, and the tier becomes CUSTOM.
   *
   * @param existing - Whether the cluster stands (its spec is then shown, not moved).
   * @param lever - The lever.
   * @returns The lever's row.
   */
  private slider_make(existing: boolean, lever: Lever): HTMLElement {
    const row: HTMLElement = el('div', 'tdc-slider');
    const label: HTMLElement = el('label', 'tdc-slider-label', lever.name);
    const input: HTMLInputElement = el('input', 'tdc-slider-input');
    input.type = 'range';
    input.id = `tdc-${lever.id}`;
    label.setAttribute('for', input.id);
    input.min = String(lever.min);
    input.max = String(lever.max);
    input.step = String(lever.step);
    input.value = String(lever.value_read());
    input.disabled = existing || lever.min === lever.max;
    const shown: HTMLElement = el('span', 'tdc-slider-value', String(lever.value_read()));
    input.addEventListener('input', (): void => {
      lever.value_write(Number(input.value));
      shown.textContent = input.value;
      this.tier_set(TIER_CUSTOM);
      this.sized_redraw();
    });
    const track: HTMLElement = el('div', 'tdc-slider-track');
    const ends: HTMLElement = el('div', 'tdc-slider-ends');
    // The ends have always worn an empty class attribute: kept, so the markup is unchanged.
    const floor: string = lever.least === lever.min ? `${String(lever.min)} · RED HAT MIN` : String(lever.min);
    ends.append(Object.assign(el('span', '', floor), { className: '' }), el('span', 'tdc-slider-note', lever.note ?? ''), Object.assign(el('span', '', String(lever.max)), { className: '' }));
    track.append(input, ...leverMarks_make(lever), ends);
    row.append(label, track, shown);
    return row;
  }

  /**
   * FAMILY: the shape families the region offers, the spec's lit; a family pressed asks what it is sized against.
   *
   * @param spec - The spec on the levers.
   * @param size - What it is sized against.
   * @param existing - Whether the cluster stands (its family is then shown, not changed).
   * @returns The pills.
   */
  private families_make(spec: ClusterSpecModel, size: ClusterSizeModel, existing: boolean): HTMLElement {
    const families: HTMLElement = el('div', 'tdc-families');
    families.append(el('span', 'tdc-pair-label', 'FAMILY'));
    const offered: string[] = [...new Set([spec.family, 'E5', 'E4', 'E6', 'A1'].filter((family: string): boolean => size.families.includes(family)))];
    for (const family of offered) {
      const pill: HTMLButtonElement = el('button', `tdc-family${family === spec.family ? ' tdc-family-on' : ''}`, family);
      pill.type = 'button';
      pill.disabled = existing;
      pill.addEventListener('click', (): void => { this.face.hooks.voice.pill(family); if (this.levers !== null) this.levers.family = family; void this.size_need(family); });
      families.append(pill);
    }
    return families;
  }

  /**
   * SIZE: the levers, FIT per zone and COST, for a new cluster, a torn-down one sized again, or a standing one's spec.
   *
   * @param cluster - The cluster, or null on + NEW.
   * @returns The three columns, or the levers' note while what they are sized against is read.
   *
   * @example
   * body.append(...this.sizing.size_make(cluster));
   */
  public size_make(cluster: ClusterSummary | null): HTMLElement[] {
    // A cluster torn down is sized as a new one under its name: BUILD starts it over.
    // A cluster torn down, or a spec written and nothing built, is sized as a new one under its name: its levers move and BUILD builds it.
    const rebuild: string | null = cluster !== null && (cluster.condition === 'GONE' || unbuilt_is(cluster)) ? cluster.name : null;
    const existing: boolean = cluster !== null && rebuild === null;
    this.levers_sync(cluster, rebuild);
    const levers: HTMLElement = section_make(this.leversTitle_derive(cluster, rebuild), 'tdc-col-levers');
    if (this.size === null || this.levers === null) {
      levers.append(this.unreadNote_make() ?? this.sizeReading_make());
      return [levers];
    }
    const spec: ClusterSpecModel = this.levers;
    const size: ClusterSizeModel = this.size;
    levers.append(...this.leversHead_make(existing, rebuild), this.families_make(spec, size, existing));
    if (!existing) levers.append(this.zones_make(size));
    levers.append(...this.tiers_make(spec, size, existing), ...this.leverGroups_make(spec, size, existing));
    const fit: HTMLElement = section_make(`FIT · ${spec.family} PER ZONE`, 'tdc-col-fit', `FROM ${size.region} · ${this.reading !== null ? 'READING' : `READ ${this.sizeReadAt?.slice(11, 16) ?? '…'} UTC`}`);
    const cost: HTMLElement = section_make('COST · PER HOUR, FROM THE PRICE LIST', 'tdc-col-cost');
    this.fit_fill(fit);
    this.cost_fill(cost, !existing);
    return [levers, fit, cost];
  }

  /**
   * SIZE's title over the levers: a torn-down cluster sized again, a standing cluster's spec, or a new one.
   *
   * @param cluster - The cluster, or null on + NEW.
   * @param rebuild - The torn-down cluster's name when SIZE sizes it again, else null.
   * @returns The title.
   */
  private leversTitle_derive(cluster: ClusterSummary | null, rebuild: string | null): string {
    if (rebuild !== null) return cluster?.condition === 'GONE' ? `${rebuild.toUpperCase()} AGAIN` : `${rebuild.toUpperCase()} · NOT BUILT YET`;
    return cluster !== null ? `THE SPEC OF ${cluster.name.toUpperCase()}` : 'A NEW TRUSTED DOMAIN';
  }

  /**
   * What stands over the levers: a standing cluster's note, a torn-down one's with its addresses, or a new one's NAME and addresses.
   *
   * @param existing - Whether the cluster stands.
   * @param rebuild - The torn-down cluster's name when SIZE sizes it again, else null.
   * @returns The elements.
   */
  private leversHead_make(existing: boolean, rebuild: string | null): HTMLElement[] {
    if (existing) return [el('p', 'tdc-prose tdc-quiet', 'A cluster\'s spec is written once, by cluster new. These are its sizes, against the region now; + NEW sizes another.')];
    if (rebuild !== null && this.rebuildBase !== null) return [el('p', 'tdc-prose tdc-quiet', `${rebuild}'s spec is written and nothing is built. Change anything here; BUILD saves the change and builds it.`), ...this.addressRows_make()];
    if (rebuild !== null) return [el('p', 'tdc-prose tdc-quiet', `${rebuild} was torn down. Everything is as it was: its sizes, FIPS and addresses. Change anything here. BUILD makes it again under the same name and mounts the file system its teardown kept.`), ...this.addressRows_make()];
    return [this.nameRow_make(), ...this.addressRows_make()];
  }

  /**
   * Copies an existing cluster's spec onto the levers when showing a standing cluster.
   *
   * @param cluster - The cluster, or null on + NEW.
   * @param rebuild - The torn-down cluster's name when SIZE sizes it again, else null.
   */
  private levers_sync(cluster: ClusterSummary | null, rebuild: string | null): void {
    if (rebuild === null) this.rebuild_leave();
    if (cluster === null) {
      // + NEW keeps a standing cluster's sizes on the levers, never its FIPS: a new cluster opens as stratus starts one.
      if (this.leversStanding && this.levers !== null && this.size !== null) this.levers.fips = this.size.start.fips;
      this.leversStanding = false;
      return;
    }
    if (rebuild !== null) { this.leversRebuild_sync(cluster); return; }
    if (cluster.spec == null) return;
    if (this.levers === null || this.face.current !== NEW_KEY) {
      this.levers = spec_copy(cluster.spec);
      this.leversStanding = true;
    }
  }

  /**
   * Off a torn-down cluster's SIZE: its name and CUBE address are not left as the next new cluster's.
   */
  private rebuild_leave(): void {
    if (this.rebuildOf === null) return;
    if (this.newName === this.rebuildOf) this.newName = '';
    this.newCubeHost = '';
    this.newSignIn = '';
    this.newEmail = '';
    this.rebuildOf = null;
  }

  /**
   * A torn-down cluster's SIZE: everything as it was (its sizes, FIPS, CUBE's host), once; then the levers move as a new cluster's.
   *
   * @param cluster - The torn-down cluster.
   */
  private leversRebuild_sync(cluster: ClusterSummary): void {
    if (this.rebuildOf === cluster.name && this.levers !== null) return;
    this.newName = cluster.name;
    this.leversStanding = false;
    // Its own spec goes on the levers at once, before what the region holds is read: that read keeps the levers it finds.
    if (cluster.spec != null) this.levers = spec_copy(cluster.spec);
    else if (this.size !== null) this.levers = this.leversStart_make(this.size);
    else { this.levers = null; return; }
    this.rebuildOf = cluster.name;
    this.rebuildBase = cluster.condition !== 'GONE' && cluster.spec != null ? spec_copy(cluster.spec) : null;
    this.rebuildFips = cluster.spec?.fips === true;
    this.newCubeHost = cluster.cubeHost ?? '';
    this.newSignIn = cluster.porterHost ?? '';
    this.newEmail = '';
    this.tier = tierKey_derive(this.levers);
  }

  /**
   * Builds the NAME input row for a new cluster on SIZE.
   *
   * @returns The row element.
   */
  private nameRow_make(): HTMLElement {
    const nameRow: HTMLElement = el('div', 'tdc-name-row');
    const label: HTMLElement = el('label', 'tdc-pair-label', 'NAME');
    const input: HTMLInputElement = el('input', 'tdc-name-input');
    input.id = 'tdc-new-name';
    label.setAttribute('for', input.id);
    input.value = this.newName;
    input.placeholder = 'a DNS label, such as quay';
    input.spellcheck = false;
    input.addEventListener('input', (): void => {
      this.newName = input.value.trim();
      for (const [id, part] of [['#tdc-new-sign-in', 'porter'], ['#tdc-new-cube-host', 'cube']] as Array<[string, string]>) {
        const field: HTMLInputElement | null = this.face.parts.body.querySelector(id);
        if (field !== null) field.placeholder = this.hostDefault_derive(part);
      }
      this.sized_redraw();
    });
    nameRow.append(label, input);
    return nameRow;
  }

  /**
   * A part's host when its address is left empty: the cluster's own, under its apps domain.
   *
   * @param part - `porter` or `cube`.
   * @returns `<part>.apps.<name>.<zone>`, with what is not chosen yet in brackets.
   */
  private hostDefault_derive(part: string): string {
    return `${part}.apps.${this.newName || '<name>'}.${this.zone ?? '<zone>'}`;
  }

  /**
   * The addresses beside NAME: where people sign in and the email its certificate needs; CUBE's only for a cluster
   * sized again that had one.
   *
   * @returns The rows.
   */
  private addressRows_make(): HTMLElement[] {
    return [
      this.addressRow_make('SIGN-IN ADDRESS', 'tdc-new-sign-in', this.newSignIn, this.hostDefault_derive('porter'), (value: string): void => { this.newSignIn = value; }),
      this.addressRow_make('CERTIFICATE EMAIL', 'tdc-new-email', this.newEmail, 'you@example.org', (value: string): void => { this.newEmail = value; }),
      ...(this.newCubeHost === '' ? [] : [this.addressRow_make('CUBE ADDRESS', 'tdc-new-cube-host', this.newCubeHost, this.hostDefault_derive('cube'), (value: string): void => { this.newCubeHost = value; })]),
    ];
  }

  /**
   * One address's row, in NAME's markup.
   *
   * @param name - Its label.
   * @param id - Its field's id.
   * @param value - What it holds.
   * @param placeholder - What empty stands for.
   * @param take - Takes what is typed.
   * @returns The row element.
   */
  private addressRow_make(name: string, id: string, value: string, placeholder: string, take: (value: string) => void): HTMLElement {
    const row: HTMLElement = el('div', 'tdc-name-row');
    const label: HTMLElement = el('label', 'tdc-pair-label', name);
    const input: HTMLInputElement = el('input', 'tdc-name-input');
    input.id = id;
    label.setAttribute('for', input.id);
    input.value = value;
    input.placeholder = placeholder;
    input.spellcheck = false;
    input.addEventListener('input', (): void => { take(input.value.trim()); this.sized_redraw(); });
    row.append(label, input);
    return row;
  }

  /**
   * Builds the three lever groups on SIZE: CONTROL PLANE, WORKERS and CHRIS.
   *
   * @param spec - The spec on the levers.
   * @param size - What the region offers.
   * @param existing - Whether the cluster stands.
   * @returns The three group boxes.
   */
  private leverGroups_make(spec: ClusterSpecModel, size: ClusterSizeModel, existing: boolean): HTMLElement[] {
    const lever_make = (one: Lever): HTMLElement => this.slider_make(existing, one);
    const maxVcpu: number = size.cores === null ? 64 : Math.min(size.cores.max * size.vcpuPerCore, 128);
    const maxGib: number = size.memoryGib === null ? 512 : Math.min(size.memoryGib.max, 1024);
    // Each lever marks Red Hat's least (the one minimum stratus refuses below) and what the tier a new cluster opens on suggests.
    const plane: NodeMinimum = CLUSTER_NODE_MINIMUMS.controlPlane;
    const worker: NodeMinimum = CLUSTER_NODE_MINIMUMS.workers;
    const suggested: ClusterTier = CLUSTER_TIERS.find((tier: ClusterTier): boolean => tier.key === TIER_START) as ClusterTier;
    const group_make = (title: string, what: string, rows: HTMLElement[]): HTMLElement => {
      const box: HTMLElement = el('div', 'tdc-lever-group');
      box.append(el('span', 'tdc-section-title', title), el('p', 'tdc-prose tdc-quiet tdc-lever-what', what), ...rows);
      return box;
    };
    return [
      group_make('CONTROL PLANE', LEVER_WHAT.controlPlane, [
        lever_make({ id: 'pc', name: 'NODES', min: 1, max: 3, step: 2, value_read: (): number => spec.controlPlane.count, value_write: (value: number): void => { spec.controlPlane.count = value; }, note: '1 OR 3 · NEVER 2' }),
        lever_make({ id: 'pv', name: 'vCPU EACH', min: plane.vcpu, max: maxVcpu, step: 2, value_read: (): number => spec.controlPlane.vcpu, value_write: (value: number): void => { spec.controlPlane.vcpu = value; }, least: plane.vcpu, suggested: suggested.controlPlane.vcpu }),
        lever_make({ id: 'pr', name: 'GiB EACH', min: plane.ramGib, max: maxGib, step: 4, value_read: (): number => spec.controlPlane.ramGib, value_write: (value: number): void => { spec.controlPlane.ramGib = value; }, least: plane.ramGib, suggested: suggested.controlPlane.ramGib }),
      ]),
      group_make('WORKERS', LEVER_WHAT.workers, [
        lever_make({ id: 'wc', name: 'NODES', min: 0, max: 12, step: 1, value_read: (): number => spec.workers.count, value_write: (value: number): void => { spec.workers.count = value; }, note: '0 · CONTROL PLANE RUNS THEM', suggested: suggested.workers.count }),
        lever_make({ id: 'wv', name: 'vCPU EACH', min: worker.vcpu, max: maxVcpu, step: 2, value_read: (): number => spec.workers.vcpu, value_write: (value: number): void => { spec.workers.vcpu = value; }, least: worker.vcpu, suggested: suggested.workers.vcpu }),
        lever_make({ id: 'wr', name: 'GiB EACH', min: worker.ramGib, max: maxGib, step: 8, value_read: (): number => spec.workers.ramGib, value_write: (value: number): void => { spec.workers.ramGib = value; }, least: worker.ramGib, suggested: suggested.workers.ramGib }),
      ]),
      group_make('CHRIS', LEVER_WHAT.chris, [
        lever_make({ id: 'cd', name: 'DATA GiB', min: 20, max: 2000, step: 10, value_read: (): number => spec.chris.dataGib, value_write: (value: number): void => { spec.chris.dataGib = value; }, note: size.services?.fileGbMonth === undefined ? 'CAN GROW LATER · NEVER SHRINKS' : 'A NOTE, NOT A LIMIT · BILLED BY WHAT IT HOLDS', suggested: size.start.chris.dataGib }),
        lever_make({ id: 'cb', name: 'DATABASE GiB', min: 5, max: 200, step: 5, value_read: (): number => spec.chris.databaseGib, value_write: (value: number): void => { spec.chris.databaseGib = value; }, note: 'FIXED AFTER THE FIRST DEPLOY', suggested: size.start.chris.databaseGib }),
      ]),
    ];
  }

  private sized_redraw(): void {
    const fit: HTMLElement | null = this.face.parts.body.querySelector('.tdc-col-fit');
    const cost: HTMLElement | null = this.face.parts.body.querySelector('.tdc-col-cost');
    if (fit !== null) this.fit_fill(fit);
    if (cost !== null) this.cost_fill(cost, this.face.current === NEW_KEY || this.rebuildOf !== null);
    this.face.header_draw();
  }

  /**
   * What SIZE says while `cluster size` is in flight: the one reading note, naming the line.
   *
   * @returns The note.
   */
  private sizeReading_make(): HTMLElement {
    return readingNote_make('READING REGION CAPACITY AND PRICES', `Running \`${this.reading ?? LINES.size()}\`: free cores and memory per zone for the family, its price, and the default spec for a new cluster. Fit and cost appear when it answers.`);
  }

  /**
   * What SIZE says when `cluster size` answered nothing: a refusal's note, and SIZE asks again when pressed.
   *
   * @returns The note, or null when the last read answered.
   */
  /**
   * Whether the last `cluster size` answered nothing: what prices the levers was not read, and is asked again only when
   * pressed (REFRESH PRICES, SIZE), never by a redraw.
   *
   * @returns True when the last read answered nothing.
   *
   * @example
   * if (sizing.unread_is()) return [['WHEN BUILT', 'PRICES NOT READ']];
   */
  public unread_is(): boolean {
    return this.unread !== null;
  }

  private unreadNote_make(): HTMLElement | null {
    if (this.unread === null) return null;
    const note: HTMLElement = el('div', 'tdc-note tdc-note-refused');
    note.append(el('span', 'tdc-note-title', 'NOT READ'), el('span', 'tdc-prose', `${this.unread} returned nothing. Press SIZE to try again.`));
    return note;
  }

  /**
   * FIT's zones, as the levers stand: a box per zone; the reading note instead while what they are sized against is read.
   *
   * @param section - FIT's section.
   */
  private fit_fill(section: HTMLElement): void {
    section.querySelectorAll('.tdc-zone, .tdc-note').forEach((node: Element): void => node.remove());
    if (this.size === null || this.levers === null) return;
    if (this.reading !== null) { section.append(this.sizeReading_make()); return; }
    for (const zone of sizeFit_compute(this.size, this.levers, this.newName || this.face.current || 'new')) {
      section.append(this.zoneBox_make(zone));
    }
  }

  /**
   * Builds one zone's fit box on SIZE: its verdict, cores and memory bars, and placed nodes.
   *
   * @param zone - The zone's computed fit.
   * @returns The zone box.
   */
  private zoneBox_make(zone: ZoneFitLook): HTMLElement {
    const tone: string = zone.fits === false ? ' tdc-zone-bad' : zone.tightest ? ' tdc-zone-tight' : '';
    const verdict: string = zone.fits === null ? 'UNKNOWN' : !zone.fits ? 'DOES NOT FIT' : zone.tightest ? 'FITS · TIGHTEST' : 'FITS';
    const box: HTMLElement = el('div', `tdc-zone${tone}`);
    const head: HTMLElement = el('div', 'tdc-zone-head');
    head.append(el('span', 'tdc-zone-name', zoneShort_format(zone.zone)), el('span', 'tdc-zone-verdict', verdict));
    box.append(
      head,
      this.zoneBar_make(zone.coresNeeded, zone.coresFree, 'CORES'),
      this.zoneBar_make(zone.memoryNeeded, zone.memoryFree, 'GiB'),
      el('span', 'tdc-zone-nodes', zone.nodes.join(' · ') || 'nothing placed'),
    );
    return box;
  }

  /**
   * Builds one capacity bar (CORES or GiB) inside a zone fit box.
   *
   * @param needed - How much the placed nodes need.
   * @param free - How much the zone has free, or null when unread.
   * @param unit - The unit label (`CORES` or `GiB`).
   * @returns The bar row.
   */
  private zoneBar_make(needed: number, free: number | null, unit: string): HTMLElement {
    const row: HTMLElement = el('div', 'tdc-zone-bar');
    const track: HTMLElement = el('div', 'tdc-zone-track');
    const take: HTMLElement = el('div', 'tdc-zone-take');
    take.style.width = free === null || free <= 0 ? '0%' : `${Math.min(100, (needed / free) * 100)}%`;
    track.append(take);
    row.append(el('span', 'tdc-zone-unit', unit), track, el('span', 'tdc-zone-text', `${needed} OF ${free ?? '?'}`));
    return row;
  }

  /**
   * COST's rows, as the levers stand, and on NEW the lines BUILD sends; the reading note instead of the rows while the price is read.
   *
   * @param section - COST's section.
   * @param committing - Whether the cluster is new, so BUILD stands under the rows.
   */
  private cost_fill(section: HTMLElement, committing: boolean): void {
    section.querySelectorAll('.tdc-cost-rows, .tdc-commit, .tdc-note').forEach((node: Element): void => node.remove());
    if (this.size === null || this.levers === null) return;
    if (this.reading !== null) {
      section.append(this.sizeReading_make());
    } else {
      const cost = sizeCost_compute(this.size, this.levers);
      const rows: HTMLElement = el('div', 'tdc-cost-rows');
      for (const row of cost.rows) rows.append(el('span', 'tdc-pair-label', row.what), el('span', 'tdc-cost-rate', row.hourly === null ? 'NOT PRICED' : money_text(row.hourly, cost.currency, 3)));
      rows.append(el('span', 'tdc-pair-label tdc-bill', 'TOTAL · EST'), el('span', 'tdc-cost-rate tdc-bill', cost.hourly === null ? '—' : `${money_text(cost.hourly, cost.currency)} · ${money_text(cost.hourly * HOURS_PER_MONTH, cost.currency, 0)} A MONTH`));
      // Billed by what they hold, so beside the total and never in it.
      if (cost.filesGbMonth !== null) rows.append(el('span', 'tdc-pair-label', 'CHRIS FILES · AS THEY FILL'), el('span', 'tdc-cost-rate', `+ ${money_text(cost.filesGbMonth, cost.currency)} A GB-MONTH`));
      section.append(rows);
    }
    if (committing) {
      const commit: HTMLElement = el('div', 'tdc-commit');
      section.append(commit);
      this.commit_fill(commit);
    }
  }

  /**
   * BUILD for a new cluster, drawn as it would act: held by the sizing's own
   * refusal first; then, since the tenant's play acts outside this host, in a
   * READ session dashed with the ask in its title, or REFUSED with the reason
   * where the session cannot be raised.
   *
   * @param refusal - What the sizing holds BUILD back by, or null.
   * @param line - The spec's line.
   * @param tenant - The tenant's play.
   * @returns The pill, its press not yet wired.
   */
  private buildPill_make(refusal: string | null, line: string, tenant: string): HTMLButtonElement {
    const hold: ReadHold = this.face.hold_derive(line, tenant);
    const held: string | null = refusal ?? (hold === 'held' ? 'REFUSED' : null);
    const asks: boolean = held === null && hold === 'asks';
    // loop: td-new-commit
    const button: HTMLButtonElement = el('button', `tdc-pill tdc-pill-bill${asks ? ' tdc-pill-asks' : ''}`, held === null ? 'BUILD' : `BUILD · ${held}`);
    button.type = 'button';
    button.title = hold === 'held' ? `refused: ${READ_HELD}` : asks ? `${READ_ASKS}: ${line}, then ${tenant}` : `runs: ${line}, then ${tenant}`;
    button.disabled = held !== null || this.face.busy !== null;
    return button;
  }

  /**
   * What BUILD would send as the levers stand, and what holds it back: null when nothing is sized yet.
   *
   * @returns The refusal (or null), the spec's line and the tenant's play.
   */
  private commit_derive(): CommitLook | null {
    if (this.size === null || this.levers === null) return null;
    // Held while the family is read: what BUILD sends is priced by what that read answers.
    // A torn-down cluster's own name is free to it: BUILD starts it over.
    const taken: string[] = this.face.names_get().filter((known: string): boolean => known !== this.rebuildOf);
    const fipsHeld: string | null = this.levers.fips && this.size.fipsRefused !== undefined ? 'FIPS ON IS REFUSED' : null;
    const refusal: string | null = this.reading !== null ? 'READING' : nameRefusal_derive(this.newName, taken) ?? fipsHeld ?? signInRefusal_derive(this.newSignIn, this.newEmail) ?? cubeHostRefusal_derive(this.newCubeHost) ?? (this.zone === null ? 'NO ZONE' : null);
    // The zone goes on the line only when it is not the one the session would take.
    // A spec kept and not built changes over itself (cluster new replays); anything else starts from the session's start spec.
    const line: string = newLine_build(this.newName || '<name>', this.levers, this.rebuildBase ?? this.size.start, this.zone !== this.size.baseDomain ? this.zone : null);
    return { refusal, line, tenant: LINES.tenant(this.newName || '<name>', { signIn: this.newSignIn, cubeHost: this.newCubeHost, email: this.newEmail }) };
  }

  /**
   * COMMANDS BUILD RUNS: the two lines BUILD would send, as the levers stand.
   *
   * @param commit - The section to fill.
   */
  private commit_fill(commit: HTMLElement): void {
    const commitLook = this.commit_derive();
    if (commitLook === null) return;
    commit.replaceChildren();
    commit.append(el('span', 'tdc-section-title', 'COMMANDS BUILD RUNS'), el('div', 'tdc-mono tdc-commit-line', commitLook.line), el('div', 'tdc-mono tdc-commit-line', commitLook.tenant),
      el('p', 'tdc-prose tdc-quiet', 'The first saves the spec. The second runs the tenant script. Its build first asks you to approve what it creates before billing starts (the compartment, the records at Red Hat, the discovery ISO and its link, the plan), then asks again before anything bills at the rate above. Answering NO to the first question keeps the spec and builds nothing. BUILD and RESET stand at the top of the screen.'));
  }

  /**
   * REFRESH PRICES: reads what the region holds and charges again (`cluster size`), so the cost priced before BUILD
   * is current; held while a read runs.
   *
   * @returns The pill.
   *
   * @example
   * row.append(this.sizing.pricesPill_make());
   */
  public pricesPill_make(): HTMLButtonElement {
    const pill: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet', this.reading !== null ? 'READING PRICES…' : 'REFRESH PRICES');
    pill.type = 'button';
    pill.disabled = this.reading !== null;
    pill.title = `reads the region's room and prices again (${LINES.size(this.levers?.family)})${this.sizeReadAt === null ? '' : `; last read ${wallClock_text(this.sizeReadAt)}`}`;
    pill.addEventListener('click', (): void => { this.face.hooks.voice.pill('REFRESH PRICES'); void this.size_need(this.levers?.family ?? this.size?.family); });
    return pill;
  }

  /**
   * SIZE's actions for the action row, always in view: REFRESH PRICES, BUILD and RESET on a new, torn-down or
   * unbuilt cluster's SIZE; nothing on a standing one's or before anything is sized.
   *
   * @returns The pills.
   *
   * @example
   * slot.append(...this.sizing.actions_make());
   */
  public actions_make(): HTMLElement[] {
    if (this.face.current !== NEW_KEY && this.rebuildOf === null) return [];
    const commitLook = this.commit_derive();
    if (commitLook === null) return [];
    const { refusal, line, tenant } = commitLook;
    const button: HTMLButtonElement = this.buildPill_make(refusal, line, tenant);
    button.addEventListener('click', (): void => {
      this.face.hooks.voice.pill('BUILD');
      const name: string = this.newName;
      // The password is asked before anything is sent: a CANCEL writes no spec and plays nothing.
      void this.face.raise_take(tenant).then(async (raised: boolean): Promise<void> => {
        if (!raised) return;
        await this.face.line_send(line);
        // The spec written, the tenant plays on BUILD; a refused spec leaves SIZE as it was.
        const written: ClusterSummary | undefined = this.face.clusters.get(name);
        if (written === undefined || written.condition === 'GONE') return;
        this.rebuildOf = null;
        this.face.current = name;
        this.newName = '';
        this.newCubeHost = '';
        this.newSignIn = '';
        this.newEmail = '';
        // The build's first question stands over what was sized (the offer it answers); a YES moves to BUILD, where the steps run.
        this.face.view = 'size';
        this.face.screen_draw();
        await this.face.line_send(tenant);
      });
    });
    const reset: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet', 'RESET');
    reset.type = 'button';
    reset.title = this.rebuildOf === null ? 'back to the spec a new cluster starts from' : `back to ${this.rebuildOf} as it was`;
    reset.addEventListener('click', (): void => {
      this.face.hooks.voice.pill('RESET');
      // A torn-down cluster resets to itself as it was (copied again on the next draw); a new one to the start spec.
      if (this.rebuildOf !== null) this.levers = null;
      else if (this.size !== null) this.levers = this.leversStart_make(this.size);
      this.face.screen_draw();
    });
    return [this.pricesPill_make(), button, reset];
  }
}
