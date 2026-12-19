/**
 * @file What a VM bills at list price: `vm cost`, and the prices and their
 * words `vm plan`, `vm build` and `vm teardown` say. What runs is priced as
 * the tenancy answers it, read first (`vm/truth.ts`).
 *
 * Key components:
 * - cost_read: a spec's price, or null when the cloud does not price it.
 * - cost_line, costChange_words: a price, and a build's change to the bill, in words.
 * - vmCost_run: `vm cost`.
 *
 * Typical usage:
 * ```ts
 * const line: string = cost_line(await cost_read(context, spec));
 * ```
 *
 * Dependencies: the cloud's price list (`vm/build.ts`), what runs (`vm/truth.ts`).
 */
import { envelope_error, envelope_ok, STRATUS_VM_COST_MODEL_KIND, type CommandEnvelope, type VmCostRow } from '@fnndsc/menu';
import chalk from 'chalk';

import { HOURS_PER_MONTH } from '../cluster/spend.js';
import { cost_words, vmCost_estimate, type VmCost } from '../vm/build.js';
import { vmSpec_diff, vmSpec_read, type VmSpec } from '../vm/spec.js';
import type { VmRecord } from '../vm/state.js';
import { vmStands_refresh, type VmTenancyContext } from '../vm/truth.js';

/** What runs of a VM costs, with when it was read; null when the tenancy was not read for it. */
type RunsCost = NonNullable<VmCostRow['runs']> | null;

/**
 * What runs of a VM costs: its parts that stand, at the sizes the tenancy
 * answered (a machine torn down bills nothing; its kept data bills its own).
 *
 * @param context - The session.
 * @param record - Its record, with what the last listing read.
 * @param spec - Its declared spec, for what the tenancy does not size (its OS, its ports).
 * @param read - When the tenancy answered this listing, or null when it did not.
 * @returns The rate and when it was read, or null when the tenancy was not read for it.
 */
async function runsCost_read(context: VmTenancyContext, record: VmRecord, spec: VmSpec, read: string | null): Promise<RunsCost> {
  const stands = record.stands;
  // The tenancy answered and holds nothing of it (declared only, or torn down whole): nothing of it bills.
  if (stands === undefined) return read === null || record.region !== context.region() ? null : { rate: { machineHour: 0, dataHour: 0, currency: 'USD' }, at: read };
  const machine: boolean = stands.vcpu !== null;
  const data: boolean = stands.data !== null;
  const sized: VmSpec = {
    ...spec, vcpu: stands.vcpu ?? spec.vcpu, memory: stands.memory ?? spec.memory, disk: stands.disk ?? spec.disk, data: stands.data ?? spec.data,
    dataBackup: stands.backup === undefined || stands.backup === null ? spec.dataBackup : stands.backup === 'daily' ? 'daily' : 'none',
  };
  const cost: VmCost | null = await cost_read(context, sized);
  return { rate: cost === null ? null : { machineHour: machine ? cost.machineHour : 0, dataHour: data ? cost.dataHour : 0, currency: cost.currency }, at: stands.at };
}

/**
 * The VM's cost at list price, or null when the cloud does not price it.
 *
 * @param context - The session.
 * @param spec - The spec.
 * @returns The cost.
 *
 * @example
 * ```ts
 * const cost: VmCost | null = await cost_read(context, spec);
 * ```
 */
export async function cost_read(context: VmTenancyContext, spec: VmSpec): Promise<VmCost | null> {
  try {
    return vmCost_estimate(spec, context.builder?.vmShape, await context.driver.prices_list(), await context.driver.servicePrices_get());
  } catch {
    return null;
  }
}

/**
 * A cost in a line: the whole, then what a default teardown keeps.
 *
 * @param cost - The cost, or null.
 * @returns `$0.052 an hour, $37.96 a month (the data, kept after a teardown: …)`.
 *
 * @example
 * ```ts
 * cost_line(null); // 'not priced (the cloud gave no list price for its shape or storage)'
 * ```
 */
export function cost_line(cost: VmCost | null): string {
  if (cost === null) return 'not priced (the cloud gave no list price for its shape or storage)';
  return `${cost_words(cost.machineHour + cost.dataHour, cost.currency)} (the data alone, kept after a teardown: ${cost_words(cost.dataHour, cost.currency)})`;
}

/**
 * What a build does to the bill a month: what runs now against what it
 * builds, or, with nothing running yet, what it will bill.
 *
 * @param context - The session.
 * @param record - The VM's record, whose stands is what runs.
 * @param spec - What the build builds.
 * @param after - Its price.
 * @returns `$39.95 → $42.08 a month.`, or `It bills $37.83 a month ($0.052 an hour).`
 *
 * @example
 * ```ts
 * const words: string = await costChange_words(context, record, spec, await cost_read(context, spec));
 * ```
 */
export async function costChange_words(context: VmTenancyContext, record: VmRecord | null, spec: VmSpec, after: VmCost | null): Promise<string> {
  if (after === null) return 'Not priced: the cloud gave no list price for its shape or storage.';
  const month = (cost: VmCost): string => `${cost.currency === 'USD' ? '$' : `${cost.currency} `}${((cost.machineHour + cost.dataHour) * HOURS_PER_MONTH).toFixed(2)}`;
  const stands = record?.stands;
  if (record?.built === undefined || stands === undefined || stands.vcpu === null || stands.memory === null) return `It bills ${month(after)} a month (${cost_words(after.machineHour + after.dataHour, after.currency).split(',')[0]}).`;
  const before: VmCost | null = await cost_read(context, { ...spec, vcpu: stands.vcpu, memory: stands.memory, disk: stands.disk ?? spec.disk, data: stands.data ?? spec.data, dataBackup: stands.backup === 'none' ? 'none' : stands.backup === 'daily' ? 'daily' : spec.dataBackup });
  return before === null ? `It bills ${month(after)} a month.` : month(before) === month(after) ? `No change in cost: ${month(after)} a month.` : `${month(before)} → ${month(after)} a month.`;
}

/**
 * What a spec bills, in words: the machine's size and the data's.
 *
 * @param spec - The spec.
 * @returns `2 vCPU · 8 GiB · disk 50 GB · data 50 GB (daily backups)`.
 */
function size_line(spec: VmSpec): string {
  return `${spec.vcpu} vCPU · ${spec.memory} GiB · disk ${spec.disk} GB · data ${spec.data} GB${spec.dataBackup === 'daily' ? ' (daily backups)' : ''}`;
}

/**
 * A change in cost, from one spec's to another's.
 *
 * @param before - The cost declared.
 * @param after - The cost with the change.
 * @returns `$0.052 → $0.068 an hour, $37.83 → $49.51 a month (+$11.68 a month)`.
 */
function costChange_line(before: VmCost, after: VmCost): string {
  const symbol: string = after.currency === 'USD' ? '$' : `${after.currency} `;
  const hourA: number = before.machineHour + before.dataHour;
  const hourB: number = after.machineHour + after.dataHour;
  const monthA: number = hourA * HOURS_PER_MONTH;
  const monthB: number = hourB * HOURS_PER_MONTH;
  const delta: number = monthB - monthA;
  return `${symbol}${hourA.toFixed(3)} → ${symbol}${hourB.toFixed(3)} an hour, ${symbol}${monthA.toFixed(2)} → ${symbol}${monthB.toFixed(2)} a month (${delta < 0 ? '-' : '+'}${symbol}${Math.abs(delta).toFixed(2)} a month)`;
}

/**
 * Prices every declared VM in the session, refreshing what runs from the tenancy first.
 *
 * @param context - The session.
 * @param names - The declared VMs.
 * @param told - Prepends the price-list notice when this call read the price list.
 * @param model - Wraps the rows and current `pricesRead` timestamp into the model payload.
 * @returns The envelope.
 */
async function vmCostAll_run(
  context: VmTenancyContext,
  names: ReadonlyArray<string>,
  told: (text: string) => string,
  model: (rows: VmCostRow[]) => { /** Model kind. */ kind: string; /** Model data. */ data: { /** VM rows. */ vms: VmCostRow[]; /** When prices were read. */ pricesRead: string | null } },
): Promise<CommandEnvelope> {
  const { notes, at } = await vmStands_refresh(context);
  const lines: string[] = notes.map((note: string): string => chalk.yellow(note));
  const rows: VmCostRow[] = [];
  for (const each of names) {
    const kept = context.store.spec_read(each);
    if (kept === null || 'error' in kept) { lines.push(`${chalk.bold(each)}: ${chalk.yellow('its spec cannot be read')}`); continue; }
    const cost: VmCost | null = await cost_read(context, kept.spec);
    const runs: RunsCost = await runsCost_read(context, context.store.record_read(each) as VmRecord, kept.spec, at);
    const runsWords: string = runs === null ? chalk.gray('; what runs was not read') : `; runs ${runs.rate === null ? 'not priced' : cost_line(runs.rate)} ${chalk.gray(`(read from the tenancy ${runs.at.slice(11, 16)} UTC)`)}`;
    lines.push(`${chalk.bold(each)}: declared ${size_line(kept.spec)}: ${cost_line(cost)}${runsWords}`);
    rows.push({ name: each, declared: true, spec: kept.spec, cost, changes: [], before: null, runs });
  }
  return envelope_ok(told(`${lines.join('\n')}\n`), model(rows));
}

/**
 * `vm cost [<name> …]`: what a VM bills at list price, declaring nothing. The
 * words are `vm new`'s: on a declared VM the options given change its spec
 * for the answer and the difference is said; on a name not declared they are
 * the whole spec, `--net` not needed (the price is the session's region's).
 * Bare, every declared VM.
 *
 * @param context - The session.
 * @param name - The VM, or none for every one declared.
 * @param given - The options given, by flag; none without a name.
 * @returns The envelope.
 *
 * @example
 * ```ts
 * await vmCost_run(context, 'store', new Map([['--memory', '16']]));
 * ```
 */
export async function vmCost_run(context: VmTenancyContext, name: string | undefined, given: ReadonlyMap<string, string>): Promise<CommandEnvelope> {
  if (name === undefined && given.size > 0) return envelope_error('', undefined, `vm cost: ${[...given.keys()].join(', ')} without a VM: name the VM the options price (vm cost <name> --vcpu 4)\n`);
  // The price list is read once for the session; the answer that read it says so, and every later price is worked out from it.
  const readBefore: string | null = context.driver.pricesRead_get();
  const told = (text: string): string => readBefore === null && context.driver.pricesRead_get() !== null ? `${chalk.gray('read Oracle\'s price list and saved it for this session; later prices are worked out from it')}\n${text}` : text;
  const model = (rows: VmCostRow[]): { kind: string; data: { vms: VmCostRow[]; pricesRead: string | null } } => ({ kind: STRATUS_VM_COST_MODEL_KIND, data: { vms: rows, pricesRead: context.driver.pricesRead_get() } });
  if (name === undefined) {
    const names: string[] = context.store.names_list();
    if (names.length === 0) return envelope_ok('no VM declared: vm cost <name> --vcpu <n> --memory <GiB> --disk <GB> --data <GB> --os <os> prices one without declaring it\n');
    return vmCostAll_run(context, names, told, model);
  }
  const before = context.store.spec_read(name);
  const keptSpec: VmSpec | null = before !== null && 'spec' in before ? before.spec : null;
  const options: Map<string, string> = new Map(given);
  // The network only places a VM; its price is the session's region's.
  if (keptSpec === null && !options.has('--net')) options.set('--net', '-');
  const spec = vmSpec_read(options, keptSpec);
  if ('error' in spec) return envelope_error('', undefined, `vm cost: ${spec.error}\n`);
  const after: VmCost | null = await cost_read(context, spec.spec);
  const row = (changes: string[], was: VmCost | null): { kind: string; data: { vms: VmCostRow[]; pricesRead: string | null } } => model([{ name, declared: keptSpec !== null, spec: spec.spec, cost: after, changes, before: was }]);
  if (keptSpec === null) return envelope_ok(told(`${name} (not declared): ${size_line(spec.spec)}: ${cost_line(after)}\n`), row([], null));
  const changes: string[] = vmSpec_diff(keptSpec, spec.spec);
  if (changes.length === 0) return envelope_ok(told(`${name}: ${size_line(spec.spec)}: ${cost_line(after)}\n`), row([], null));
  const was: VmCost | null = await cost_read(context, keptSpec);
  const priced: string = was === null || after === null ? cost_line(after) : costChange_line(was, after);
  return envelope_ok(told(`${name}, ${changes.join(', ')}: ${priced}; nothing declared (vm new ${name} with the same options declares it)\n`), row(changes, was));
}
