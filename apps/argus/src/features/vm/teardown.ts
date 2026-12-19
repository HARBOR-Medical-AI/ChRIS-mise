/**
 * @file TEARDOWN on the VM controller (docs/stratus.adoc, D17 revised): what goes in order, each part a block (red while it stands, lit while it goes, gold once gone; the data STAYS on a default teardown), the guard with the lock and the two pills, and what a teardown stops billing, asked once per machine (`teardownCost`). Built and held by the controller; reached through its face.
 *
 * Key components:
 * `VmTeardown`: what goes, the guard, the bill.
 *
 * Typical usage:
 * ```ts
 * const nodes: HTMLElement[] = this.teardown.teardown_make();
 * ```
 *
 * Dependencies: the controller's face (`VmFace`).
 *
 * @module
 */
import { type VmCostRate, type VmStatusRow, STRATUS_VM_COST_MODEL_KIND, vmCostModelSchema } from '@fnndsc/menu';

import type { VmFace } from './face.js';
import { TEARDOWN_KEY } from './model.js';
import { HOURS_PER_MONTH, money_text } from '../controller/model.js';
import type { QuietAnswer } from '../script/hooks.js';
import { el } from '../takeover/el.js';
import { pairs_make, section_make } from '../takeover/sections.js';
import { lockWhere_text } from '../takeover/tier.js';

const TEARDOWN_PARTS = [
  ['machine', 'the machine', 'instance, boot disk, security group and the data volume\'s attachment: removed by TEARDOWN'],
  ['data', 'its data', 'volume, backups and reserved address: removed only by TEARDOWN · ALL; TEARDOWN keeps them, so the next build reuses them'],
] as const;

const TEARDOWN_STATE_LOOKS: ReadonlyMap<string, { /** The step's CSS tone. */ tone: string; /** The step's display word. */ word: string }> = new Map([
  ['running', { tone: 'going', word: 'GOING' }],
  ['done', { tone: 'gone', word: 'REMOVED' }],
  ['kept', { tone: 'skipped', word: 'STAYS' }],
  ['failed', { tone: 'failed', word: 'FAILED' }],
]);

/** One part specification on the VM teardown strip. */
type TeardownPartSpec = (typeof TEARDOWN_PARTS)[number];
/** One recorded teardown step from `VmStatusRow['teardown']`. */
type TeardownStepRecord = NonNullable<VmStatusRow['teardown']>['steps'][number];

/**
 * TEARDOWN on the VM controller: what goes, in order, as blocks moved by the kernel's steps, the guard and what a teardown stops billing.
 *
 * @example
 * ```ts
 * private readonly teardown: VmTeardown = new VmTeardown(this.vmFace);
 * ```
 */
export class VmTeardown {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: VmFace) {}

  /** What the machine shown bills, for TEARDOWN's guard: asked once per machine. */
  private teardownCost: { vm: string; rate: VmCostRate | null } | null = null;

  /**
   * What a teardown stops billing and what it leaves billing, from `vm cost`,
   * asked once per machine shown: the machine's share goes with TEARDOWN, the
   * data's stays until TEARDOWN · ALL.
   *
   * @param name - The VM.
   * @returns The pairs, or a line saying the price is being read.
   */
  private teardownBill_make(name: string, machineStands: boolean = true): HTMLElement {
    if (this.teardownCost?.vm !== name) {
      this.teardownCost = { vm: name, rate: null };
      void this.face.hooks.ask(`vm cost ${name}`).then((answer: QuietAnswer): void => {
        const model = this.face.model_take(answer, STRATUS_VM_COST_MODEL_KIND, (data: unknown) => vmCostModelSchema.safeParse(data));
        if (this.teardownCost?.vm === name) this.teardownCost = { vm: name, rate: model?.vms[0]?.cost ?? null };
        this.face.screen_draw();
      }, (): void => undefined);
    }
    const rate = this.teardownCost.rate;
    if (rate === null) return el('p', 'tdc-prose tdc-quiet', 'reading the cost: vm cost');
    const month = (hourly: number): string => `${money_text(hourly * HOURS_PER_MONTH, rate.currency)} A MONTH`;
    // The machine gone, only its kept data bills: TEARDOWN · ALL stops that, and nothing else is left to stop.
    if (!machineStands) return pairs_make([['BILLS NOW', `${month(rate.dataHour)} · the kept data, backups and address`], ['TEARDOWN · ALL STOPS', month(rate.dataHour)]]);
    return pairs_make([['TEARDOWN STOPS', `${month(rate.machineHour)} · the machine`], ['STILL BILLS', `${month(rate.dataHour)} · the kept data, backups and address`], ['TEARDOWN · ALL STOPS', month(rate.machineHour + rate.dataHour)]]);
  }

  /**
   * TEARDOWN: the lock, then the undoing, each a line of the VM's own.
   *
   * @example
   * ```ts
   * teardown: (): HTMLElement[] => this.teardown.teardown_make(cluster),
   * ```
   */
  public teardown_make(): HTMLElement[] {
    const row: VmStatusRow | null = this.face.vmRow_get();
    const name: string = this.face.vm;
    const goes: HTMLElement = section_make('WHAT GOES · IN THIS ORDER', 'ss-col-form', 'ONLY WHAT THIS MACHINE CREATED · AS READ FROM THE TENANCY');
    goes.append(this.teardownStrip_make(row));
    const { machineStands, dataStands } = this.standsFlags_derive(row);
    const guard: HTMLElement = section_make('PROTECTION', 'ss-col-side');
    if (row !== null && !machineStands && !dataStands) {
      guard.append(this.nothingStands_make(name, row));
      return [goes, guard];
    }
    guard.append(this.teardownLock_make(name, row, machineStands));
    // What each undoing stops billing and what keeps billing, beside the pills (a-change-is-a-loop, clause 2).
    if (row !== null && row.state !== 'gone') guard.append(this.teardownBill_make(name, machineStands));
    return [goes, guard];
  }

  /**
   * Builds the two-step teardown strip (machine, then data) from the tenancy and host record.
   *
   * @param row - The machine status row, or null.
   * @returns The strip element.
   */
  private teardownStrip_make(row: VmStatusRow | null): HTMLElement {
    // Each part is a step the kernel keeps on the record, a block each: red while it stands, lit while it goes, gold
    // once gone; a default teardown keeps the data, said as STAYS. The cluster teardown's blocks, a machine's words.
    const kept = new Map((row?.teardown?.steps ?? []).map((step) => [step.name, step]));
    const strip: HTMLElement = el('div', 'tdc-teardown-strip');
    for (const spec of TEARDOWN_PARTS) strip.append(this.teardownBlock_make(row, kept, spec));
    return strip;
  }

  /**
   * Builds one block (machine or data) on the VM teardown strip.
   *
   * @param row - The machine status row, or null.
   * @param kept - The host's recorded teardown steps by part name.
   * @param spec - The part's key, title, and default description.
   * @returns The block element.
   */
  private teardownBlock_make(row: VmStatusRow | null, kept: ReadonlyMap<string, TeardownStepRecord>, spec: TeardownPartSpec): HTMLElement {
    const [part, what, how] = spec;
    const step = kept.get(part);
    const stands = row?.stands ?? null;
    const there: boolean | null = stands === null ? null : part === 'machine' ? stands.vcpu !== null : stands.data !== null;
    const acting: boolean = step?.state === 'running' || step?.state === 'failed';
    const state: string = this.partState_derive(step, there, acting);
    const look = TEARDOWN_STATE_LOOKS.get(state) ?? { tone: 'stands', word: 'EXISTS' };
    const block: HTMLElement = el('div', `tdc-strip-step tdc-teardown-step tdc-step-${look.tone}`);
    block.setAttribute('aria-label', `${what}, ${look.word}`);
    const at: string = acting || stands === null
      ? (step?.ended != null ? ` · ${step.ended.slice(11, 16)}` : ' · FROM THIS HOST\'S RECORD')
      : ` · READ ${stands.at.slice(11, 16)}`;
    block.append(el('span', 'tdc-strip-name', what), el('span', 'tdc-teardown-how', step?.note ?? how), el('span', 'tdc-strip-word', `${look.word}${at}`));
    return block;
  }

  /**
   * Resolves the state key (`running`, `done`, `kept`, `failed`, `not done`) for a teardown part.
   *
   * @param step - The recorded teardown step, if any.
   * @param there - Whether the part stands in the tenancy, or null when unread.
   * @param acting - Whether the recorded step is currently running or failed.
   * @returns The resolved state key.
   */
  private partState_derive(step: TeardownStepRecord | undefined, there: boolean | null, acting: boolean): string {
    if (acting || there === null) return step?.state ?? 'not done';
    if (!there) return 'done';
    return step?.state === 'kept' ? 'kept' : 'not done';
  }

  /**
   * Derives whether the machine and its data volume currently stand in the tenancy.
   *
   * @param row - The machine status row, or null.
   * @returns Flags indicating whether the machine and data stand.
   */
  private standsFlags_derive(row: VmStatusRow | null): { /** Whether the machine stands. */ machineStands: boolean; /** Whether the data volume stands. */ dataStands: boolean } {
    if (row === null) return { machineStands: false, dataStands: false };
    const found: boolean = row.state === 'found';
    const machineStands: boolean = found ? row.found?.instanceId != null : row.stands != null ? row.stands.vcpu !== null : row.state === 'built';
    const dataStands: boolean = found || (row.stands != null ? row.stands.data !== null : row.state === 'built' || row.state === 'data kept');
    return { machineStands, dataStands };
  }

  /**
   * Builds the note shown when neither the machine nor its data stands in the tenancy.
   *
   * @param name - The VM name.
   * @param row - The machine status row.
   * @returns The note element.
   */
  private nothingStands_make(name: string, row: VmStatusRow): HTMLElement {
    const none: HTMLElement = el('div', 'tdc-note tdc-note-found');
    const readAt: string = row.stands != null ? ` (read ${row.stands.at.slice(11, 16)} UTC)` : '';
    none.append(
      el('span', 'tdc-note-title', 'NOTHING LEFT'),
      el('span', 'tdc-prose', `Nothing of ${name} is left in the tenancy${readAt}. There is nothing to tear down and nothing bills. BUILD on SIZE builds it again, empty.`),
    );
    return none;
  }

  /**
   * Builds the lock note and protect/teardown command pills inside THE GUARD.
   *
   * @param name - The VM name.
   * @param row - The machine status row, or null.
   * @param machineStands - Whether the machine instance stands.
   * @returns The lock note element.
   */
  private teardownLock_make(name: string, row: VmStatusRow | null, machineStands: boolean): HTMLElement {
    const locked: boolean = row === null || row.protected;
    const title: string = row === null ? 'NO RECORD HERE' : row.protected ? 'PROTECTED' : 'UNPROTECTED';
    const lock: HTMLElement = el('div', `tdc-note ${locked ? 'tdc-note-locked' : 'tdc-note-refused'}`);
    lock.append(el('span', 'tdc-note-title', title), el('span', 'tdc-prose', this.lockProse_text(name, row, machineStands)));
    const where: string | null = lockWhere_text(row?.lock);
    if (where !== null) lock.append(el('span', 'tdc-prose tdc-quiet ss-lock-where', where.toUpperCase()));
    lock.append(this.lockCommands_make(name, row, machineStands));
    return lock;
  }

  /**
   * Explains the current protection state and what TEARDOWN or TEARDOWN · ALL will do.
   *
   * @param name - The VM name.
   * @param row - The machine status row, or null.
   * @param machineStands - Whether the machine instance stands.
   * @returns The explanation prose.
   */
  private lockProse_text(name: string, row: VmStatusRow | null, machineStands: boolean): string {
    if (row === null) return 'This host has no record of this machine yet. Declare and build it first.';
    if (row.protected) {
      return `Protected: every machine starts protected. Teardown is blocked until you unprotect it with UNPROTECT (\`vm protect ${name} off\`), which removes nothing. TEARDOWN then asks first and shows what goes and what still bills.`;
    }
    return machineStands
      ? `Unprotected. TEARDOWN asks first and shows what goes and what still bills; TEARDOWN · ALL also asks you to type the machine's name to confirm. PROTECT (\`vm protect ${name} on\`) blocks teardown again.`
      : 'Unprotected. The machine is gone but its data is still there. TEARDOWN · ALL removes the data too, and asks you to type the machine\'s name to confirm.';
  }

  /**
   * Builds the command pills (`PROTECT · OFF`, `PROTECT · ON`, `TEARDOWN`, `TEARDOWN · ALL`) for the lock card.
   *
   * @param name - The VM name.
   * @param row - The machine status row, or null.
   * @param machineStands - Whether the machine instance stands.
   * @returns The commands container.
   */
  private lockCommands_make(name: string, row: VmStatusRow | null, machineStands: boolean): HTMLElement {
    const commands: HTMLElement = el('div', 'tdc-commands');
    if (row === null) return commands;
    // loop: vm-protect
    if (row.protected) {
      commands.append(this.face.rows.linePill_make('UNPROTECT', `vm protect ${name} off`, TEARDOWN_KEY, 'quiet'));
      return commands;
    }
    // loop: vm-teardown
    const machine: HTMLButtonElement = this.face.rows.linePill_make('TEARDOWN', `vm teardown ${name}`, TEARDOWN_KEY, 'destroy');
    // loop: vm-teardown-all
    const all: HTMLButtonElement = this.face.rows.linePill_make('TEARDOWN · ALL', `vm teardown ${name} --all`, TEARDOWN_KEY, 'destroy');
    all.classList.add('ss-pill-redder');
    // loop: vm-protect
    commands.append(this.face.rows.linePill_make('PROTECT', `vm protect ${name} on`, TEARDOWN_KEY, 'quiet'), el('span', 'tdc-flex'), ...(machineStands ? [machine] : []), all);
    return commands;
  }
}
