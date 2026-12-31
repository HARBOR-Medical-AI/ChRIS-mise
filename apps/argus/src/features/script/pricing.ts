/**
 * @file What the script screen prices (docs/stratus.adoc, D17; a-change-is-a-loop, clause 1): what the declared VMs stand at from `vm cost` bare (scoped by the screen, which a machine's screen narrows), the VM NEW line's price as its levers move (a later ask drops an older answer), what runs priced, and the shape's limits from `vm limits`. It owns those readings; the screen's header and seats draw them. Built and held by the screen; reached through its face.
 *
 * Key components:
 * `ScreenPricing`: what stands, the step's price, what runs priced, the limits.
 *
 * Typical usage:
 * ```ts
 * this.pricing.stepCost_ask(line.text);
 * ```
 *
 * Dependencies: the screen's face (`ScriptFace`), `vm cost`, `vm limits`.
 *
 * @module
 */
import { STRATUS_VM_COST_MODEL_KIND, STRATUS_VM_LIMITS_MODEL_KIND, vmCostModelSchema, vmLimitsModelSchema, type VmCostRate, type VmCostRow, type VmLimitsModel } from '@fnndsc/menu';

import type { ScriptFace } from './face.js';
import type { QuietAnswer, VmRunsRead } from './hooks.js';
import { costLine_derive, line_parse, lineOption_set, rate_words, rates_sum, spec_words, type ScriptStep, type VmRuns } from './model.js';
import { answerModel_extract, plain_extract } from '../../calypso/answerModel.js';
import { HOURS_PER_MONTH, money_text } from '../controller/model.js';
import { el } from '../takeover/el.js';
import { pairs_make } from '../takeover/sections.js';

/**
 * Appends a labeled cost rate row to the cost grid.
 *
 * @param rows - The grid container.
 * @param label - The row label.
 * @param value - The rate, or null when not priced.
 * @param cls - Optional extra class name.
 */
function ratePair_append(rows: HTMLElement, label: string, value: VmCostRate | null, cls: string = ''): void {
  const rateText: string = value === null ? 'NOT PRICED' : rate_words(value, HOURS_PER_MONTH);
  rows.append(el('span', `tdc-pair-label ${cls}`.trim(), label), el('span', `tdc-cost-rate ${cls}`.trim(), rateText));
}

/**
 * Appends `THE CHANGE` row comparing the sized rate against what currently runs.
 *
 * @param rows - The grid container.
 * @param sized - The offer's rate as sized.
 * @param running - The rate of what currently runs.
 */
function changeRate_append(rows: HTMLElement, sized: VmCostRate | null, running: VmCostRate | null): void {
  if (running === null || sized === null) return;
  const delta: number = (sized.machineHour + sized.dataHour - running.machineHour - running.dataHour) * HOURS_PER_MONTH;
  const cls: string = `tdc-cost-rate${delta > 0 ? ' tdc-bill' : ''}`;
  const text: string = Math.abs(delta) < 0.005 ? 'NONE' : `${delta > 0 ? '+' : '−'}${money_text(Math.abs(delta), sized.currency)} A MONTH`;
  rows.append(el('span', 'tdc-pair-label', 'THE CHANGE'), el('span', cls, text));
}

/**
 * Builds the SPEC / DECLARED / PRICE LIST summary pairs for a priced VM row.
 *
 * @param row - The priced VM row.
 * @param pricesRead - When the session read the price list, or null.
 * @returns The pairs element.
 */
function costSummary_pairs(row: VmCostRow, pricesRead: string | null): HTMLElement {
  const declaredText: string = row.declared
    ? (row.changes.length === 0 ? 'YES · UNCHANGED' : `YES · ${row.changes.join(', ')}`)
    : 'NOT YET';
  const listText: string = pricesRead === null
    ? 'ORACLE\'S'
    : `ORACLE'S · READ ${pricesRead.slice(11, 16)} UTC · KEPT FOR THE SESSION`;
  return pairs_make([['SPEC', spec_words(row.spec)], ['DECLARED', declaredText], ['PRICE LIST', listText]]);
}

/**
 * What the script screen prices: what stands, the line on the levers, what runs, and the shape's limits.
 *
 * @example
 * ```ts
 * protected readonly pricing: ScreenPricing = new ScreenPricing(this.face);
 * ```
 */
export class ScreenPricing {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: ScriptFace) {}

  /**
   * Forgets the step's price and why it was refused: the price shown is never another machine's.
   *
   * @example
   * ```ts
   * this.pricing.step_forget();
   * ```
   */
  public step_forget(): void {
    this.stepCost = null;
    this.stepCostRefused = null;
  }

  /**
   * Forgets why the step's last price was refused: a lever moved, and it is asked again.
   *
   * @example
   * ```ts
   * this.face.pricing.refusal_forget();
   * ```
   */
  public refusal_forget(): void {
    this.stepCostRefused = null;
  }

  public limits: VmLimitsModel | null = null;

  private limitsAsked: boolean = false;

  /** What the declared VMs bill together, from `vm cost` bare. */
  public standing: VmCostRate | null = null;

  /** Each VM as `vm cost` bare priced it (as declared, and as it runs): what an undoing stops billing. */
  public costRows: Map<string, VmCostRow> = new Map();

  /** When what stands was read from the tenancy (the oldest of the VMs priced), or null when none was. */
  public standingAt: string | null = null;

  /** What every declared VM would cost as declared, beside what stands; null when not priced. */
  public declaredRate: VmCostRate | null = null;

  /** The VM NEW step's own price as its levers move. */
  public stepCost: VmCostRow | null = null;

  /** Why the last `vm cost` for the step did not answer, or null. */
  public stepCostRefused: string | null = null;

  /** The last `vm cost` sent for the step: an answer to an older one is dropped, so a slow price never overwrites a newer. */
  private costAsked: number = 0;

  /** When the session read the price list, as `vm cost` last said; null before the first price. */
  private pricesRead: string | null = null;

  /** What runs, priced: asked once per read of what runs (its VM and when it was read), so the offer's price is said against it. */
  public runsCost: { key: string; row: VmCostRow | null } | null = null;

  public async limits_need(): Promise<void> {
    if (this.limitsAsked) return;
    this.limitsAsked = true;
    try {
      this.limits = answerModel_extract(await this.face.hooks.ask('vm limits'), STRATUS_VM_LIMITS_MODEL_KIND, (data: unknown) => vmLimitsModelSchema.safeParse(data));
    } catch (error: unknown) {
      this.face.log_add(`vm limits: ${error instanceof Error ? error.message : String(error)}`, 'note');
    }
    this.face.screen_draw();
  }

  /**
   * What stands now: every declared VM's rate, from `vm cost` bare.
   *
   * @example
   * ```ts
   * return this.pricing.prices_read();
   * ```
   */
  public async prices_read(): Promise<void> {
    try {
      const model = answerModel_extract(await this.face.hooks.ask('vm cost'), STRATUS_VM_COST_MODEL_KIND, (data: unknown) => vmCostModelSchema.safeParse(data));
      // What stands is what runs, priced from what the tenancy answered; what is declared is its own row (a-change-is-a-loop, clause 1).
      this.costRows = new Map((model?.vms ?? []).map((row: VmCostRow): [string, VmCostRow] => [row.name, row]));
      const scope: ReadonlyArray<string> | null = this.face.costScope_get();
      const rows: VmCostRow[] = (model?.vms ?? []).filter((row: VmCostRow): boolean => scope === null || scope.includes(row.name));
      const read: VmCostRow[] = rows.filter((row: VmCostRow): boolean => row.runs !== null && row.runs !== undefined);
      this.standing = read.length === 0 ? null : rates_sum(read.map((row: VmCostRow): VmCostRate | null => row.runs?.rate ?? null));
      this.standingAt = read.length === 0 ? null : read.map((row: VmCostRow): string => (row.runs as { at: string }).at).sort()[0] ?? null;
      this.declaredRate = model === null ? null : rates_sum(rows.map((row: VmCostRow): VmCostRate | null => row.cost));
    } catch {
      this.standing = null;
      this.standingAt = null;
      this.declaredRate = null;
    }
    this.face.header_draw();
  }

  /**
   * Says whether a price that has come back is no longer wanted: a later
   * one was asked for, or the screen has been left.
   *
   * @param asked - The count when the price was asked for.
   * @returns True when the price is to be dropped.
   */
  private price_stale(asked: number): boolean {
    return this.face.left || asked !== this.costAsked;
  }

  /**
   * Prices the VM NEW line as it stands, a moment after the last lever moved.
   *
   * @param line - The `vm new` line.
   *
   * @example
   * ```ts
   * this.face.pricing.stepCost_ask(line.text);
   * ```
   */
  public stepCost_ask(line: string): void {
    // A screen that has been left asks no price and waits for none: a command that ends after the close
    // arms nothing here.
    if (this.face.left) return;
    // A line that is not a declaration has no price to ask for: nothing is sent for it.
    const priceLine: string | null = costLine_derive(line);
    if (priceLine === null) return;
    this.face.timers.timeout_set('cost', 100, (): void => {
      this.costAsked += 1;
      const asked: number = this.costAsked;
      void this.face.hooks.ask(priceLine).then((answer: QuietAnswer): void => {
        // A price for an earlier ask, or one that comes back to a screen that has been left, draws nothing.
        if (this.price_stale(asked)) return;
        const model = answerModel_extract(answer, STRATUS_VM_COST_MODEL_KIND, (data: unknown) => vmCostModelSchema.safeParse(data));
        this.stepCost = model?.vms[0] ?? null;
        this.pricesRead = model?.pricesRead ?? this.pricesRead;
        this.stepCostRefused = model === null ? (plain_extract(answer.envelopes.map((envelope): string => envelope.renderedErr ?? '').join('')).trim() || 'no price returned') : null;
        this.face.cost_redraw();
        this.face.header_draw();
      }, (error: unknown): void => {
        if (this.price_stale(asked)) return;
        this.stepCost = null;
        this.stepCostRefused = error instanceof Error ? error.message : String(error);
        this.face.cost_redraw();
      });
    });
  }

  /**
   * Fills the cost box when no step price is available yet (refused or still reading).
   *
   * @param box - The cost container.
   * @param step - The VM NEW step.
   */
  private unpricedCost_fill(box: HTMLElement, step: ScriptStep): void {
    if (this.stepCostRefused !== null) {
      box.append(el('p', 'tdc-prose tdc-quiet', `not priced: ${this.stepCostRefused}`));
      return;
    }
    const waitingText: string = this.pricesRead === null
      ? 'reading Oracle\'s price list (once per session)…'
      : 'pricing the line as it stands…';
    box.append(el('p', 'tdc-prose tdc-quiet', waitingText));
    if (!this.face.timers.timer_runs('cost')) this.stepCost_ask(step.lines[0]?.text ?? '');
  }

  /**
   * Appends the running cost and rate difference rows when the VM is currently standing.
   *
   * @param rows - The cost rows container.
   * @param row - The step cost row.
   * @param step - The VM NEW step.
   * @param runs - What currently runs for the VM.
   */
  private runsCost_append(rows: HTMLElement, row: VmCostRow, step: ScriptStep, runs: VmRunsRead): void {
    const key: string = `${row.name}@${runs.at}`;
    if (this.runsCost?.key !== key) this.runsCost_ask(key, step, runs);
    const running: VmCostRate | null = this.runsCost?.key === key ? this.runsCost.row?.cost ?? null : null;
    ratePair_append(rows, 'RUNNING NOW', running);
    changeRate_append(rows, row.cost, running);
  }

  public cost_fill(box: HTMLElement, step: ScriptStep): void {
    box.replaceChildren();
    const row: VmCostRow | null = this.stepCost;
    if (row === null) {
      this.unpricedCost_fill(box, step);
      return;
    }
    const rows: HTMLElement = el('div', 'tdc-cost-rows');
    ratePair_append(rows, 'AS SIZED', row.cost, 'tdc-bill');
    // What runs, priced, and the offer's difference from it: the change is priced against what stands, not against the declaration.
    const runs = this.face.runs_get(row.name);
    if (runs !== null) this.runsCost_append(rows, row, step, runs);
    if (row.cost !== null) ratePair_append(rows, 'THE DATA ALONE', { machineHour: 0, dataHour: row.cost.dataHour, currency: row.cost.currency });
    if (row.before !== null && runs === null) ratePair_append(rows, 'AS DECLARED', row.before);
    box.append(costSummary_pairs(row, this.pricesRead), rows);
    const subjectRuns: boolean = this.face.runs_get(line_parse(step.lines[0]?.text ?? '').subject ?? '') !== null;
    const billClause: string = subjectRuns ? '; RUNNING NOW is what bills now' : '; nothing here bills until BUILD applies';
    box.append(el('p', 'tdc-prose tdc-quiet', `A plain teardown keeps the data volume, so its cost is shown separately. List price${billClause}.`));
  }

  /**
   * Prices what runs once per read of it: the line with its levers set to
   * what the tenancy runs, asked of `vm cost`.
   *
   * @param key - The VM and when what runs was read.
   * @param step - The seat.
   * @param runs - What runs.
   *
   * @example
   * ```ts
   * if (this.runsCost?.key !== key) this.runsCost_ask(key, step, runs);
   * ```
   */
  public runsCost_ask(key: string, step: ScriptStep, runs: VmRuns): void {
    this.runsCost = { key, row: null };
    let line: string = step.lines[0]?.text ?? '';
    for (const [word, value] of [['--vcpu', runs.vcpu], ['--memory', runs.memory], ['--disk', runs.disk], ['--data', runs.data]] as const) if (value !== null) line = lineOption_set(line, word, String(value));
    const priceLine: string | null = costLine_derive(line);
    if (priceLine === null) return;
    void this.face.hooks.ask(priceLine).then((answer: QuietAnswer): void => {
      if (this.runsCost?.key !== key) return;
      const model = answerModel_extract(answer, STRATUS_VM_COST_MODEL_KIND, (data: unknown) => vmCostModelSchema.safeParse(data));
      // Only the parts that stand bill: a machine torn down is priced at nothing, its kept data at its own.
      const row: VmCostRow | null = model?.vms[0] ?? null;
      const standing: VmCostRow | null = row === null || row.cost === null ? row
        : { ...row, cost: { ...row.cost, machineHour: runs.vcpu === null ? 0 : row.cost.machineHour, dataHour: runs.data === null ? 0 : row.cost.dataHour } };
      this.runsCost = { key, row: standing };
      this.face.cost_redraw();
    }, (): void => undefined);
  }
}
