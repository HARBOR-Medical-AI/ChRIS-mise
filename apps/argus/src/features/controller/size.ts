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
import type { ClusterSizeModel, ClusterSpecModel, ClusterSummary } from '@fnndsc/menu';

import type { TdFace } from './face.js';
import { NEW_KEY } from './hooks.js';
import { HOURS_PER_MONTH, LINES, money_text, nameRefusal_derive, newLine_build, sizeCost_compute, spec_copy, sizeFit_compute, zoneShort_format, type ZoneFitLook } from './model.js';
import { el } from '../takeover/el.js';
import { readingNote_make, section_make } from '../takeover/sections.js';

/**
 * The TD controller's SIZE: the family, zone and levers of a cluster's spec, sized against each zone's free room and the price list.
 *
 * @example
 * ```ts
 * private readonly sizing: TdSizing = new TdSizing(this.face);
 * ```
 */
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

  /** The DNS zone a new cluster's names go under: the session's default until another is pressed. */
  public zone: string | null = null;

  /** When what SIZE is sized against (each zone's free room, the price) was read from the cloud. */
  private sizeReadAt: string | null = null;

  /** The `cluster size` line in flight, or null: SIZE says it reads, never draws the last family's fit as the new one's. */
  public reading: string | null = null;

  /** The `cluster size` line that last answered nothing, or null: said, and asked again when SIZE is pressed. */
  private unread: string | null = null;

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
    this.levers = keep === null ? spec_copy(read.start) : { ...keep, family: read.family };
    this.face.screen_draw();
  }

  /** The DNS zones a new cluster's names may go under: a pill each, the chosen one lit. */
  private zones_make(size: ClusterSizeModel): HTMLElement {
    const row: HTMLElement = el('div', 'tdc-families tdc-zones');
    row.append(el('span', 'tdc-pair-label', 'ZONE'));
    const zones: string[] = size.dnsZones ?? (size.baseDomain === null ? [] : [size.baseDomain]);
    if (zones.length === 0) row.append(el('span', 'tdc-quiet', 'THE TENANCY HOLDS NO DNS ZONE'));
    for (const zone of zones) {
      const pill: HTMLButtonElement = el('button', `tdc-family${zone === this.zone ? ' tdc-family-on' : ''}`, zone);
      pill.type = 'button';
      pill.addEventListener('click', (): void => { this.face.hooks.voice.pill('ZONE'); this.zone = zone; this.face.screen_draw(); });
      row.append(pill);
    }
    return row;
  }

  /**
   * A lever: its label, the slider over its range with the range's ends and a note, and its value; moving it redraws the fit and cost.
   *
   * @param existing - Whether the cluster stands (its spec is then shown, not moved).
   * @param id - The slider's id, under `tdc-`.
   * @param name - Its label.
   * @param min - Its least.
   * @param max - Its most.
   * @param step - Its step.
   * @param read - Reads its value off the spec.
   * @param write - Writes a value to the spec.
   * @param note - What its ends say between them.
   * @returns The lever.
   */
  private slider_make(existing: boolean, id: string, name: string, min: number, max: number, step: number, read: () => number, write: (value: number) => void, note?: string): HTMLElement {
    const row: HTMLElement = el('div', 'tdc-slider');
    const label: HTMLElement = el('label', 'tdc-slider-label', name);
    const input: HTMLInputElement = el('input', 'tdc-slider-input');
    input.type = 'range';
    input.id = `tdc-${id}`;
    label.setAttribute('for', input.id);
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(read());
    input.disabled = existing || min === max;
    const shown: HTMLElement = el('span', 'tdc-slider-value', String(read()));
    input.addEventListener('input', (): void => { write(Number(input.value)); shown.textContent = input.value; this.sized_redraw(); });
    const track: HTMLElement = el('div', 'tdc-slider-track');
    const ends: HTMLElement = el('div', 'tdc-slider-ends');
    // The ends have always worn an empty class attribute: kept, so the markup is unchanged.
    ends.append(Object.assign(el('span', '', String(min)), { className: '' }), el('span', 'tdc-slider-note', note ?? ''), Object.assign(el('span', '', String(max)), { className: '' }));
    track.append(input, ends);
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

  public size_make(cluster: ClusterSummary | null): HTMLElement[] {
    const existing: boolean = cluster !== null;
    this.levers_sync(cluster);
    const levers: HTMLElement = section_make(existing ? `THE SPEC OF ${cluster?.name.toUpperCase()}` : 'A NEW TRUSTED DOMAIN', 'tdc-col-levers');
    if (this.size === null || this.levers === null) {
      levers.append(this.unreadNote_make() ?? this.sizeReading_make());
      return [levers];
    }
    const spec: ClusterSpecModel = this.levers;
    const size: ClusterSizeModel = this.size;
    levers.append(
      existing ? el('p', 'tdc-prose tdc-quiet', 'A cluster\'s spec is written once, by cluster new. These are its sizes, against the region now; + NEW sizes another.') : this.nameRow_make(),
      this.families_make(spec, size, existing),
    );
    if (!existing) levers.append(this.zones_make(size));
    levers.append(...this.leverGroups_make(spec, size, existing));
    const fit: HTMLElement = section_make(`FIT · ${spec.family} PER ZONE, AS SIZED`, 'tdc-col-fit', `FROM ${size.region} · ${this.reading !== null ? 'READING' : `READ ${this.sizeReadAt?.slice(11, 16) ?? '…'} UTC`}`);
    const cost: HTMLElement = section_make('COST · PER HOUR, FROM THE PRICE LIST', 'tdc-col-cost');
    this.fit_fill(fit);
    this.cost_fill(cost, !existing);
    return [levers, fit, cost];
  }

  /**
   * Copies an existing cluster's spec onto the levers when showing a standing cluster.
   *
   * @param cluster - The cluster, or null on + NEW.
   */
  private levers_sync(cluster: ClusterSummary | null): void {
    if (cluster?.spec == null) return;
    if (this.levers === null || this.face.current !== NEW_KEY) this.levers = spec_copy(cluster.spec);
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
    input.placeholder = 'a DNS label, as quay';
    input.spellcheck = false;
    input.addEventListener('input', (): void => { this.newName = input.value.trim(); this.sized_redraw(); });
    nameRow.append(label, input);
    return nameRow;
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
    const slider_build = (id: string, name: string, min: number, max: number, step: number, read: () => number, write: (value: number) => void, note?: string): HTMLElement =>
      this.slider_make(existing, id, name, min, max, step, read, write, note);
    const maxVcpu: number = size.cores === null ? 64 : Math.min(size.cores.max * size.vcpuPerCore, 128);
    const maxGib: number = size.memoryGib === null ? 512 : Math.min(size.memoryGib.max, 1024);
    const group_make = (title: string, rows: HTMLElement[]): HTMLElement => {
      const box: HTMLElement = el('div', 'tdc-lever-group');
      box.append(el('span', 'tdc-section-title', title), ...rows);
      return box;
    };
    return [
      group_make('CONTROL PLANE', [
        slider_build('pc', 'NODES', 3, 3, 1, (): number => spec.controlPlane.count, (): void => {}, 'ONE PER ZONE · FIXED'),
        slider_build('pv', 'vCPU EACH', 4, maxVcpu, 2, (): number => spec.controlPlane.vcpu, (value: number): void => { spec.controlPlane.vcpu = value; }),
        slider_build('pr', 'GiB EACH', 16, maxGib, 4, (): number => spec.controlPlane.ramGib, (value: number): void => { spec.controlPlane.ramGib = value; }),
      ]),
      group_make('WORKERS', [
        slider_build('wc', 'NODES', 0, 12, 1, (): number => spec.workers.count, (value: number): void => { spec.workers.count = value; }, '0 · COMPACT'),
        slider_build('wv', 'vCPU EACH', 4, maxVcpu, 2, (): number => spec.workers.vcpu, (value: number): void => { spec.workers.vcpu = value; }),
        slider_build('wr', 'GiB EACH', 16, maxGib, 8, (): number => spec.workers.ramGib, (value: number): void => { spec.workers.ramGib = value; }),
      ]),
      group_make('CHRIS', [
        slider_build('cd', 'DATA GiB', 20, 2000, 10, (): number => spec.chris.dataGib, (value: number): void => { spec.chris.dataGib = value; }, 'GROWS LATER · NEVER SHRINKS'),
        slider_build('cb', 'DATABASE GiB', 5, 200, 5, (): number => spec.chris.databaseGib, (value: number): void => { spec.chris.databaseGib = value; }, 'FIXED AFTER THE FIRST DEPLOY'),
      ]),
    ];
  }

  private sized_redraw(): void {
    const fit: HTMLElement | null = this.face.parts.body.querySelector('.tdc-col-fit');
    const cost: HTMLElement | null = this.face.parts.body.querySelector('.tdc-col-cost');
    if (fit !== null) this.fit_fill(fit);
    if (cost !== null) this.cost_fill(cost, this.face.current === NEW_KEY);
    this.face.header_draw();
  }

  /**
   * What SIZE says while `cluster size` is in flight: the one reading note, naming the line.
   *
   * @returns The note.
   */
  private sizeReading_make(): HTMLElement {
    return readingNote_make('READING WHAT A CLUSTER IS SIZED AGAINST', `${this.reading ?? LINES.size()}: each zone's free cores and memory for the family, its price, and the spec a new cluster starts from. Fit and cost are drawn when it answers.`);
  }

  /**
   * What SIZE says when `cluster size` answered nothing: a refusal's note, and SIZE asks again when pressed.
   *
   * @returns The note, or null when the last read answered.
   */
  private unreadNote_make(): HTMLElement | null {
    if (this.unread === null) return null;
    const note: HTMLElement = el('div', 'tdc-note tdc-note-refused');
    note.append(el('span', 'tdc-note-title', 'NOT READ'), el('span', 'tdc-prose', `${this.unread} answered nothing: SIZE asks again when it is pressed.`));
    return note;
  }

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
    const verdict: string = zone.fits === null ? 'NOT SAID' : !zone.fits ? 'DOES NOT FIT' : zone.tightest ? 'FITS · TIGHTEST' : 'FITS';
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
      section.append(rows);
    }
    if (committing) {
      const commit: HTMLElement = el('div', 'tdc-commit');
      section.append(commit);
      this.commit_fill(commit);
    }
  }

  private commit_fill(commit: HTMLElement): void {
    if (this.size === null || this.levers === null) return;
    commit.replaceChildren();
    // Held while the family is read: what BUILD sends is priced by what that read answers.
    const refusal: string | null = this.reading !== null ? 'READING' : nameRefusal_derive(this.newName, this.face.names_get()) ?? (this.zone === null ? 'NO ZONE' : null);
    // The zone goes on the line only when it is not the one the session would take.
    const line: string = newLine_build(this.newName || '<name>', this.levers, this.size.start, this.zone !== this.size.baseDomain ? this.zone : null);
    const tenant: string = LINES.tenant(this.newName || '<name>');
    commit.append(el('span', 'tdc-section-title', 'THE LINES BUILD SENDS'), el('div', 'tdc-mono tdc-commit-line', line), el('div', 'tdc-mono tdc-commit-line', tenant),
      el('p', 'tdc-prose tdc-quiet', 'The first writes the spec. The second plays the tenant, whose build asks first, here, what it makes before it bills (the compartment, the records at Red Hat, the discovery ISO and its link, the plan) at the rate above, and asks again before billing. A NO to the first leaves the spec written and nothing made.'));
    const pills: HTMLElement = el('div', 'tdc-commands');
    // loop: td-new-commit
    const button: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-bill', refusal === null ? 'BUILD' : `BUILD · ${refusal}`);
    button.type = 'button';
    button.disabled = refusal !== null || this.face.busy !== null;
    button.addEventListener('click', (): void => {
      this.face.hooks.voice.pill('BUILD');
      const name: string = this.newName;
      void this.face.line_send(line).then(async (): Promise<void> => {
        // The spec written, the tenant plays on BUILD; a refused spec leaves SIZE as it was.
        if (!this.face.clusters.has(name)) return;
        this.face.current = name;
        this.newName = '';
        // The build's first question stands over what was sized (the offer it answers); a YES moves to BUILD, where the steps run.
        this.face.view = 'size';
        this.face.screen_draw();
        await this.face.line_send(LINES.tenant(name));
      });
    });
    const reset: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet', 'RESET');
    reset.type = 'button';
    reset.addEventListener('click', (): void => { this.face.hooks.voice.pill('RESET'); if (this.size !== null) this.levers = spec_copy(this.size.start); this.face.screen_draw(); });
    pills.append(button, el('span', 'tdc-flex'), reset);
    commit.append(pills);
  }
}
