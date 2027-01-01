/**
 * @file The VM seats of the script screen (docs/stratus.adoc, D17): VM NEW's levers, DATA BACKUP and fields with what runs beside each, its price and what BUILD would do, VM BUILD with its lock and undoing, and the reading of `vm status` they draw against (`vmsSeen`). Built and held by the screen; reached through its face; the VM controller draws its SIZE seat with the same levers.
 *
 * Key components:
 * `VmSeat`: VM NEW's levers and offer, VM BUILD, the VM side column, `vmsSeen`.
 *
 * Typical usage:
 * ```ts
 * const nodes: HTMLElement[] = this.vmSeat.vmNew_make(step);
 * ```
 *
 * Dependencies: the screen's face (`ScriptFace`), its pricing, `vm status`.
 *
 * @module
 */
import { STRATUS_VM_STATUS_MODEL_KIND, vmStatusModelSchema, type VmLimitsModel, type VmStatusRow } from '@fnndsc/menu';

import type { ScriptFace } from './face.js';
import { line_parse, lineOption_get, lineOption_set, memoryRange_derive, buildWould_derive, ports_word, stepBuildLine_get, vmLevers_read, vmSliders_build, type BuildWould, type ScriptLine, type ScriptStep, type SliderSpec } from './model.js';
import { answerModel_extract } from '../../calypso/answerModel.js';
import { HOURS_PER_MONTH, money_text } from '../controller/model.js';
import { el } from '../takeover/el.js';
import { section_make, pairs_make } from '../takeover/sections.js';
import { lockWhere_text } from '../takeover/tier.js';

/** Derived bounds and center note for a VM resource slider. */
interface SliderBounds {
  /** Minimum slider value. */
  min: number;
  /** Maximum slider value. */
  max: number;
  /** Center note label. */
  note: string;
}

/** Standing flags and header label for a VM's undoing section. */
interface VmStandingSummary {
  /** Whether the machine stands. */
  machineStands: boolean;
  /** Whether anything of the VM stands. */
  anyStands: boolean;
  /** Header label for the undoing row. */
  what: string;
}

/**
 * The script screen's VM seats: VM NEW's levers and offer, VM BUILD, and what runs of each VM beside them.
 *
 * @example
 * ```ts
 * protected readonly vmSeat: VmSeat = new VmSeat(this.face);
 * ```
 */
export class VmSeat {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: ScriptFace) {}

  /** What runs of each VM the script declares, as `vm status` read it from the tenancy: the script screen renders what runs beside its VM seats as the VM controller does. */
  public vmsSeen: Map<string, VmStatusRow> = new Map();

  /** Whether `vm status` has answered once, so a VM absent from it is known absent, not unread. */
  private vmsSeenRead: boolean = false;

  /**
   * DATA BACKUP as two pills, the line's lit, with what runs beside them: a press writes the line and asks its price.
   * VM NEW draws it, and the VM controller's SIZE with its share of the change after it.
   *
   * @param className - The block's classes.
   * @param line - The `vm new` line it writes.
   * @param runs - What runs of the backup, or null when it was not read.
   * @returns The block.
   *
   * @example
   * ```ts
   * nodes.push(this.backupPills_make('tdc-families', line, runs?.backup ?? null));
   * ```
   */
  public backupPills_make(className: string, line: ScriptLine, runs: string | null): HTMLElement {
    const backup: HTMLElement = el('div', className);
    backup.append(el('span', 'tdc-pair-label', 'DATA BACKUP'));
    for (const choice of ['daily', 'none']) {
      const pill: HTMLButtonElement = el('button', `tdc-family${(vmLevers_read(line.text).dataBackup ?? 'none') === choice ? ' tdc-family-on' : ''}`, choice.toUpperCase());
      pill.type = 'button';
      pill.disabled = this.face.busy !== null;
      pill.addEventListener('click', (): void => { this.face.hooks.voice.pill(choice); line.text = lineOption_set(line.text, '--data-backup', choice); this.face.edited = true; this.face.pricing.stepCost_ask(line.text); this.face.screen_draw(); });
      backup.append(pill);
    }
    if (runs !== null) backup.append(el('span', 'ss-field-runs', `RUNS ${runs.toUpperCase()}`));
    return backup;
  }

  /**
   * Reads `vm status` when the script declares a VM, then redraws.
   *
   * @example
   * ```ts
   * void this.vmSeat.vmsSeen_read();
   * ```
   */
  public async vmsSeen_read(): Promise<void> {
    if (!this.face.lines.some((line: ScriptLine): boolean => line_parse(line.text).verb[0] === 'vm')) return;
    try {
      const model = answerModel_extract(await this.face.hooks.ask('vm status'), STRATUS_VM_STATUS_MODEL_KIND, (data: unknown) => vmStatusModelSchema.safeParse(data));
      this.vmsSeen = new Map((model?.vms ?? []).map((row: VmStatusRow): [string, VmStatusRow] => [row.name, row]));
      this.vmsSeenRead = model !== null;
    } catch {
      return;
    }
    this.face.screen_draw();
  }

  /**
   * Builds the size sliders and backup pills section for `vm new`, or a loading note while limits are unread.
   *
   * @param line - The `vm new` line.
   * @param name - The VM name.
   * @returns The lever elements.
   */
  private vmLeversSection_make(line: ScriptLine, name: string): HTMLElement[] {
    if (this.face.pricing.limits === null) {
      return [el('p', 'tdc-prose tdc-quiet', 'reading what the shape sells: vm limits')];
    }
    const limits: VmLimitsModel = this.face.pricing.limits;
    const group: HTMLElement = el('div', 'tdc-lever-group');
    const runs = this.face.runs_get(name);
    group.append(el('span', 'tdc-section-title', `SIZE · ${limits.shape}${runs === null ? '' : ` · RUNNING SIZE READ FROM THE TENANCY ${runs.at.slice(11, 16)} UTC`}`));
    for (const spec of vmSliders_build(limits)) group.append(this.slider_make(line, spec, limits));
    return [group, this.backupPills_make('tdc-families', line, runs?.backup ?? null)];
  }

  /**
   * Selects the explanatory prose shown under the `vm new` fields.
   *
   * @param built - The accompanying `vm build` line, if present.
   * @returns The prose text.
   */
  private vmNewProse_text(built: ScriptLine | undefined): string {
    if (built === undefined) {
      return 'DECLARE records the VM; nothing is built. For a VM that already runs, its build line shows the plan for a new size and asks first. A smaller data volume is refused without --allow-alter.';
    }
    if (this.face.offerDeclare_is()) {
      return 'DECLARE records the size and builds nothing. BUILD records it and builds it. For a VM that already runs, BUILD shows the plan and cost, warns of any reboot, and asks before anything bills. A smaller data volume is refused without --allow-alter.';
    }
    return 'BUILD records the size and builds it. It shows the plan and cost and asks before anything bills, then reads back what runs.';
  }

  public vmNew_make(step: ScriptStep): HTMLElement[] {
    const line: ScriptLine = step.lines[0] as ScriptLine;
    const built: ScriptLine | undefined = stepBuildLine_get(step);
    const name: string = line_parse(line.text).subject ?? '';
    // The levers first, so the offer opens in view; the commit right under them; the lines as they will run after.
    const nodes: HTMLElement[] = [...this.vmLeversSection_make(line, name)];
    // loop: ss-vm-declare, ss-vm-build, vm-size-build
    nodes.push(this.face.rows.declareRow_make(step, line, built));
    nodes.push(this.face.rows.lineBoxNumbered_make(line), ...(built === undefined ? [] : [this.face.rows.lineBoxNumbered_make(built)]), pairs_make([['VM', name], ['NETWORK', lineOption_get(line.text, '--net') ?? '—']]));
    // What runs beside each field, read from the tenancy, so a change typed is seen against it (a-change-is-a-loop, clause 1).
    const standing = this.face.runs_get(name);
    const ports: HTMLElement = this.face.edits.optionField_make(line, '--open', 'OPEN PORTS', '80,443');
    if (standing?.open != null) ports.append(el('span', 'ss-field-runs', `RUNS ${ports_word(standing.open).toUpperCase()}`));
    const os: HTMLElement = this.face.edits.optionField_make(line, '--os', 'OS', 'ubuntu-26.04');
    if (standing?.os != null) os.append(el('span', 'ss-field-runs', `RUNS ${standing.os.toUpperCase()}`));
    nodes.push(ports, os, el('p', 'tdc-prose tdc-quiet', this.vmNewProse_text(built)));
    if (built !== undefined) nodes.push(this.vmBuilds_make(name), ...this.vmUndoing_make(name, step.key));
    return nodes;
  }

  /**
   * Resolves the slider bounds and center note for one VM resource lever.
   *
   * @param spec - The slider specification.
   * @param limits - The shape limits model.
   * @param vcpu - The currently selected vCPU count, if any.
   * @returns The bounds and note text.
   */
  private sliderBounds_derive(spec: SliderSpec, limits: VmLimitsModel, vcpu: number | null): SliderBounds {
    let min: number = spec.min;
    let max: number = spec.max;
    if (spec.word === '--memory' && vcpu !== null) {
      const range = memoryRange_derive(limits, vcpu);
      min = range.min;
      max = Math.min(range.max, spec.max);
    }
    const note: string = spec.word === '--memory' && limits.memory.perVcpu !== null
      ? `${limits.memory.perVcpu.min} TO ${limits.memory.perVcpu.max} GiB PER vCPU`
      : spec.word === '--data' ? 'KEPT ON TEARDOWN' : '';
    return { min, max, note };
  }

  /**
   * Formats a slider value with its unit.
   *
   * @param value - The raw value text or number.
   * @param unit - The unit suffix.
   * @returns The formatted label.
   */
  private sliderValue_text(value: string | number, unit: string): string {
    return `${value}${unit === '' ? '' : ` ${unit}`}`;
  }

  /**
   * Reads the currently running value for a slider's option word when known.
   *
   * @param lineText - The `vm new` line text.
   * @param word - The slider's option word.
   * @returns The running numeric value, or null.
   */
  private sliderRuns_read(lineText: string, word: string): number | null {
    const table: Readonly<Record<string, 'vcpu' | 'memory' | 'disk' | 'data'>> = {
      '--vcpu': 'vcpu',
      '--memory': 'memory',
      '--disk': 'disk',
      '--data': 'data',
    };
    const key = Object.hasOwn(table, word) ? table[word] : undefined;
    return key === undefined ? null : this.face.runs_get(line_parse(lineText).subject ?? '')?.[key] ?? null;
  }

  public slider_make(line: ScriptLine, spec: SliderSpec, limits: VmLimitsModel): HTMLElement {
    const row: HTMLElement = el('div', 'tdc-slider');
    const label: HTMLElement = el('label', 'tdc-slider-label', spec.label);
    const input: HTMLInputElement = el('input', 'tdc-slider-input');
    input.type = 'range';
    input.id = `ss-slider-${spec.word.slice(2)}`;
    label.setAttribute('for', input.id);
    const levers = vmLevers_read(line.text);
    const current: number | null = { '--vcpu': levers.vcpu, '--memory': levers.memory, '--disk': levers.disk, '--data': levers.data }[spec.word] ?? null;
    const { min, max, note } = this.sliderBounds_derive(spec, limits, levers.vcpu);
    input.min = String(min);
    input.max = String(max);
    input.step = String(spec.step);
    input.value = String(current ?? min);
    input.disabled = this.face.busy !== null;
    const shown: HTMLElement = el('span', 'tdc-slider-value', this.sliderValue_text(current ?? '—', spec.unit));
    // What runs of this lever, read from the tenancy, beside the offer: the slider moves from it, never from the declaration alone.
    const runs: number | null = this.sliderRuns_read(line.text, spec.word);
    const runsMark: HTMLElement | null = runs === null ? null : el('span', 'ss-slider-runs', `RUNS ${this.sliderValue_text(runs, spec.unit)}`);
    const runsMark_redraw = (): void => { runsMark?.classList.toggle('ss-slider-differs', runs !== null && Number(input.value) !== runs); };
    runsMark_redraw();
    input.addEventListener('input', (): void => {
      line.text = lineOption_set(line.text, spec.word, input.value);
      this.face.edited = true;
      shown.textContent = this.sliderValue_text(input.value, spec.unit);
      runsMark_redraw();
      this.face.lineShown_redraw(line);
      this.wouldNote_redraw(line);
      this.face.pricing.refusal_forget();
      this.face.pricing.stepCost_ask(line.text);
    });
    // The vCPUs bound the memory: a change redraws the memory's ends.
    if (spec.word === '--vcpu') input.addEventListener('change', (): void => this.face.screen_draw());
    const track: HTMLElement = el('div', 'tdc-slider-track');
    const ends: HTMLElement = el('div', 'tdc-slider-ends');
    ends.append(el('span', '', String(min)), el('span', 'tdc-slider-note', note), el('span', '', String(max)));
    track.append(input, ends);
    row.append(label, track, shown, ...(runsMark === null ? [] : [runsMark]));
    return row;
  }

  /**
   * VM NEW's side column: the price as the levers stand.
   *
   * @example
   * ```ts
   * return step.kind === 'vm new' ? this.vmSeat.cost_make(step)
   * ```
   */
  public cost_make(step: ScriptStep): HTMLElement {
    const side: HTMLElement = section_make('COST · AS SIZED', 'ss-col-side tdc-col-cost', 'FROM THE PRICE LIST · vm cost');
    const box: HTMLElement = el('div', 'ss-cost');
    // What the seat owes comes first, above the price, where the eye lands after a DECLARE.
    const running: HTMLElement | null = this.face.runningNote_make(step);
    const runs = this.face.runs_get(line_parse(step.lines[0]?.text ?? '').subject ?? '');
    const declared: HTMLElement | null = running !== null ? null : runs !== null ? this.wouldNote_make(step) : this.declaredNote_make(step);
    if (running !== null) side.append(running);
    if (declared !== null) side.append(declared);
    side.append(box);
    this.face.pricing.cost_fill(box, step);
    side.append(this.face.edits.editedSlot_make());
    return side;
  }

  /**
   * What BUILD would do, as the levers stand, against what runs (read from
   * the tenancy): each change and its consequence (a reboot, an online grow,
   * a refusal), or, once a build here left what runs equal to the offer, the
   * receipt read back. The note is the offer's options and the commit's
   * receipt in one place (a-change-is-a-loop, clauses 2 and 5).
   *
   * @param step - The seat.
   * @returns The note.
   */
  private wouldNote_make(step: ScriptStep): HTMLElement | null {
    const line: ScriptLine | undefined = step.lines[0];
    const runs = this.face.runs_get(line_parse(line?.text ?? '').subject ?? '');
    if (line === undefined || runs === null) return null;
    const would: BuildWould[] = buildWould_derive(vmLevers_read(line.text), runs);
    const read: string = `read from the tenancy ${runs.at.slice(11, 16)} UTC`;
    const note: HTMLElement = el('div', `tdc-note ss-note-would${would.length === 0 ? '' : would.some((one: BuildWould): boolean => one.tone === 'refused') ? ' tdc-note-refused' : ' tdc-note-bill'}`);
    if (would.length === 0) {
      note.append(el('span', 'tdc-note-title', this.face.builtHere === step.key ? 'BUILT · RUNNING AS SIZED' : 'ALREADY RUNNING AS SIZED'), el('span', 'tdc-prose tdc-quiet', `${read}; BUILD has nothing to change`));
      return note;
    }
    note.append(el('span', 'tdc-note-title', 'WHAT BUILD WILL DO'));
    for (const one of would) note.append(el('span', `tdc-prose ss-would-${one.tone}`, `${one.change}: ${one.consequence}`));
    const declaredHere: boolean = this.face.declaredHere_is(step);
    note.append(el('span', 'tdc-prose tdc-quiet', `Compared with what runs, ${read}${declaredHere ? '; this size is recorded on this host only until a MANAGE session saves it to the tenancy' : ''}. BUILD shows the plan and cost and asks before anything bills.`));
    return note;
  }

  /** Redraws WHAT BUILD WILL DO as a lever moves, without redrawing the levers under the hand. */
  private wouldNote_redraw(line: ScriptLine): void {
    const now: HTMLElement | null = this.face.parts.body.querySelector('.ss-note-would');
    const step: ScriptStep | undefined = this.face.steps.find((each: ScriptStep): boolean => each.lines[0] === line);
    if (now === null || step === undefined) return;
    const fresh: HTMLElement | null = this.wouldNote_make(step);
    if (fresh !== null) now.replaceWith(fresh);
  }

  /**
   * The note a declaration not built yet wears, beside its price: what was
   * declared and what a build would change, and that BUILD does it. Only on
   * a seat that holds the build, and only while the build has something to
   * do: a declaration builds nothing, and the screen says so where the
   * operator is looking.
   *
   * @param step - The seat.
   * @returns The note, or null.
   */
  private declaredNote_make(step: ScriptStep): HTMLElement | null {
    const built: ScriptLine | undefined = stepBuildLine_get(step);
    if (built === undefined || step.lines[0]?.state !== 'done' || (built.state !== 'changed' && built.state !== 'ready')) return null;
    const note: HTMLElement = el('div', 'tdc-note tdc-note-bill ss-note-declared');
    const owed: string = built.detail.replace(/^declared, not built: /, '').replace(/; the build plans and asks$/, '');
    note.append(
      el('span', 'tdc-note-title', 'DECLARED · NOT BUILT'),
      el('span', 'tdc-prose', built.state === 'ready' && built.detail === '' ? `Declared; nothing that bills exists yet${this.face.ask !== null ? '. The question lists the free resources made while planning' : ''}.` : owed),
      el('span', 'tdc-prose tdc-quiet', 'BUILD applies it. It shows the plan and cost and asks before anything bills.'),
    );
    return note;
  }

  /** What a VM's build makes, as pairs. */
  private vmBuilds_make(name: string): HTMLElement {
    return pairs_make([['VM', name], ['BUILDS', 'the data volume, its backups and the address, then the machine; shows the cost and asks before applying'], ['REUSES', 'kept data, if only the machine was torn down']]);
  }

  /** A VM's lock and undoing, each a line of its own, when this screen shows them under the build. */
  /**
   * What each undoing of a VM removes and what it stops billing, as what runs
   * is priced (a-change-is-a-loop, clause 2); on its seat and on a teardown line's.
   *
   * @param name - The VM.
   * @param machineStands - Whether its machine stands.
   * @param anyStands - Whether anything of it stands.
   * @returns The rows.
   *
   * @example
   * ```ts
   * const goes: HTMLElement = this.vmGoes_make(name, machineStands, anyStands);
   * ```
   */
  public vmGoes_make(name: string, machineStands: boolean, anyStands: boolean): HTMLElement {
    const rate = this.face.pricing.costRows.get(name)?.runs?.rate ?? null;
    const month = (hourly: number): string => rate === null ? '' : ` · STOPS ${money_text(hourly * HOURS_PER_MONTH, rate.currency)} A MONTH`;
    if (!anyStands) return pairs_make([['NOTHING LEFT', `nothing of ${name} is left to tear down`]]);
    return pairs_make([
      ...(machineStands ? [['TEARDOWN', `the machine and its boot disk; the data, its backups and the address are kept${month(rate?.machineHour ?? 0)}`] as [string, string]] : []),
      ['TEARDOWN · ALL', `the machine, the data volume and its backups, and the address; the data cannot be recovered${month((rate?.machineHour ?? 0) + (rate?.dataHour ?? 0))}`],
      ['EITHER', 'asks first and shows what goes and what still bills; ALL asks you to type the name to confirm'],
    ]);
  }

  /**
   * Formats the lock header label for a VM's undoing section.
   *
   * @param row - The VM status row, or null when unread.
   * @returns The lock label.
   */
  private vmLock_label(row: VmStatusRow | null): string {
    if (row === null) return 'THE LOCK · NOT READ';
    if (row.state === 'gone') return 'THE LOCK · NOTHING TO LOCK';
    const where: string | null = lockWhere_text(row.lock);
    return `THE LOCK · ${row.protected ? 'PROTECTED' : 'UNPROTECTED'}${where !== null ? ` · ${where.toUpperCase()}` : ''}`;
  }

  /**
   * Formats the undoing header label and standing flags for a VM.
   *
   * @param row - The VM status row, or null when unread.
   * @returns The standing flags and header label.
   */
  private vmStanding_summary(row: VmStatusRow | null): VmStandingSummary {
    const machineStands: boolean = row === null || (row.stands != null ? row.stands.vcpu !== null : row.state === 'built');
    const anyStands: boolean = row === null || row.state !== 'gone';
    if (row?.stands != null) {
      const machineWord: string = row.stands.vcpu !== null ? 'MACHINE EXISTS' : 'NO MACHINE';
      const dataWord: string = row.stands.data !== null ? 'DATA EXISTS' : 'NO DATA';
      return { machineStands, anyStands, what: `UNDOING · ${machineWord} · ${dataWord} · READ ${row.stands.at.slice(11, 16)}` };
    }
    return { machineStands, anyStands, what: row?.state === 'gone' ? 'UNDOING · NOTHING LEFT' : 'UNDOING' };
  }

  /**
   * Disables undoing pills with a reason when the VM is not built or is protected.
   *
   * @param name - The VM name.
   * @param row - The VM status row, or null when unread.
   * @param protectPills - The protect on/off pills.
   * @param teardownPills - The teardown pills.
   */
  private vmUndoing_hold(name: string, row: VmStatusRow | null, protectPills: HTMLButtonElement[], teardownPills: HTMLButtonElement[]): void {
    const hold = (pill: HTMLButtonElement, why: string, word: string): void => {
      if (pill.disabled) return;
      pill.disabled = true;
      pill.textContent = `${pill.textContent ?? ''} · ${word}`;
      pill.title = why;
    };
    if (this.vmsSeenRead && (row === null || row.state === 'gone')) {
      const why: string = row === null
        ? `${name} is not in the tenancy or recorded here: declare and build it first`
        : `nothing of ${name} is left to protect or tear down`;
      for (const pill of [...protectPills, ...teardownPills]) hold(pill, why, 'NOTHING BUILT');
    } else if (row?.protected === true) {
      for (const pill of teardownPills) hold(pill, `${name} is protected. Teardown is blocked until you unprotect it (vm protect ${name} off)`, 'LOCKED');
    }
  }

  private vmUndoing_make(name: string, step: string): HTMLElement[] {
    if (!this.face.undoing_shown()) return [];
    // The lock and what stands, as `vm status` read them: the lock drawn, only its other setting offered, an undoing only of what stands.
    const row: VmStatusRow | null = this.vmsSeen.get(name) ?? null;
    const protect: HTMLElement = el('div', 'tdc-commands');
    // loop: ss-vm-protect
    const on: HTMLButtonElement = this.face.rows.linePill_make('PROTECT · ON', `vm protect ${name} on`, step, 'quiet');
    // loop: ss-vm-protect
    const off: HTMLButtonElement = this.face.rows.linePill_make('PROTECT · OFF', `vm protect ${name} off`, step, 'quiet');
    protect.append(el('span', 'tdc-commands-label', this.vmLock_label(row)), ...(row === null ? [on, off] : row.protected ? [off] : [on]));
    const teardown: HTMLElement = el('div', 'tdc-commands');
    // loop: ss-vm-teardown
    const machine: HTMLButtonElement = this.face.rows.linePill_make('TEARDOWN', `vm teardown ${name}`, step, 'destroy');
    machine.title = `runs: vm teardown ${name} (the machine; the data, its backups and the address are kept)`;
    // loop: ss-vm-teardown
    const all: HTMLButtonElement = this.face.rows.linePill_make('TEARDOWN · ALL', `vm teardown ${name} --all`, step, 'destroy');
    all.classList.add('ss-pill-redder');
    all.title = `runs: vm teardown ${name} --all (the data too; asks you to type the name)`;
    const { machineStands, anyStands, what } = this.vmStanding_summary(row);
    // Held, and saying why, where the act cannot run: the lock is on, or nothing of the VM is known to the tenancy.
    this.vmUndoing_hold(name, row, [on, off], [machine, all]);
    teardown.append(el('span', 'tdc-commands-label', what), ...(machineStands ? [machine] : []), ...(anyStands ? [all] : []));
    const goes: HTMLElement = this.vmGoes_make(name, machineStands, anyStands);
    return [el('p', 'tdc-prose tdc-quiet', 'A new VM is protected: teardown is blocked until you unprotect it (PROTECT · OFF). After a teardown, the build line reads ready again.'), protect, teardown, goes];
  }

  public vmBuild_make(step: ScriptStep): HTMLElement[] {
    const line: ScriptLine = step.lines[0] as ScriptLine;
    const name: string = line_parse(line.text).subject ?? '';
    return [
      this.face.rows.lineBoxNumbered_make(line),
      // loop: ss-vm-build
      this.face.rows.runRow_make(step, line, 'bill'),
      this.vmBuilds_make(name),
      ...this.vmUndoing_make(name, step.key),
    ];
  }
}
