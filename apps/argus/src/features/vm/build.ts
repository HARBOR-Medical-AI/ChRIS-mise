/**
 * @file SIZE on the VM controller and its build (docs/stratus.adoc, D17 revised; a-change-is-a-loop, clauses 1 to 5): the levers with what runs beside each, DATA BACKUP, the change as one block with what it costs a month against what runs and each lever's share of it (`leverCosts`), BUILD, and the build drawn as one run (`run`) moved by the kernel's steps and by its own question and answer. Built and held by the controller; reached through its face.
 *
 * Key components:
 * `VmBuild`: SIZE's levers and change block, the build as one run.
 *
 * Typical usage:
 * ```ts
 * const box: HTMLElement = this.build.size_make(step);
 * ```
 *
 * Dependencies: the controller's face (`VmFace`).
 *
 * @module
 */
import { type VmCostRate, type VmCostRow, type VmLimitsModel, type VmStatusRow, type VmStepEvent, STRATUS_VM_COST_MODEL_KIND, vmCostModelSchema, STRATUS_PROMPT_PURPOSES } from '@fnndsc/menu';

import type { VmFace } from './face.js';
import { leverFloor_derive } from './model.js';
import { READ_HELD_SHORT, duration_text } from './parts.js';
import { BUILD_PHASES, buildRun_answer, buildRun_ask, buildRun_end, buildRun_start, buildRun_step, type BuildPhaseKey, type BuildPhaseState, type BuildRun } from './run.js';
import { HOURS_PER_MONTH, money_text } from '../controller/model.js';
import type { VmRunsRead } from '../script/hooks.js';
import { answer_isYes, buildWould_derive, costLine_derive, line_parse, lineOption_get, lineOption_set, rate_words, stepBuildLine_get, vmLevers_read, vmSliders_build, type BuildWould, type ScriptLine, type ScriptStep, type SliderSpec, type AskAbout } from '../script/model.js';
import { el } from '../takeover/el.js';
import { pairs_make, section_make } from '../takeover/sections.js';
import type { ReadHold } from '../takeover/tier.js';

/**
 * SIZE on the VM controller, and the build as one run: the levers against what runs, what BUILD would do and cost, and the run's steps.
 *
 * @example
 * ```ts
 * private readonly build: VmBuild = new VmBuild(this.vmFace);
 * ```
 */
export class VmBuild {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: VmFace) {}

  /**
   * A machine opened: a run of another machine is not this one's to show.
   *
   * @param name - The machine opened.
   *
   * @example
   * ```ts
   * this.build.machine_take(name);
   * ```
   */
  public machine_take(name: string): void {
    if (this.run !== null && this.run.vm !== name) this.run = null;
  }

  /**
   * BUILD pressed: the build drawn as one run from the press.
   *
   * @param vm - The machine.
   * @param change - What it changes, in words.
   * @param since - When, ms.
   *
   * @example
   * ```ts
   * this.build.run_start(this.vm, change, Date.now());
   * ```
   */
  public run_start(vm: string, change: string, since: number): void {
    this.run = buildRun_start(vm, change, since);
  }

  /**
   * The build line ended, or the declaration before it was refused: the run's outcome.
   *
   * @param ended - How it ended.
   * @param at - When, ISO.
   *
   * @example
   * ```ts
   * this.build.run_end(!ok ? { tone: 'failed', why } : declined ? { tone: 'declined', why: '' } : { tone: 'done', why: '' }, new Date().toISOString());
   * ```
   */
  public run_end(ended: Parameters<typeof buildRun_end>[1], at: string): void {
    if (this.run !== null) this.run = buildRun_end(this.run, ended, at);
  }

  /** The build in flight, or the one that just ended, drawn as one run on SIZE. */
  public run: BuildRun | null = null;

  /** Each lever's share of the change, a month, priced against what runs: keyed by the line priced. */
  private leverCosts: { key: string; deltas: Map<string, number | null> } | null = null;

  /**
   * SIZE, one pane (the operator, 2026-11-06): each lever with what runs, the
   * value offered and its share of the cost; under them the whole change in
   * money, what it means, and BUILD saying what it does and what it costs;
   * then the ports, the OS and the lines as they will run. A build in flight
   * or just ended stands at the top as one run.
   *
   * @example
   * ```ts
   * if (step.kind === 'vm new') return [this.build.size_make(step)];
   * ```
   */
  public size_make(step: ScriptStep): HTMLElement {
    const line: ScriptLine = step.lines[0] as ScriptLine;
    const built: ScriptLine | undefined = stepBuildLine_get(step);
    const name: string = line_parse(line.text).subject ?? '';
    const runs = this.face.runs_get(name);
    const pane: HTMLElement = section_make('THE SPEC', 'ss-col-wide vm-size', this.sizeAside_text(name, line.text, runs));
    if (this.run !== null && this.run.vm === this.face.vm) pane.append(this.run_make(this.run));
    pane.append(...this.machineWhere_make(line, runs), this.sizeMain_make(line, runs));
    // The offer is spent once pressed: while its run runs only the run speaks, and after it the offer returns only if
    // something is still to build (the operator, 2026-11-07).
    const ours: boolean = this.run !== null && this.run.vm === this.face.vm;
    const offered: boolean = !ours || (this.run?.outcome != null && this.would_get().would.length > 0);
    if (offered) pane.append(this.change_make(step, line, built));
    pane.append(this.sizeScript_make(line, built));
    this.sizeCost_need(line);
    return pane;
  }

  /**
   * Formats the section aside on THE SPEC with tenancy read time and berth capacity.
   *
   * @param name - The VM name.
   * @param lineText - The `vm new` line text.
   * @param runs - What runs of the machine in the tenancy, or null.
   * @returns The aside text.
   */
  private sizeAside_text(name: string, lineText: string, runs: VmRunsRead | null): string {
    const deploy: ScriptStep | undefined = this.face.steps.find((each: ScriptStep): boolean => each.kind === 'chris deploy');
    const deployText: string | null = deploy?.lines[0]?.text ?? null;
    const runningSettings = this.face.settings.settingRuns_get(this.face.chrisRow_get(name));
    const profile: string = this.face.chrisRow_get(name)?.profile ?? (deployText === null ? null : lineOption_get(deployText, '--profile')) ?? 'minimal';
    const holds: string | null = this.face.settings.berthsHold_get(deployText, runningSettings, profile, true, lineText);
    const readWords: string = runs === null ? 'NOT BUILT YET' : `RUNNING SIZE READ FROM THE TENANCY ${runs.at.slice(11, 16)} UTC`;
    return `${readWords}${holds === null ? '' : ` · ${holds.toUpperCase()}`}`;
  }

  /**
   * Builds the network/address pairs and the OS option field at the top of THE SPEC.
   *
   * @param line - The `vm new` line.
   * @param runs - What runs of the machine in the tenancy, or null.
   * @returns The where pairs element and OS field element.
   */
  private machineWhere_make(line: ScriptLine, runs: VmRunsRead | null): [HTMLElement, HTMLElement] {
    const row: VmStatusRow | null = this.face.vmRow_get();
    const where: HTMLElement = pairs_make([
      ['NETWORK', lineOption_get(line.text, '--net') ?? '—'],
      ['ADDRESS', `${row?.address ?? '—'}${row?.inside != null ? ` · inside ${row.inside}` : ''}`],
    ]);
    const os: HTMLElement = this.face.edits.optionField_make(line, '--os', 'OS', 'ubuntu-26.04');
    if (runs?.os != null) os.append(el('span', 'ss-field-runs', `RUNS ${runs.os.toUpperCase()}`));
    // A new OS is a new machine: on one that stands it is not offered here (teardown, then build, is that act).
    if (runs !== null) {
      const field: HTMLInputElement | null = os.querySelector('input');
      if (field !== null) { field.disabled = true; field.title = 'a new OS needs a new machine, so it is not offered on one that exists'; }
      os.append(el('span', 'tdc-prose tdc-quiet vm-os-fixed', 'fixed while the machine exists: a new OS needs a new machine (teardown, then build)'));
    }
    return [where, os];
  }

  /**
   * Builds the `.vm-size-main` container with the shape's sliders and DATA BACKUP pills.
   *
   * @param line - The `vm new` line.
   * @param runs - What runs of the machine in the tenancy, or null.
   * @returns The main levers container.
   */
  private sizeMain_make(line: ScriptLine, runs: VmRunsRead | null): HTMLElement {
    const main: HTMLElement = el('div', 'vm-size-main');
    const limits: VmLimitsModel | null = this.face.pricing.limits;
    if (limits === null) {
      main.append(el('p', 'tdc-prose tdc-quiet', 'reading the shape\'s limits: vm limits'));
      return main;
    }
    const group: HTMLElement = el('div', 'tdc-lever-group vm-levers');
    group.append(el('span', 'tdc-section-title', limits.shape));
    for (const spec of vmSliders_build(limits)) group.append(this.lever_make(line, spec, limits));
    group.append(this.backup_make(line, runs?.backup ?? null));
    main.append(group);
    return main;
  }

  /**
   * Builds the THE SCRIPT block at the bottom of THE SPEC.
   *
   * @param line - The `vm new` line.
   * @param built - The `vm build` line, if present.
   * @returns The script block element.
   */
  private sizeScript_make(line: ScriptLine, built: ScriptLine | undefined): HTMLElement {
    const script: HTMLElement = el('div', 'vm-size-lines');
    script.append(
      el('span', 'tdc-section-title', `THE SCRIPT · ${this.face.path === '' ? 'NOT WRITTEN YET' : this.face.path}`),
      this.face.rows.lineBoxNumbered_make(line),
      ...(built === undefined ? [] : [this.face.rows.lineBoxNumbered_make(built)]),
    );
    return script;
  }

  /** One lever: its slider (with what runs beside it), and its share of the change a month. */
  private lever_make(line: ScriptLine, spec: SliderSpec, limits: VmLimitsModel): HTMLElement {
    // A control offers only what can be done: on a machine that stands a disk only grows, so what runs is its floor.
    const key = ({ '--disk': 'disk', '--data': 'data' } as const)[spec.word as '--disk' | '--data'];
    const runsSize: number | null = key === undefined ? null : this.face.runs_get(line_parse(line.text).subject ?? '')?.[key] ?? null;
    const floor: number = leverFloor_derive(spec.word, spec.min, runsSize);
    const declared: number | null = key === undefined ? null : Number(lineOption_get(line.text, spec.word) ?? NaN);
    // A declaration below what runs (made elsewhere, or before a grow) is raised to it: never offered, never built.
    if (declared !== null && Number.isFinite(declared) && declared < floor) line.text = lineOption_set(line.text, spec.word, String(floor));
    const row: HTMLElement = this.face.vmSeat.slider_make(line, { ...spec, min: floor }, limits);
    row.classList.add('vm-lever');
    if (floor > spec.min) {
      const first: Element | null = row.querySelector('.tdc-slider-ends > span:first-child');
      if (first !== null) first.textContent = `${floor} · ONLY GROWS`;
      row.title = `${spec.label.toLowerCase()} can only grow: ${floor} ${spec.unit} runs now, so less is not offered`;
    }
    this.leverNumber_wire(row, spec, floor);
    const delta: HTMLElement = el('span', 'vm-lever-delta', '');
    delta.dataset['word'] = spec.word;
    row.append(delta);
    return row;
  }

  /**
   * Replaces a slider's static value label with a synchronized number input and range hint.
   *
   * @param row - The slider row element.
   * @param spec - The slider specification.
   * @param floor - The effective minimum value for the lever.
   */
  private leverNumber_wire(row: HTMLElement, spec: SliderSpec, floor: number): void {
    const slider: HTMLInputElement | null = row.querySelector<HTMLInputElement>('input[type="range"]');
    const shown: HTMLElement | null = row.querySelector('.tdc-slider-value');
    if (slider === null || shown === null) return;
    const box: HTMLElement = el('label', 'vm-lever-box');
    const typed: HTMLInputElement = el('input', 'vm-lever-number');
    typed.type = 'number';
    typed.id = `vm-number-${spec.word.slice(2)}`;
    typed.min = slider.min;
    typed.max = slider.max;
    typed.step = slider.step;
    typed.value = slider.value;
    typed.disabled = slider.disabled;
    typed.setAttribute('aria-label', `${spec.label}${spec.unit === '' ? '' : `, ${spec.unit}`}: ${slider.min} to ${slider.max} in steps of ${slider.step}`);
    typed.title = `${slider.min} to ${slider.max}${spec.unit === '' ? '' : ` ${spec.unit}`}, in steps of ${slider.step}`;
    const hint: HTMLElement = el('span', 'vm-lever-hint', '');
    const take = (): void => { this.numberInput_take(typed, slider, hint, spec, floor); };
    typed.addEventListener('input', take);
    typed.addEventListener('change', (): void => { take(); if (spec.word === '--vcpu') slider.dispatchEvent(new Event('change')); });
    slider.addEventListener('input', (): void => {
      if (typed.value !== slider.value) { typed.value = slider.value; typed.classList.remove('vm-lever-wrong'); hint.textContent = ''; }
    });
    box.append(typed, el('span', 'vm-lever-unit', spec.unit), hint);
    shown.replaceWith(box);
  }

  /**
   * Validates a typed lever number against the slider's min, max, and step, syncing the slider when valid.
   *
   * @param typed - The number input element.
   * @param slider - The range input element.
   * @param hint - The validation hint element.
   * @param spec - The slider specification.
   * @param floor - The effective minimum value for the lever.
   */
  private numberInput_take(typed: HTMLInputElement, slider: HTMLInputElement, hint: HTMLElement, spec: SliderSpec, floor: number): void {
    const value: number = Number(typed.value);
    const min: number = Number(slider.min);
    const max: number = Number(slider.max);
    const step: number = Number(slider.step);
    const fits: boolean = typed.value !== '' && Number.isFinite(value) && value >= min && value <= max && (value - min) % step === 0;
    typed.classList.toggle('vm-lever-wrong', !fits);
    // Below what runs on a disk that only grows, the hint says so; otherwise it says the range.
    const rangeWords: string = `${min}–${max}${spec.unit === '' ? '' : ` ${spec.unit}`}, steps of ${step}`;
    hint.textContent = fits ? '' : floor > spec.min && value < floor ? `${floor} runs now: it can only grow` : rangeWords;
    if (!fits || slider.value === typed.value) return;
    slider.value = typed.value;
    slider.dispatchEvent(new Event('input'));
  }

  /** DATA BACKUP as two pills, with what runs and its share of the change. */
  private backup_make(line: ScriptLine, runs: string | null): HTMLElement {
    const backup: HTMLElement = this.face.vmSeat.backupPills_make('tdc-families vm-lever-backup', line, runs);
    const delta: HTMLElement = el('span', 'vm-lever-delta', '');
    delta.dataset['word'] = '--data-backup';
    backup.append(delta);
    return backup;
  }

  /** The change as one block: what it costs a month against what runs, what it means, and BUILD saying both. */
  private change_make(step: ScriptStep, line: ScriptLine, built: ScriptLine | undefined): HTMLElement {
    const box: HTMLElement = el('div', 'vm-change');
    box.append(el('div', 'vm-change-lines'), el('div', 'vm-change-total'), el('div', 'vm-change-means'));
    const commands: HTMLElement = el('div', 'tdc-commands vm-commit');
    if (built !== undefined) {
      // loop: ss-vm-build, vm-size-build
      const build: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-bill ss-build vm-build', 'BUILD');
      build.type = 'button';
      build.dataset['line'] = String(line.number);
      build.dataset['build'] = built.text;
      build.addEventListener('click', (): void => { this.face.hooks.voice.pill('BUILD'); void this.face.declaredBuild_send(line.text, built.text, step.key); });
      commands.append(build);
    }
    box.append(commands, el('span', 'tdc-prose tdc-quiet vm-commit-says', ''));
    queueMicrotask((): void => this.change_redraw());
    return box;
  }

  /**
   * What the levers offer against what runs, as words: `disk 100 → 150 GB`; empty when nothing changes.
   *
   * @example
   * ```ts
   * const { would } = this.build.would_get();
   * ```
   */
  public would_get(): { would: BuildWould[]; words: string } {
    const step: ScriptStep | undefined = this.face.steps.find((each: ScriptStep): boolean => each.kind === 'vm new');
    const line: ScriptLine | undefined = step?.lines[0];
    const runs = this.face.runs_get(line_parse(line?.text ?? '').subject ?? '');
    if (line === undefined || runs === null) return { would: [], words: '' };
    // The ports are SERVICES' (public SSH's among them): SPEC offers its levers alone.
    const would: BuildWould[] = buildWould_derive(vmLevers_read(line.text), runs).filter((one: BuildWould): boolean => !/^open /.test(one.change));
    return { would, words: would.map((one: BuildWould): string => one.change).join(', ') };
  }

  /**
   * The change block and the levers' shares, redrawn in place as a lever moves or a price arrives.
   *
   * @example
   * ```ts
   * this.build.change_redraw();
   * ```
   */
  public change_redraw(): void {
    const body: HTMLElement = this.face.parts.body;
    const lines: HTMLElement | null = body.querySelector('.vm-change-lines');
    const total: HTMLElement | null = body.querySelector('.vm-change-total');
    if (lines === null || total === null) return;
    const step: ScriptStep | undefined = this.face.steps.find((each: ScriptStep): boolean => each.key === this.face.view);
    const line: ScriptLine | undefined = step?.lines[0];
    if (step === undefined || line === undefined) return;
    const runs = this.face.runs_get(line_parse(line.text).subject ?? '');
    const { would } = this.would_get();
    const month: number | null = this.changeMonth_get(line, runs);
    const currency: string = this.face.pricing.stepCost?.cost?.currency ?? 'USD';
    const shares: Map<string, number | null> = this.leverCosts?.deltas ?? new Map();
    this.changeBody_fill(lines, total, line, runs, would, month, currency, shares);
    this.changeMeans_fill(step, would);
    this.leverDeltas_fill(shares, currency);
    this.buildCommit_redraw(line, runs, would, month, currency);
  }

  /**
   * Populates `.vm-change-lines` and `.vm-change-total` on SIZE's change block.
   *
   * @param lines - The `.vm-change-lines` element.
   * @param total - The `.vm-change-total` element.
   * @param line - The `vm new` line.
   * @param runs - What runs of the machine in the tenancy, or null.
   * @param would - The derived changes against what runs.
   * @param month - The monthly delta in cost, or null.
   * @param currency - The currency code.
   * @param shares - Each lever's monthly delta.
   */
  private changeBody_fill(lines: HTMLElement, total: HTMLElement, line: ScriptLine, runs: VmRunsRead | null, would: ReadonlyArray<BuildWould>, month: number | null, currency: string, shares: ReadonlyMap<string, number | null>): void {
    lines.replaceChildren();
    // Nothing differs from what runs: one quiet line, never a block (the operator, 2026-11-07).
    lines.closest('.vm-change')?.classList.toggle('vm-change-none', runs !== null && would.length === 0);
    total.replaceChildren();
    if (runs === null) {
      lines.append(el('span', 'vm-change-line', 'not built yet'));
      const cost = this.face.pricing.stepCost?.cost ?? null;
      total.append(el('span', 'vm-change-money', cost === null ? 'pricing…' : `${rate_words(cost, HOURS_PER_MONTH)} once built`));
      return;
    }
    if (would.length === 0) {
      lines.append(el('span', 'tdc-prose tdc-quiet', 'nothing changes · the machine already runs at this size'));
      return;
    }
    for (const one of would) lines.append(this.changeRow_make(one, shares, currency));
    total.append(this.changeTotal_make(line, runs, month, currency));
  }

  /**
   * Builds one change line with its effect on the machine and its own monthly cost share.
   *
   * @param one - One `BuildWould` item.
   * @param shares - Each lever's monthly delta.
   * @param currency - The currency code.
   * @returns The `.vm-change-line` element.
   */
  private changeRow_make(one: BuildWould, shares: ReadonlyMap<string, number | null>, currency: string): HTMLElement {
    const share: number | null | undefined = shares.get(this.changeWord_derive(one.change));
    const does: string = one.tone === 'refused'
      ? `not built: ${one.consequence.replace(/^refused( unless named \(--allow-alter\))?: /, '')}`
      : !one.change.includes('→') ? one.consequence : one.tone === 'reboot' ? 'reboots' : 'grows online';
    const row: HTMLElement = el('span', `vm-change-line ss-would-${one.tone}`, `${one.change} · ${does}`);
    if (share != null && Math.abs(share) >= 0.005) {
      row.append(el('span', `vm-change-share${share > 0 ? ' tdc-bill' : ''}`, ` · ${this.signedMoney_format(share, currency)}`));
    }
    return row;
  }

  /**
   * Maps a `BuildWould.change` phrase to the option word of the lever that produced it.
   *
   * @param change - The change phrase (`data volume 50 → 110 GB`, etc.).
   * @returns The option flag (`--vcpu`, `--memory`, `--disk`, `--data`, `--data-backup`, or `''`).
   */
  private changeWord_derive(change: string): string {
    if (/vCPU/.test(change)) return '--vcpu';
    if (/^memory/.test(change)) return '--memory';
    if (/^boot disk/.test(change)) return '--disk';
    if (/^data/.test(change)) return '--data';
    return /^backups/.test(change) ? '--data-backup' : '';
  }

  /**
   * Formats a signed monthly delta (`+$2.13` or `−$2.13`).
   *
   * @param value - The signed monthly amount.
   * @param currency - The currency code.
   * @returns The formatted signed money string.
   */
  private signedMoney_format(value: number, currency: string): string {
    return `${value > 0 ? '+' : '−'}${money_text(Math.abs(value), currency)}`;
  }

  /**
   * Builds the `.vm-change-money` summary span comparing running and offered monthly rates.
   *
   * @param line - The `vm new` line.
   * @param runs - What runs of the machine in the tenancy.
   * @param month - The monthly delta in cost, or null.
   * @param currency - The currency code.
   * @returns The `.vm-change-money` span.
   */
  private changeTotal_make(line: ScriptLine, runs: VmRunsRead, month: number | null, currency: string): HTMLElement {
    const pair = this.monthPair_get(line, runs);
    const words: string = pair === null
      ? 'pricing…'
      : Math.abs(pair.then - pair.now) < 0.005
        ? `no change in cost: ${money_text(pair.then, currency)} a month`
        : `${money_text(pair.now, currency)} → ${money_text(pair.then, currency)} a month`;
    return el('span', `vm-change-money${month !== null && month > 0.005 ? ' tdc-bill' : ''}`, words);
  }

  /**
   * Populates `.vm-change-means` with reboot and already-declared notes when applicable.
   *
   * @param step - The `vm new` step.
   * @param would - The derived changes against what runs.
   */
  private changeMeans_fill(step: ScriptStep, would: ReadonlyArray<BuildWould>): void {
    const means: HTMLElement | null = this.face.parts.body.querySelector('.vm-change-means');
    if (means === null) return;
    means.replaceChildren();
    if (would.some((one: BuildWould): boolean => one.tone === 'reboot')) {
      means.append(el('span', 'tdc-prose ss-would-reboot', 'the machine restarts: it and its ChRIS are down for a few minutes'));
    }
    // Declared before and not built (here or by another session): said, so the offer is not taken for a fresh edit.
    if (this.face.editedSeats_get().length === 0 && would.length > 0 && stepBuildLine_get(step)?.state === 'changed') {
      means.append(el('span', 'tdc-prose tdc-quiet vm-change-declared', 'already declared and kept in the tenancy, but not built yet: BUILD applies it'));
    }
  }

  /**
   * Updates each `.vm-lever-delta` cell with its lever's monthly cost share.
   *
   * @param shares - Each lever's monthly delta.
   * @param currency - The currency code.
   */
  private leverDeltas_fill(shares: ReadonlyMap<string, number | null>, currency: string): void {
    for (const cell of this.face.parts.body.querySelectorAll<HTMLElement>('.vm-lever-delta')) {
      const share: number | null | undefined = shares.get(cell.dataset['word'] ?? '');
      cell.textContent = share === undefined ? '' : share === null ? 'pricing…' : Math.abs(share) < 0.005 ? '' : `${this.signedMoney_format(share, currency)} a month`;
      cell.classList.toggle('tdc-bill', share != null && share > 0.005);
    }
  }

  /**
   * Updates the BUILD button and `.vm-commit-says` note on SIZE's change block.
   *
   * @param line - The `vm new` line.
   * @param runs - What runs of the machine in the tenancy, or null.
   * @param would - The derived changes against what runs.
   * @param month - The monthly delta in cost, or null.
   * @param currency - The currency code.
   */
  private buildCommit_redraw(line: ScriptLine, runs: VmRunsRead | null, would: ReadonlyArray<BuildWould>, month: number | null, currency: string): void {
    const body: HTMLElement = this.face.parts.body;
    const build: HTMLButtonElement | null = body.querySelector('.vm-build');
    const says: HTMLElement | null = body.querySelector('.vm-commit-says');
    if (build === null || says === null) return;
    const hold = this.face.hold_derive(build.dataset['build'] ?? '');
    const refused: BuildWould | undefined = would.find((one: BuildWould): boolean => one.tone === 'refused');
    // BUILD carries what can be built; what only the engine refuses is listed above with its reason and left out.
    const valid: BuildWould[] = would.filter((one: BuildWould): boolean => one.tone !== 'refused');
    const priced: string = month === null || Math.abs(month) < 0.005 || refused !== undefined ? '' : ` · ${this.signedMoney_format(month, currency)} a month`;
    build.textContent = valid.length === 0 ? 'BUILD' : `BUILD · ${valid.length === 1 ? (valid[0] as BuildWould).change : `${valid.length} changes`}${priced}`;
    build.classList.toggle('tdc-pill-asks', hold === 'asks');
    // BUILD stands only when it has something it can build and this session can build it; a button that cannot be pressed is not drawn.
    build.hidden = valid.length === 0 || hold === 'held';
    build.disabled = this.face.acting_is();
    build.title = `runs: ${this.declaredValid_derive(line.text, runs, would)}, then ${build.dataset['build'] ?? ''}`;
    says.textContent = this.buildSays_derive(hold, valid.length, build.disabled, refused);
  }

  /**
   * Composes the `.vm-commit-says` note under BUILD on SIZE.
   *
   * @param hold - Whether the build line is held, asks for elevation, or runs directly.
   * @param validCount - How many valid changes BUILD carries.
   * @param disabled - Whether the BUILD button is currently disabled.
   * @param refused - The first refused change left out of BUILD, if any.
   * @returns The note text.
   */
  private buildSays_derive(hold: ReadHold, validCount: number, disabled: boolean, refused: BuildWould | undefined): string {
    if (validCount === 0) return '';
    if (hold === 'held') return READ_HELD_SHORT;
    if (disabled) return '';
    const prefix: string = hold === 'asks' ? 'asks your password first, then ' : '';
    const leftOut: string = refused !== undefined ? `; ${refused.change} is left out` : '';
    return `${prefix}plans, then shows the cost and asks before anything bills${leftOut}`;
  }

  /**
   * The declaration BUILD sends: the line with any change the engine would
   * refuse put back to what runs, so the valid changes build alone.
   *
   * @param text - The `vm new` line.
   * @param runs - What runs.
   * @param would - What the levers would change.
   * @returns The line to declare.
   *
   * @example
   * ```ts
   * specLine.text = this.build.declaredValid_derive(declared, this.runs_get(this.vm), would);
   * ```
   */
  public declaredValid_derive(text: string, runs: VmRunsRead | null, would: ReadonlyArray<BuildWould>): string {
    if (runs === null) return text;
    let valid: string = text;
    for (const one of would.filter((each: BuildWould): boolean => each.tone === 'refused')) {
      if (/^boot disk /.test(one.change) && runs.disk !== null) valid = lineOption_set(valid, '--disk', String(runs.disk));
      else if (/^data /.test(one.change) && runs.data !== null) valid = lineOption_set(valid, '--data', String(runs.data));
      else if (/^os /.test(one.change) && runs.os != null) valid = lineOption_set(valid, '--os', runs.os);
    }
    return valid;
  }

  /**
   * What the machine costs a month as it runs and as the levers offer it, or
   * null until both are priced.
   *
   * @param line - The `vm new` line.
   * @param runs - What runs.
   * @returns The month now and then.
   */
  private monthPair_get(line: ScriptLine, runs: VmRunsRead | null): { now: number; then: number } | null {
    const offered: VmCostRow | null = this.face.pricing.stepCost;
    if (runs === null || offered === null || offered.cost === null) return null;
    const key: string = `${line_parse(line.text).subject ?? ''}@${runs.at}`;
    const now: VmCostRate | null = this.face.pricing.runsCost?.key === key ? this.face.pricing.runsCost.row?.cost ?? null : null;
    if (now === null) return null;
    return { now: (now.machineHour + now.dataHour) * HOURS_PER_MONTH, then: (offered.cost.machineHour + offered.cost.dataHour) * HOURS_PER_MONTH };
  }

  /** The whole change a month against what runs, or null while either side is unpriced. */
  private changeMonth_get(line: ScriptLine, runs: VmRunsRead | null): number | null {
    const offered: VmCostRow | null = this.face.pricing.stepCost;
    if (runs === null || offered === null || offered.cost === null) return null;
    const key: string = `${line_parse(line.text).subject ?? ''}@${runs.at}`;
    const step: ScriptStep | undefined = this.face.steps.find((each: ScriptStep): boolean => each.kind === 'vm new');
    if (this.face.pricing.runsCost?.key !== key && step !== undefined) this.face.pricing.runsCost_ask(key, step, runs);
    const now: VmCostRate | null = this.face.pricing.runsCost?.key === key ? this.face.pricing.runsCost.row?.cost ?? null : null;
    if (now === null) return null;
    return (offered.cost.machineHour + offered.cost.dataHour - now.machineHour - now.dataHour) * HOURS_PER_MONTH;
  }

  /** The price of the line shown, asked once per text; each lever's share asked after it. */
  private sizeCost_need(line: ScriptLine): void {
    if (this.face.pricing.stepCost === null && !this.face.timers.timer_runs('cost')) this.face.pricing.stepCost_ask(line.text);
    this.leverCosts_ask(line);
  }

  /**
   * Each lever's share of the change: the line as it runs, with that lever
   * alone moved, priced against the line as it runs. The price list is the
   * session's, read once, so these are worked out, not fetched.
   *
   * @example
   * ```ts
   * if (step?.kind === 'vm new' && step.lines[0] !== undefined) this.build.leverCosts_ask(step.lines[0]);
   * ```
   */
  public leverCosts_ask(line: ScriptLine): void {
    // A screen that has been left prices nothing and waits for nothing.
    if (this.face.left) return;
    const runs = this.face.runs_get(line_parse(line.text).subject ?? '');
    if (runs === null) { this.leverCosts = null; return; }
    const key: string = `${line.text}@${runs.at}`;
    if (this.leverCosts?.key === key) return;
    const levers = vmLevers_read(line.text);
    let asRuns: string = line.text;
    for (const [word, value] of [['--vcpu', runs.vcpu], ['--memory', runs.memory], ['--disk', runs.disk], ['--data', runs.data], ['--data-backup', runs.backup ?? null]] as const) if (value !== null) asRuns = lineOption_set(asRuns, word, String(value));
    const moved: Array<[string, string]> = ([['--vcpu', levers.vcpu, runs.vcpu], ['--memory', levers.memory, runs.memory], ['--disk', levers.disk, runs.disk], ['--data', levers.data, runs.data], ['--data-backup', levers.dataBackup, runs.backup ?? null]] as const)
      .filter(([, want, now]): boolean => want !== null && now !== null && String(want) !== String(now)).map(([word, want]): [string, string] => [word, String(want)]);
    this.leverCosts = { key, deltas: new Map(moved.map(([word]): [string, number | null] => [word, null])) };
    this.face.timers.timer_stop('lever');
    if (moved.length === 0) { this.change_redraw(); return; }
    this.face.timers.timeout_set('lever', 150, (): void => {
      const priced = async (text: string): Promise<number | null> => {
        const priceLine: string | null = costLine_derive(text);
        if (priceLine === null) return null;
        const model = this.face.model_take(await this.face.hooks.ask(priceLine), STRATUS_VM_COST_MODEL_KIND, (data: unknown) => vmCostModelSchema.safeParse(data));
        const cost: VmCostRate | null | undefined = model?.vms[0]?.cost;
        return cost == null ? null : (cost.machineHour + cost.dataHour) * HOURS_PER_MONTH;
      };
      void this.leverShares_price(key, asRuns, moved, priced).catch((): void => undefined);
    });
  }

  /**
   * Prices each moved lever's share of the change, one after another, and
   * redraws the change block when all are in. It stops at once, asking for
   * no further price and drawing nothing, when the screen has been left or
   * the levers have moved on.
   *
   * @param key - What the prices are for: the line and the reading it is priced against.
   * @param asRuns - The line as it runs.
   * @param moved - Each lever that differs from what runs, with the value wanted.
   * @param priced - Asks the price of a line.
   */
  private async leverShares_price(key: string, asRuns: string, moved: Array<[string, string]>, priced: (text: string) => Promise<number | null>): Promise<void> {
    const prices_stand = (): boolean => !this.screen_left() && this.leverCosts?.key === key;
    const base: number | null = await priced(asRuns);
    for (const [word, value] of moved) {
      if (!prices_stand()) return;
      const one: number | null = await priced(lineOption_set(asRuns, word, value));
      if (!prices_stand()) return;
      this.leverCosts?.deltas.set(word, base === null || one === null ? null : one - base);
    }
    if (prices_stand()) this.change_redraw();
  }

  /**
   * Says whether the screen has been left.
   *
   * @returns True once `dispose` has run.
   */
  private screen_left(): boolean {
    return this.face.left;
  }

  /**
   * The build as one run: its steps with where each stands, how long, what it last said, and its outcome large.
   *
   * @example
   * ```ts
   * if (ours && this.face.build.run !== null) pane.append(this.face.build.run_make(this.face.build.run));
   * ```
   */
  public run_make(run: BuildRun): HTMLElement {
    const box: HTMLElement = el('div', `vm-run vm-run-${run.outcome === null ? 'going' : run.outcome.tone}`);
    const head: HTMLElement = el('div', 'vm-run-head');
    const titleWords: string = run.change === '' ? run.vm.toUpperCase() : run.change.toUpperCase();
    const timeWords: string = run.outcome === null
      ? `${duration_text(Date.now() - run.since)} SO FAR`
      : `ENDED ${run.outcome.at.slice(11, 16)} UTC · TOOK ${duration_text(Date.parse(run.outcome.at) - run.since)}`;
    head.append(el('span', 'tdc-section-title', `THE BUILD · ${titleWords}`), el('span', 'vm-run-time', timeWords));
    const strip: HTMLElement = el('div', 'vm-run-strip');
    for (const phase of BUILD_PHASES) strip.append(this.phaseStep_make(run, phase));
    box.append(head, strip);
    if (run.outcome !== null) box.append(el('div', 'vm-run-outcome', run.outcome.words));
    // What a step last said of its work (a plan's counts), when it said something; never a hint about the screen.
    else if (run.said !== '' && run.phases.ask !== 'going') box.append(el('span', 'tdc-prose vm-run-said', run.said));
    return box;
  }

  /**
   * Builds one phase block on the build run strip.
   *
   * @param run - The build run.
   * @param phase - The phase key and label.
   * @param phase.key - The phase key.
   * @param phase.label - The phase label.
   * @returns The phase step element.
   */
  private phaseStep_make(run: BuildRun, phase: (typeof BUILD_PHASES)[number]): HTMLElement {
    const state: BuildPhaseState = run.phases[phase.key];
    const tone: string = this.phaseTone_derive(phase.key, state);
    const block: HTMLElement = el('div', `tdc-strip-step vm-run-step ${tone}`);
    block.append(el('span', 'tdc-strip-name', phase.label), el('span', 'tdc-strip-word', this.phaseWord_derive(run, phase.key, state)));
    return block;
  }

  /**
   * Maps a build phase's state to its CSS class name.
   *
   * @param key - The phase key.
   * @param state - The phase state.
   * @returns The CSS tone class.
   */
  private phaseTone_derive(key: BuildPhaseKey, state: BuildPhaseState): string {
    if (state === 'going') return key === 'ask' ? 'tdc-step-asking' : 'tdc-step-going';
    const settledTones: Readonly<Record<Exclude<BuildPhaseState, 'going'>, string>> = {
      done: 'tdc-step-done',
      failed: 'tdc-step-failed',
      skipped: 'tdc-step-skipped',
      waiting: 'vm-step-waiting',
    };
    return settledTones[state];
  }

  /**
   * Derives the status word shown inside one build phase block, calling `preparing_word()` lazily only while `prepare` is `going`.
   *
   * @param run - The build run.
   * @param key - The phase key.
   * @param state - The phase state.
   * @returns The status word.
   */
  private phaseWord_derive(run: BuildRun, key: BuildPhaseKey, state: BuildPhaseState): string {
    if (state === 'going') {
      if (key === 'ask') return 'ASKING';
      return key === 'prepare' ? this.preparing_word().toUpperCase() : 'UNDER WAY';
    }
    if (state === 'done') return key === 'ask' ? 'ANSWERED YES' : 'DONE';
    if (state === 'failed') return 'FAILED';
    // Once a run stopped short, a step it never reached is not done; a question it stopped at was answered no.
    if (run.outcome !== null && run.outcome.tone !== 'done') {
      return key === 'ask' && state === 'skipped' && run.phases['plan-machine'] !== 'waiting' ? 'ANSWERED NO' : 'NOT DONE';
    }
    return state === 'skipped' ? 'NOT NEEDED' : 'WAITING';
  }

  /**
   * What PREPARE does now, from the line it runs: the script, the declaration kept in the tenancy, then the stacks readied for the plan.
   *
   * @example
   * ```ts
   * const word: string = this.build.preparing_word();
   * ```
   */
  public preparing_word(): string {
    const line: string = this.face.busy?.line ?? '';
    return line.startsWith('touch ') ? 'writing the script' : line.startsWith('vm new ') ? 'writing the declaration' : line.startsWith('vm build ') ? 'saving it to the tenancy, preparing the stacks' : 'writing the declaration';
  }

  /** The run block and the band, redrawn in place: the levers under the hand are never redrawn for a line printed. */
  private run_redraw(): void {
    const now: HTMLElement | null = this.face.parts.body.querySelector('.vm-run');
    if (now !== null && this.run !== null) now.replaceWith(this.run_make(this.run));
    this.face.header_draw();
  }

  /**
   * The run's clock: the band and the block say how long, every second, while it runs.
   *
   * @example
   * ```ts
   * this.build.runTick_set(false);
   * ```
   */
  public runTick_set(on: boolean): void {
    // A screen that has been left starts no clock: the line it sent may never come back.
    if (on && this.face.left) return;
    if (on) this.face.timers.interval_set('run', 1000, (): void => { if (this.run?.outcome === null) this.run_redraw(); else this.runTick_set(false); });
    else this.face.timers.timer_stop('run');
  }

  /**
   * A step of the build in flight moves its run.
   *
   * @param step - The step, as the kernel sent it.
   *
   * @example
   * ```ts
   * this.build.runStep_take(step);
   * ```
   */
  public runStep_take(step: VmStepEvent): void {
    if (this.run === null || this.run.outcome !== null) return;
    const moved: BuildRun = buildRun_step(this.run, step);
    if (moved !== this.run) { this.run = moved; this.run_redraw(); }
  }

  /**
   * The build run's own question moves it: ASKS under way, then its answer.
   *
   * @param about - Whose line raised the question, and what it is for and about.
   * @param asked - The answer, when it comes.
   *
   * @example
   * ```ts
   * this.build.buildAsk_follow(about, asked);
   * ```
   */
  public buildAsk_follow(about: AskAbout, asked: Promise<string | null>): void {
    if (this.run !== null && this.run.outcome === null && about.mine && (about.purpose === STRATUS_PROMPT_PURPOSES.vmBuild || about.purpose === STRATUS_PROMPT_PURPOSES.vmBuildHost) && about.subject['vm'] === this.run.vm) {
      this.run = buildRun_ask(this.run);
      this.run_redraw();
      void asked.then((value: string | null): void => {
        if (this.run === null) return;
        this.run = buildRun_answer(this.run, answer_isYes(value));
        this.run_redraw();
      });
    }
  }
}
