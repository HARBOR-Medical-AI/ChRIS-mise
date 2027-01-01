/**
 * @file `vm`: the VMs a tenancy runs on its networks (docs/stratus.adoc, D16).
 *
 * `vm new <name> --net … --vcpu … --memory … --disk … --data … --os …`
 * declares a VM and builds nothing; on one already declared it compares,
 * saying `unchanged` or the change. `vm plan [<name>]` says its size, its
 * network and its cost. `vm build <name>` plans its data and its machine as
 * tasks, says the counts and the cost and asks, then applies the data, the
 * machine, and points the reserved address at it; a plan that replaces or removes what
 * exists is refused unless `--allow-alter`. `vm shell <name>` opens a session
 * on the network's bastion and prints the SSH line that reaches the VM.
 * On a VM that stands, `vm build` resizes in place (`vm/resize.ts`). A VM's
 * secrets are kept in the tenancy, of which this host's records are a cache
 * (`vm/keep.ts`).
 * `vm protect <name> on|off`: a VM is born protected, and teardown refuses
 * while it is. `vm teardown <name>` removes the machine and keeps the data,
 * its backups and the address; `--all` takes those too, asking for the name
 * typed back. A bare `vm` is `vm status`.
 *
 * Declared in one record (`vmCommand_make`): its line is parsed against the
 * grammar before anything here runs.
 *
 * @module
 */
import { command_declare, YES_OPTION, hostProcess_refusal, repl_confirm, repl_question, runner_get, sink_dataLine, sink_get, type CommandArguments, type CommandDeclaration, type CommandGrammar } from '@fnndsc/brasa/core';
import { envelope_error, envelope_ok, LINE_DECLINED_MODEL_KIND, taskState_isOver, STRATUS_VM_LIMITS_MODEL_KIND, STRATUS_VM_STATE_EVENT, STRATUS_VM_STATUS_MODEL_KIND, type CommandEnvelope, type VmState, type VmStatusRow, STRATUS_PROMPT_PURPOSES, STRATUS_VM_STEP_EVENT, type VmStepEvent, VM_NAME, vmStateWord_render } from '@fnndsc/menu';
import chalk from 'chalk';

import { job_runFollowed } from './build.js';
import { flags_map } from './declared.js';
import { cost_line, cost_read, costChange_words, vmCost_run } from './vmCost.js';
import { infraPlan_read, plan_count, planCounts_words, type BuildCall, type CloudBuilder, type InfraPlan, type PlanCounts } from '../cloud/builder.js';
import type { CloudShape } from '../cloud/driver.js';
import { KeepFault, keepFailure_describe } from '../cloud/keepFault.js';
import { STEPS_SOURCE } from '../cluster/steps.js';
import { lock_read, lock_where, lockKept_is } from '../kept/lock.js';
import { tasks_granted, tierRefusal_get } from '../tier.js';
import { cost_words, planFile_derive, VM_JOBS, vmApplyRun_make, vmNet_read, vmPlanRun_make, vmTeardownRun_make, type VmCost, type VmDeps, type VmPart } from '../vm/build.js';
import { vmsFound_read, vmTakeover_run, type FoundVm } from '../vm/found.js';
import { VM_HOST_JOB, vmHost_current, vmHost_owed, vmHostRun_make } from '../vm/host.js';
import { VM_KEYLESS, vmKey_held, vmKeyless_is, vmKept_read, vmKept_write, vmLock_adopt } from '../vm/keep.js';
import { shWord_write } from '../vm/quoting.js';
import type { VmRemote } from '../vm/remote.js';
import { sshArgs_build } from '../vm/remote.js';
import { VM_GROW_JOB, vmGrowRun_make, vmPlan_judge, type VmPlanJudged } from '../vm/resize.js';
import { vmPorts_open as vmPorts_openOf, vmLimits_derive, vmLimits_lines, vmSpec_dataLoss, vmSpec_diff, vmSpec_read, vmSsh_words, sshKeyFile_resolve, type VmSpec } from '../vm/spec.js';
import { CHRIS_PORTER_TAG, CHRIS_URL_TAG, type VmRecord, type VmStore } from '../vm/state.js';
import { vmCache_reconcile, vmStands_refresh, type VmTenancyContext } from '../vm/truth.js';

/** What `vm` reads from the session: the tenancy's, and how a VM is reached. */
export interface VmCommandContext extends VmTenancyContext {
  /** Reaches a VM over its bastion, for the filesystems a build grew; the network's bastion and `ssh` when absent. */
  readonly remote_open?: (name: string, call: BuildCall) => Promise<VmRemote>;
}

/** Why a VM's verb does not go on. */
interface VmRefusal {
  /** The refusal, in words. */
  readonly error: string;
}

/** A VM as read: its name, record and spec. */
interface VmRead {
  /** Its name. */
  readonly name: string;
  /** Its record. */
  readonly record: VmRecord;
  /** Its spec. */
  readonly spec: VmSpec;
}

/** A part's plan, as its counts. */
interface PartPlanned {
  /** What the plan creates, replaces, changes and destroys. */
  readonly counts: PlanCounts;
}

/** The disks a build grows. */
interface DisksGrown {
  /** The boot disk. */
  boot: boolean;
  /** The data volume. */
  data: boolean;
}

/** The line a build says when what is declared could not be kept in the tenancy first. */
interface BuildUnkept {
  /** The line; empty while it was kept. */
  line: string;
}

/** What the machine itself is owed by a build. */
interface BuildHost {
  /** Whether no machine stands yet. */
  readonly firstMachine: boolean;
  /** What the host step owes, in words. */
  readonly hostOwed: string[];
  /** What the question says when public SSH opens. */
  readonly sshOpens: string;
}

/** Each plan kept, with what it does to what stands. */
interface PlansJudged {
  /** Each part's judgement. */
  readonly judged: Array<[VmPart, VmPlanJudged]>;
}

/** The build's plans: each judged, the data's counts, the machine's (null while it waits on the data). */
interface BuildPlans extends PlansJudged {
  /** The data plan. */
  readonly data: PartPlanned;
  /** The machine plan, or null when it is planned once the data stands. */
  readonly machine: PartPlanned | null;
}

/** What a build answers in place of going on. */
interface BuildAnswer {
  /** The answer. */
  readonly answer: CommandEnvelope;
}

/** How long a shell session lasts: three hours, the bastion's longest. */
const SESSION_TTL_SECONDS: number = 10_800;

/**
 * A VM's jobs' inputs, or why there are none.
 *
 * @param context - The session.
 * @returns The deps.
 */
function deps_make(context: VmCommandContext): VmDeps | VmRefusal {
  if (context.builder === null) return { error: 'this cloud builds nothing yet' };
  return { store: context.store, nets: context.nets, builder: context.builder, driver: context.driver };
}

/**
 * Where a VM stands, in a word.
 *
 * @param record - Its state.
 * @returns `declared`, `data only`, `built` or `gone`.
 */
function vmState_word(record: VmRecord): VmState {
  if (record.built !== undefined) return 'built';
  if (record.gone !== undefined) return 'gone';
  if (record.dataOutputs !== undefined) return record.machineGone !== undefined ? 'data kept' : 'data only';
  return 'declared';
}

/**
 * A spec in a line.
 *
 * @param spec - The spec.
 * @returns `2 vCPU · 8 GiB · disk 50 GB · data 50 GB (daily backups) · ubuntu-26.04 · open 80,443 · on chrisproject-services`.
 */
function spec_line(spec: VmSpec): string {
  const backup: string = spec.dataBackup === 'daily' ? ' (daily backups)' : '';
  const ssh: string = spec.ssh === undefined ? '' : ` · public SSH ${vmSsh_words(spec.ssh)}`;
  return `${spec.vcpu} vCPU · ${spec.memory} GiB · disk ${spec.disk} GB · data ${spec.data} GB${backup} · ${spec.os} · open ${spec.open.length === 0 ? 'none' : spec.open.join(',')}${ssh} · on ${spec.net}`;
}

/**
 * A VM, read, by name or the only one.
 *
 * @param context - The session.
 * @param name - The VM; the only one when absent and there is one.
 * @param verb - The verb asking, for its refusals.
 * @returns Its name, record and spec, or why not.
 */
function vm_need(context: VmCommandContext, name: string | undefined, verb: string): VmRead | VmRefusal {
  const names: string[] = context.store.names_list();
  if (name === undefined) {
    if (names.length === 1) name = names[0] as string;
    else return { error: `vm ${verb}: name the VM (${names.length === 0 ? 'none declared: vm new <name> --net <network> …' : names.join(', ')})` };
  }
  const record: VmRecord | null = context.store.record_read(name);
  const read = context.store.spec_read(name);
  if (record === null || read === null) return { error: `vm ${verb}: ${name}: no such VM${names.length > 0 ? ` (${names.join(', ')})` : ''}` };
  if ('error' in read) return { error: `vm ${verb}: ${name}: spec.yaml: ${read.error}` };
  return { name, record, spec: read.spec };
}

/**
 * A VM, read, or taken over from the tenancy on this first act when the
 * tenancy runs it and this session keeps no record of it (built by another
 * session): its records read back from its stacks, born protected here.
 *
 * @param context - The session.
 * @param name - The VM; the only one kept when absent and there is one.
 * @param verb - The verb asking, for its refusals.
 * @returns Its name, record and spec, and the line saying it was taken over (empty when it was kept), or why not.
 */
async function vm_needOrTake(context: VmCommandContext, name: string | undefined, verb: string): Promise<(VmRead & { said: string }) | VmRefusal> {
  const need = vm_need(context, name, verb);
  if (!('error' in need)) return { ...need, said: '' };
  const region: string | null = context.region();
  if (name === undefined || region === null || context.store.record_read(name) !== null) return need;
  let took: Awaited<ReturnType<typeof vmTakeover_run>>;
  try {
    took = await vmTakeover_run({ store: context.store, nets: context.nets, driver: context.driver, builder: context.builder, region }, name);
  } catch (error: unknown) {
    return { error: `vm ${verb}: ${name}: the tenancy was not read (${error instanceof Error ? error.message : String(error)})` };
  }
  if ('absent' in took) return need;
  if ('error' in took) return { error: `vm ${verb}: ${took.error}` };
  const again = vm_need(context, name, verb);
  if ('error' in again) return again;
  return { ...again, said: chalk.gray(`${name}: read from the tenancy (another session built it and left no record here): its stacks${took.keyed ? ' and its vault secrets' : ''}; protected here until you unprotect it (vm protect ${name} off)\n`) };
}

/**
 * Whether what is declared of a VM is held by the tenancy: the vault keeps
 * this declaration, or it is no newer than the build, whose stacks hold it.
 *
 * @param record - Its record.
 * @returns True when every session reads the same declaration.
 */
function declaredKept_is(record: VmRecord): boolean {
  if (record.declared === undefined) return false;
  return record.keptDeclared === record.declared || (record.built !== undefined && record.declared <= record.built);
}

/**
 * Formats the `declared` line of a VM's status readout.
 *
 * @param record - The VM's record.
 * @param spec - Its spec, or null when it does not read.
 * @returns The declared line.
 */
function vmDeclared_line(record: VmRecord, spec: VmSpec | null): string {
  const where: string = record.declared === undefined ? ''
    : record.built !== undefined && record.declared <= record.built ? chalk.gray('  (as built, per the tenancy\'s stacks)')
    : declaredKept_is(record) ? chalk.gray('  (kept in the tenancy)') : chalk.yellow('  (declared on this host only)');
  return `  declared  ${spec === null ? chalk.red('spec.yaml cannot be read') : spec_line(spec)}${where}`;
}

/**
 * Formats the `runs` line of a VM's status readout from its tenancy readout.
 *
 * @param stands - What stands of the VM in the tenancy.
 * @returns The runs line.
 */
function vmStands_line(stands: NonNullable<VmRecord['stands']>): string {
  const size_say = (value: number | null, unit: string): string => (value === null ? '?' : `${value}${unit}`);
  const word_say = (value: string | null | undefined): string => value ?? '?';
  const ports: string = stands.open === undefined || stands.open === null ? '?' : stands.open.length === 0 ? 'none' : stands.open.join(',');
  return `  runs      ${size_say(stands.vcpu, ' vCPU')} · ${size_say(stands.memory, ' GiB')} · disk ${size_say(stands.disk, ' GB')} · data ${size_say(stands.data, ' GB')} · open ${ports} · backups ${word_say(stands.backup)} · ${word_say(stands.os)}${chalk.gray(`  (read from the tenancy ${stands.at.slice(11, 16)} UTC)`)}`;
}

/**
 * Formats the trailing history and provenance notes of a VM's status readout.
 *
 * @param store - The VMs.
 * @param record - The VM's record.
 * @returns The trailing lines.
 */
function vmNotes_lines(store: VmStore, record: VmRecord): string[] {
  const lines: string[] = [];
  if (record.image !== undefined) lines.push(chalk.gray(`  image    ${record.image} (pinned)`));
  if (record.built !== undefined) lines.push(chalk.gray(`  built ${record.built}`));
  if (record.takenFrom !== undefined) lines.push(chalk.gray(`  read from the tenancy ${record.takenFrom}`) + (vmKey_held(store, record.name) ? '' : chalk.yellow(`: ${VM_KEYLESS}`)));
  if (record.machineGone !== undefined && record.built === undefined) lines.push(chalk.gray(`  machine torn down ${record.machineGone}: vm build ${record.name} rebuilds it on the kept data`));
  if (record.gone !== undefined) lines.push(chalk.gray(`  torn down ${record.gone}: vm build ${record.name} builds it again, empty`));
  return lines;
}

/**
 * One kept VM's lines, as `vm status` shows it, from its records alone.
 *
 * @param store - The VMs.
 * @param record - Its state.
 * @param spec - Its spec, or null when it does not read.
 * @returns The lines.
 *
 * @example
 * ```ts
 * const lines: string[] = vmStatus_lines(vms, record, spec); // ['store  RUNNING  protected …', '  declared  2 vCPU · …']
 * ```
 */
export function vmStatus_lines(store: VmStore, record: VmRecord, spec: VmSpec | null): string[] {
  const state: VmState = vmState_word(record);
  const state_tone = state === 'built' ? chalk.cyan : state === 'gone' ? chalk.gray : chalk.yellow;
  const guard: string = `${record.protected === true ? chalk.gray('  protected') : chalk.yellow('  unprotected')} ${chalk.gray(lock_where(record, false))}`;
  // What runs, read from the tenancy, beside what is declared: the two are said apart, never one for the other.
  // The state in ARGUS's words (RUNNING, TORN DOWN); the model keeps its keys.
  const lines: string[] = [`${chalk.bold(record.name)}  ${state_tone(vmStateWord_render(state))}${guard}  ${record.region}`, vmDeclared_line(record, spec)];
  if (record.stands !== undefined) lines.push(vmStands_line(record.stands));
  if (record.dataOutputs !== undefined) lines.push(`  address  ${record.dataOutputs['public_ip'] ?? '?'}${record.built === undefined ? chalk.gray(' (reserved, kept)') : ''}`);
  if (record.machineOutputs !== undefined) lines.push(`  inside   ${record.machineOutputs['private_ip'] ?? '?'}, instance ${record.machineOutputs['instance_id'] ?? '?'}`);
  if (record.dataOutputs?.['volume_id'] !== undefined) lines.push(`  data     ${record.dataOutputs['volume_id']}`);
  lines.push(...vmNotes_lines(store, record));
  return lines;
}

/**
 * The act in flight on a VM, as the session's tasks hold it: a build's plan or
 * apply, its disks grown, its teardown.
 *
 * @param name - The VM.
 * @returns The task and what it does and since when, or null when none runs.
 */
function vmRunning_find(name: string): { job: string; what: string; since: string } | null {
  const runner = runner_get();
  if (runner === null) return null;
  const ids: Array<[string, string]> = [[VM_JOBS.plan(name, 'data'), 'building'], [VM_JOBS.plan(name, 'machine'), 'building'], [VM_JOBS.apply(name, 'data'), 'building'], [VM_JOBS.apply(name, 'machine'), 'building'], [VM_GROW_JOB(name), 'growing its disks'], [VM_HOST_JOB(name), 'setting it up'], [VM_JOBS.teardown(name), 'tearing down']];
  for (const job of runner.jobs_list(STEPS_SOURCE)) {
    if (taskState_isOver(job.state)) continue;
    const hit = ids.find(([id]): boolean => id === job.id);
    if (hit !== undefined) return { job: job.id, what: hit[1], since: job.started };
  }
  return null;
}

/**
 * Converts a VM's deployed ChRIS record into the `VmStatusRow['chris']` field.
 *
 * @param chris - The deployed ChRIS record, if any.
 * @returns The model row's `chris` summary, or null.
 */
function vmChrisRow_make(chris: VmRecord['chris']): VmStatusRow['chris'] {
  if (chris === undefined) return null;
  return { profile: chris.profile, compute: chris.compute, host: chris.host, url: chris.url, porter: chris.porter ?? null };
}

/**
 * Converts a VM's teardown record into the `VmStatusRow['teardown']` field.
 *
 * @param teardown - The teardown record, if any.
 * @returns The model row's `teardown` summary, or null.
 */
function vmTeardownRow_make(teardown: VmRecord['teardown']): VmStatusRow['teardown'] {
  const steps = teardown?.steps ?? {};
  if (teardown === undefined) return null;
  return {
    started: teardown.started,
    steps: ['machine', 'data'].map((part: string) => ({ name: part, state: steps[part]?.state ?? 'not done', started: steps[part]?.started ?? null, ended: steps[part]?.ended ?? null, note: steps[part]?.note ?? null })),
  };
}

/**
 * A kept VM as a row of the model `vm status` answers, and the VM state event carries.
 *
 * @param context - The session.
 * @param name - The VM, kept here.
 * @returns The row.
 */
function vmRowKept_make(context: VmCommandContext, name: string): VmStatusRow {
  const record: VmRecord = context.store.record_read(name) as VmRecord;
  const read = context.store.spec_read(name);
  const dataOutputs: Readonly<Record<string, string>> = record.dataOutputs ?? {};
  const machineOutputs: Readonly<Record<string, string>> = record.machineOutputs ?? {};
  return {
    name,
    state: vmState_word(record),
    // What a teardown keeps by its own default is kept on purpose: a VM with only that left is history.
    retired: vmState_word(record) === 'gone' || vmState_word(record) === 'data kept',
    region: record.region,
    spec: read !== null && 'spec' in read ? read.spec : null,
    address: dataOutputs['public_ip'] ?? null,
    inside: machineOutputs['private_ip'] ?? null,
    protected: record.protected === true,
    lock: { at: lock_read(record, false).at, kept: lockKept_is(record, false) },
    built: record.built ?? null,
    chris: vmChrisRow_make(record.chris),
    takenFrom: record.takenFrom ?? null,
    keyless: vmKeyless_is(context.store, record),
    stands: record.stands ?? null,
    declared: record.declared ?? null,
    declaredKept: declaredKept_is(record),
    instance: machineOutputs['instance_id'] ?? null,
    host: record.host ?? null,
    running: vmRunning_find(name),
    teardown: vmTeardownRow_make(record.teardown),
  };
}

/**
 * Formats the instance detail lines of a tenancy-found VM.
 *
 * @param instance - The running instance.
 * @returns Its status lines.
 */
function vmFoundInstance_lines(instance: NonNullable<FoundVm['instance']>): string[] {
  const size: string = instance.vcpus !== undefined ? ` · ${instance.vcpus} vCPU${instance.memoryGib !== undefined ? ` · ${instance.memoryGib} GiB` : ''}` : '';
  const lines: string[] = [`  ${instance.shape}${size} · ${instance.zone}`];
  const [inside, ...outside] = instance.ips;
  if (outside.length > 0) lines.push(`  address  ${outside.join(', ')}`);
  if (inside !== undefined) lines.push(`  inside   ${inside}, instance ${instance.id}`);
  if (instance.tags[CHRIS_URL_TAG] !== undefined) {
    const porterPart: string = instance.tags[CHRIS_PORTER_TAG] !== undefined ? `, porter ${instance.tags[CHRIS_PORTER_TAG]}` : '';
    lines.push(`  chris    ${instance.tags[CHRIS_URL_TAG]}${porterPart}`);
  }
  return lines;
}

/**
 * A VM the tenancy runs that this session keeps no record of, in lines.
 *
 * @param found - What the cloud says of it.
 * @returns The lines.
 */
function vmFound_lines(found: FoundVm): string[] {
  const instance = found.instance;
  const state: string = instance === null ? 'data only' : instance.state;
  const provenance: string = found.tagged ? 'built by stratus, no record in this session' : 'made outside stratus';
  const detail: string[] = instance === null ? [chalk.gray('  its machine is gone; its data stack remains')] : vmFoundInstance_lines(instance);
  return [`${chalk.bold(found.name)}  ${chalk.magenta('found')} ${state}  ${chalk.gray(provenance)}`, ...detail];
}

/**
 * Builds the `found` detail object for a tenancy-only VM row in `vm status`.
 *
 * @param seen - The VM found in the tenancy.
 * @returns The `found` field of `VmStatusRow`.
 */
function vmFoundDetail_make(seen: FoundVm): NonNullable<VmStatusRow['found']> {
  const instance = seen.instance;
  if (instance === null) return { state: 'data only', instanceId: null, shape: null, vcpus: null, memoryGib: null, tagged: seen.tagged, chris: null };
  const url: string | undefined = instance.tags[CHRIS_URL_TAG];
  const chris = url !== undefined ? { url, porter: instance.tags[CHRIS_PORTER_TAG] ?? null } : null;
  return { state: instance.state, instanceId: instance.id, shape: instance.shape, vcpus: instance.vcpus ?? null, memoryGib: instance.memoryGib ?? null, tagged: seen.tagged, chris };
}

/**
 * Builds a `VmStatusRow` for a VM found in the tenancy and not kept on this host.
 *
 * @param seen - The VM found in the tenancy.
 * @param fallbackRegion - The session's region, when the VM has no instance.
 * @returns The model row.
 */
function vmRowFound_make(seen: FoundVm, fallbackRegion: string | null): VmStatusRow {
  const instance = seen.instance;
  const [inside, ...outside] = instance?.ips ?? [];
  // Found, it stands protected: acting on it takes it over born protected, and the lock is lifted as its own line.
  return {
    name: seen.name, state: 'found', region: instance?.region ?? fallbackRegion ?? '', spec: null,
    address: outside[0] ?? null, inside: inside ?? null, protected: true, built: null, chris: null, found: vmFoundDetail_make(seen),
  };
}

/**
 * `vm status [<name>…]`: every VM the tenancy runs. The tenancy is the truth
 * about what runs (docs/stratus.adoc, D16), and this host's records a cache
 * of it, brought in line on each listing: a VM stratus built is listed with
 * its records whichever session built it; one made outside stratus is listed
 * as found, from the cloud alone.
 *
 * @param context - The session.
 * @param names - The VMs asked about; every one when none.
 * @returns The envelope.
 */
async function vmStatus_run(context: VmCommandContext, names: ReadonlyArray<string>): Promise<CommandEnvelope> {
  const region: string | null = context.region();
  const notes: string[] = [];
  let found: FoundVm[] = [];
  let unsearched: string | null = region === null ? 'not connected' : null;
  if (region !== null) {
    let tenancy: FoundVm[] | null = null;
    try {
      tenancy = await vmsFound_read(context.driver, region);
    } catch (error: unknown) {
      unsearched = error instanceof Error ? error.message : String(error);
    }
    if (tenancy !== null) {
      const reconciled = await vmCache_reconcile(context, region, tenancy);
      found = reconciled.found;
      notes.push(...reconciled.notes);
    }
  }
  const kept: string[] = context.store.names_list();
  const unsearchedLine: string = (unsearched === null ? '' : `${chalk.yellow(`the tenancy was not searched for VMs (${unsearched}): only those this host keeps are listed`)}\n`)
    + notes.map((note: string): string => `${chalk.yellow(note)}\n`).join('');
  const all: string[] = [...kept, ...found.map((vm: FoundVm): string => vm.name)];
  if (all.length === 0) return envelope_ok(`${unsearchedLine}no VMs${unsearched === null ? ' here or in the tenancy' : ''}: vm new <name> --net <network> --vcpu … declares one\n`, { kind: STRATUS_VM_STATUS_MODEL_KIND, data: { vms: [] } });
  const missing: string[] = names.filter((name: string): boolean => !all.includes(name));
  if (missing.length > 0) return envelope_error('', undefined, `vm: ${missing.join(', ')}: no such VM (${all.join(', ')})\n`);
  const shown: string[] = names.length === 0 ? all : [...names];
  const foundBy: Map<string, FoundVm> = new Map(found.map((vm: FoundVm): [string, FoundVm] => [vm.name, vm]));
  const blocks: string[] = shown.map((name: string): string => {
    const seen: FoundVm | undefined = foundBy.get(name);
    if (seen !== undefined) return vmFound_lines(seen).join('\n');
    const read = context.store.spec_read(name);
    return vmStatus_lines(context.store, context.store.record_read(name) as VmRecord, read !== null && 'spec' in read ? read.spec : null).join('\n');
  });
  // The same rows as a model, for a surface's tile (docs/stratus.adoc, D17): a kept VM from its records, a found one from the cloud.
  const rows: VmStatusRow[] = shown.map((name: string): VmStatusRow => {
    const seen: FoundVm | undefined = foundBy.get(name);
    return seen !== undefined ? vmRowFound_make(seen, region) : vmRowKept_make(context, name);
  });
  return envelope_ok(`${unsearchedLine}${blocks.join('\n\n')}\n`, { kind: STRATUS_VM_STATUS_MODEL_KIND, data: { vms: rows } });
}

/**
 * Checks that a newly declared VM does not collide with a VM already running
 * in the tenancy that is not kept on this host.
 *
 * @param context - The session.
 * @param name - The VM.
 * @param region - The session's region.
 * @returns Null when the declaration may proceed, or the refusal envelope.
 */
async function vmNewTenancy_guard(context: VmCommandContext, name: string, region: string): Promise<CommandEnvelope | null> {
  // A name the tenancy already runs, kept by no record here (built by another session, or made outside stratus), is
  // refused: declaring it here would build a second machine beside the first, under the same tag.
  let running: FoundVm | undefined;
  try {
    running = (await vmsFound_read(context.driver, region)).find((vm: FoundVm): boolean => vm.name === name);
  } catch (error: unknown) {
    return envelope_error('', undefined, `vm new: ${name}: could not search the tenancy (${error instanceof Error ? error.message : String(error)}); refused, since a VM by that name may already exist\n`);
  }
  if (running === undefined) return null;
  const origin: string = running.tagged ? 'built by another stratus session' : 'made outside stratus';
  return envelope_error('', undefined, `vm new: ${name}: Operation not permitted: the tenancy already runs a VM by that name (${origin}); this session has no record of it, so you can read it (vm ${name}) but not build over it\n`);
}

/**
 * Formats the closing envelope after `vm new` writes a declaration.
 *
 * @param name - The VM.
 * @param kept - Its record before the declaration, or null.
 * @param keptSpec - Its previous spec, or null.
 * @param nextSpec - Its new spec.
 * @param targetRegion - The region it is declared in.
 * @param changes - The spec diff phrases.
 * @param where - The keeping status line.
 * @returns The envelope.
 */
function vmNew_reply(name: string, kept: VmRecord | null, keptSpec: VmSpec | null, nextSpec: VmSpec, targetRegion: string, changes: ReadonlyArray<string>, where: string): CommandEnvelope {
  if (kept === null || keptSpec === null) return envelope_ok(`${name}: declared, ${spec_line(nextSpec)}, in ${targetRegion}; protected; vm build ${name} builds it\n${where}`);
  const lost: string[] = kept.dataOutputs !== undefined ? vmSpec_dataLoss(keptSpec, nextSpec) : [];
  const note: string = lost.length > 0 ? chalk.red(`; the build refuses this unless --allow-alter: it makes a new, empty data volume (${lost.join('; ')})`) : kept.built !== undefined ? chalk.gray(`; already built: vm build ${name} plans the change and asks first`) : '';
  return envelope_ok(`${name}: ${changes.join(', ')}${note}\n${where}`);
}

/**
 * Resolves the SSH key file and parses the VM spec for `vm new`.
 *
 * @param context - The session.
 * @param name - The VM.
 * @param options - Its options given, by flag.
 * @returns The previous spec and the new spec, or the refusal envelope.
 */
function vmNewSpec_read(context: VmCommandContext, name: string, options: ReadonlyMap<string, string>): { /** Previous spec. */ keptSpec: VmSpec | null; /** Parsed spec. */ spec: VmSpec } | { /** Refusal envelope. */ envelope: CommandEnvelope } {
  const flags: Map<string, string> = new Map(options);
  // A key file is read here, once: the declaration keeps the public key itself, so a rebuild needs no file.
  const keyRead: string | null = sshKeyFile_resolve(flags);
  if (keyRead !== null) return { envelope: envelope_error('', undefined, `vm new: ${keyRead}\n`) };
  if (!VM_NAME.test(name)) return { envelope: envelope_error('', undefined, `vm new: ${name}: a VM's name is a hostname: lower-case letters, digits and hyphens, starting with a letter, at most 32\n`) };
  const before = context.store.spec_read(name);
  const keptSpec: VmSpec | null = before !== null && 'spec' in before ? before.spec : null;
  const spec = vmSpec_read(flags, keptSpec);
  if ('error' in spec) return { envelope: envelope_error('', undefined, `vm new: ${spec.error}\n`) };
  return { keptSpec, spec: spec.spec };
}

/**
 * `vm new <name> …`: declares; on one declared, compares.
 *
 * @param context - The session.
 * @param name - The VM.
 * @param options - Its options given, by flag (`--vcpu` → `2`).
 * @returns The envelope.
 */
async function vmNew_run(context: VmCommandContext, name: string, options: ReadonlyMap<string, string>): Promise<CommandEnvelope> {
  const parsed = vmNewSpec_read(context, name, options);
  if ('envelope' in parsed) return parsed.envelope;
  const { keptSpec, spec } = parsed;
  const region: string | null = context.region();
  const kept: VmRecord | null = context.store.record_read(name);
  if (kept === null) {
    const guarded: CommandEnvelope | null = region === null
      ? envelope_error('', undefined, 'vm new: not connected: a VM is built in the session\'s region\n')
      : await vmNewTenancy_guard(context, name, region);
    if (guarded !== null) return guarded;
  }
  const changes: string[] = keptSpec !== null ? vmSpec_diff(keptSpec, spec) : [];
  if (kept !== null && keptSpec !== null && changes.length === 0) return envelope_ok(`${name}: unchanged\n${tasks_granted() ? await declaration_keep(context, name) : ''}`);
  const targetRegion: string = kept?.region ?? (region as string);
  context.store.declare(name, spec, targetRegion);
  const where: string = await declaration_keep(context, name);
  return vmNew_reply(name, kept, keptSpec, spec, targetRegion, changes, where);
}

/**
 * Keeps a declaration in the tenancy from a MANAGE session, so every session
 * and host reads it (the operator, 2026-11-04); a session below the tasks
 * tier changes nothing outside its host, so there it stays on this host and
 * the line says so.
 *
 * @param context - The session.
 * @param name - The VM just declared.
 * @returns A line saying where the declaration is kept.
 */
async function declaration_keep(context: VmCommandContext, name: string): Promise<string> {
  const region: string = context.store.record_read(name)?.region ?? context.region() ?? '';
  if (!tasks_granted() || context.builder?.keep_write === undefined) {
    return `${chalk.yellow(`kept on this host only; to keep it in the tenancy, run vm new again or vm build ${name} in a session with the tasks tier`)}\n`;
  }
  try {
    await vmKept_write(context.builder, context.store, name, region, { log: (): void => undefined, signal: new AbortController().signal });
    return `${chalk.gray('saved in the tenancy, so every session sees this declaration')}\n`;
  } catch (error: unknown) {
    return `${chalk.yellow(`kept on this host only; saving it to the tenancy failed (${error instanceof Error ? error.message : String(error)}); vm build ${name} saves it there first`)}\n`;
  }
}

/**
 * `vm limits`: what the shape VMs are built from sells, in the spec's words,
 * so a slider's ends and steps come from the cloud and never from a page.
 *
 * @param context - The session.
 * @returns The envelope.
 */
async function vmLimits_run(context: VmCommandContext): Promise<CommandEnvelope> {
  const region: string | null = context.region();
  if (region === null) return envelope_error('', undefined, 'vm limits: not connected: limits are read for the session\'s region\n');
  const shapeName: string | undefined = context.builder?.vmShape;
  if (shapeName === undefined) return envelope_error('', undefined, 'vm limits: this cloud builds no VMs yet\n');
  let shapes: CloudShape[];
  try {
    shapes = await context.driver.shapes_list(region);
  } catch (error: unknown) {
    return envelope_error('', undefined, `vm limits: asking ${region} for its shapes: ${error instanceof Error ? error.message : String(error)}\n`);
  }
  const shape: CloudShape | undefined = shapes.find((each: CloudShape): boolean => each.name === shapeName);
  if (shape === undefined) return envelope_error('', undefined, `vm limits: ${region} does not offer ${shapeName}\n`);
  const limits = vmLimits_derive(shape);
  return envelope_ok(`${vmLimits_lines(limits).join('\n')}\n`, { kind: STRATUS_VM_LIMITS_MODEL_KIND, data: limits });
}

/**
 * `vm plan [<name>]`.
 *
 * @param context - The session.
 * @param named - The VM, or none for the only one.
 * @returns The envelope.
 */
async function vmPlan_run(context: VmCommandContext, named: string | undefined): Promise<CommandEnvelope> {
  const need = await vm_needOrTake(context, named, 'plan');
  if ('error' in need) return envelope_error('', undefined, `${need.error}\n`);
  if (vmKeyless_is(context.store, need.record)) return envelope_error(need.said, undefined, `vm plan: ${need.name}: ${VM_KEYLESS}\n`);
  const { record, spec } = need;
  const lines: string[] = vmStatus_lines(context.store, record, spec);
  lines.push(`cost  ${cost_line(await cost_read(context, spec))}`);
  try {
    vmNet_read(context.nets, spec);
    lines.push(chalk.gray(`net   ${spec.net} is built`));
  } catch (error: unknown) {
    lines.push(chalk.yellow(`net   ${error instanceof Error ? error.message : String(error)}`));
  }
  return envelope_ok(`${lines.join('\n')}\n`);
}

/**
 * A part's plan kept, and its counts.
 *
 * @param context - The session.
 * @param name - The VM.
 * @param part - Which stack.
 * @returns The plan and counts, or null when none is kept.
 */
function planKept_read(context: VmCommandContext, name: string, part: VmPart): { plan: InfraPlan; counts: PlanCounts } | null {
  const text: string | null = context.store.file_read(name, planFile_derive(part));
  if (text === null) return null;
  const plan: InfraPlan = infraPlan_read(text, `${name}: ${planFile_derive(part)}`);
  return { plan, counts: plan_count(plan) };
}

/**
 * How many changes a plan makes.
 *
 * @param counts - Its counts.
 * @returns The total, drift aside.
 */
function counts_total(counts: PlanCounts): number {
  return counts.create + counts.replace + counts.change + counts.destroy;
}

/**
 * Runs one step of a VM's build as a task and follows it, saying so as an
 * event at its start and at its end: a surface drawing the build reads what
 * happened, never the lines the task prints.
 *
 * @param vm - The VM.
 * @param step - Which step.
 * @param id - The task's id in the build steps' source.
 * @param label - What the task is called.
 * @param run - Its work.
 * @param said - What the step has to say once done, read after it ends; absent for none.
 * @returns The task's record at the end, or why it did not start or end.
 */
async function step_runFollowed(vm: string, step: VmStepEvent['step'], id: string, label: string, run: Parameters<typeof job_runFollowed>[2], said?: () => string | undefined): ReturnType<typeof job_runFollowed> {
  const step_tell = (state: VmStepEvent['state'], words?: string): void => {
    const event: VmStepEvent = { vm, step, state, ...(words === undefined ? {} : { said: words }) };
    sink_get().event_write?.(STRATUS_VM_STEP_EVENT, event);
  };
  step_tell('begun');
  const ran = await job_runFollowed(id, label, run);
  if ('error' in ran) step_tell('failed');
  else step_tell('done', said?.());
  return ran;
}

/**
 * Plans a part as a task.
 *
 * @param name - The VM.
 * @param part - Which stack.
 * @param deps - What it runs over.
 * @param context - The session.
 * @returns The counts, or why not.
 */
async function part_plan(name: string, part: VmPart, deps: VmDeps, context: VmCommandContext): Promise<PartPlanned | VmRefusal> {
  // The plan's counts are the step's own word at its end, read from what it kept.
  const counts_word = (): string | undefined => { const made = planKept_read(context, name, part); return made === null ? undefined : `${part} plan: ${planCounts_words(made.counts)}`; };
  const ran = await step_runFollowed(name, `plan-${part}`, VM_JOBS.plan(name, part), `plan ${name} ${part}`, vmPlanRun_make(name, part, deps), counts_word);
  if ('error' in ran) return ran;
  const kept = planKept_read(context, name, part);
  if (kept === null) return { error: `${name}: the ${part} plan left nothing to read` };
  return { counts: kept.counts };
}

/**
 * Grows the filesystems on the disks a build grew, as a task
 * (/proc/steps/vm-<name>-grow), then says the VM. Owed on the record until
 * it succeeds, so a build replayed after a failure grows them.
 *
 * @param context - The session.
 * @param deps - What it runs over.
 * @param name - The VM.
 * @param grow - Which disks grew.
 * @param said - What to say before the VM.
 * @returns The envelope.
 */
async function grow_run(context: VmCommandContext, deps: VmDeps, name: string, grow: DisksGrown | undefined, said: string, spec?: VmSpec): Promise<CommandEnvelope> {
  if (grow !== undefined) {
    const ran = await step_runFollowed(name, 'grow', VM_GROW_JOB(name), `grow ${name}`, vmGrowRun_make(name, grow, deps, context.remote_open));
    if ('error' in ran) return envelope_error(said, undefined, `vm build: ${name}: the disks grew but their filesystems did not: ${ran.error} (vm build ${name} tries again)\n`);
    context.store.record_update(name, (current: VmRecord): void => { delete current.growOwed; });
  }
  // The machine itself last: its firewall and public SSH, set over the bastion once the stacks stand.
  const record: VmRecord | null = context.store.record_read(name);
  if (spec !== undefined && record !== null && record.built !== undefined && vmHost_owed(record, spec).length > 0) {
    const ran = await step_runFollowed(name, 'host', VM_HOST_JOB(name), `set up ${name}`, vmHostRun_make(name, spec, deps, context.remote_open));
    if ('error' in ran) return envelope_error(said, undefined, `vm build: ${name}: built, but setting up the machine failed: ${ran.error} (vm build ${name} tries again)\n`);
  }
  // The receipt is what runs, read again from the tenancy after the act, never the read from before it.
  await vmStands_refresh(context);
  const read = context.store.spec_read(name);
  return envelope_ok(`${said}${vmStatus_lines(context.store, context.store.record_read(name) as VmRecord, read !== null && 'spec' in read ? read.spec : null).join('\n')}\n`);
}

/**
 * `vm build <name> [--allow-alter]`: plans the data (and the machine, when the
 * data stands) as tasks, asks with the cost, applies the data, then the machine.
 *
 * @param context - The session.
 * @param args - The words after `build`.
 * @returns The envelope.
 */
/**
 * Marks a VM built to the spec declared: its build line reads done until the
 * next declare, and a later declare says what a build would change from it.
 *
 * @param context - The session.
 * @param name - The VM.
 * @param spec - The spec the tenancy now matches.
 */
function built_mark(context: VmCommandContext, name: string, spec: VmSpec): void {
  context.store.record_update(name, (current: VmRecord): void => { current.built = new Date().toISOString(); current.builtSpec = spec; });
}

/**
 * `vm build [<name>] [--allow-alter]`.
 *
 * @param context - The session.
 * @param named - The VM, or none for the only one.
 * @param allowAlter - A plan that replaces or removes what exists may go on.
 * @returns The envelope.
 */
async function vmBuild_run(context: VmCommandContext, named: string | undefined, allowAlter: boolean): Promise<CommandEnvelope> {
  const unkept: BuildUnkept = { line: '' };
  const built: CommandEnvelope = await vmBuild_plan(context, named, allowAlter, unkept);
  // A keep that failed is said on the build's own output, whatever the build then answered.
  return unkept.line === '' ? built : { ...built, rendered: `${unkept.line}${built.rendered ?? ''}` };
}

/**
 * Keeps what is declared in the tenancy before anything is planned (the
 * operator, 2026-11-04); a newer declaration the vault keeps, declared from
 * another session or host, is taken first, so the build plans what was last
 * declared. Not kept, the build goes on and says so.
 *
 * @param context - The session's stores and cloud, read for the keep inside its guard: one that throws is a keep that failed.
 * @param need - The VM, as read.
 * @param unkept - Given the line to say when the declaration could not be kept.
 */
async function buildDeclaration_keep(context: VmCommandContext, need: Pick<VmRead, 'name' | 'record'>, unkept: BuildUnkept): Promise<void> {
  try {
    // The caller saw the cloud keeps (its keep_write); the builder and the store are read again here, as the keep reads them.
    await vmKept_write(context.builder as CloudBuilder, context.store, need.name, need.record.region, { log: (): void => undefined, signal: new AbortController().signal });
  } catch (error: unknown) {
    // Not kept now: the machine's apply keeps it again. The build goes on,
    // and says so. The reason is never the error's own message, which may
    // quote what was kept: only words composed for showing, or a status.
    unkept.line = `${chalk.yellow(`vm build ${need.name}: the declaration could not be saved to the tenancy first (${keepFailure_describe(error)}); the machine's apply tries again`)}\n`;
  }
}

/**
 * What the machine itself is owed before the build changes its spec built:
 * a machine no host step has set up keeps what its first boot left, noted now.
 *
 * @param context - The session's stores.
 * @param name - The VM.
 * @param spec - The spec the build builds.
 * @returns Whether no machine stands yet, what the host step owes, and the words public SSH opening says.
 */
function buildHost_owed(context: VmCommandContext, name: string, spec: VmSpec): BuildHost {
  const before: VmRecord | null = context.store.record_read(name);
  if (before !== null && before.built !== undefined && before.host === undefined) context.store.record_update(name, (current: VmRecord): void => { current.host = vmHost_current(before, spec); });
  const firstMachine: boolean = before?.built === undefined;
  const hostOwed: string[] = before === null || firstMachine ? (spec.ssh?.on === true ? vmHost_owed({ ...before, built: 'now' } as VmRecord, spec).filter((word: string): boolean => word.startsWith('public SSH')) : []) : vmHost_owed(context.store.record_read(name) as VmRecord, spec);
  const sshOpens: string = spec.ssh?.on === true && hostOwed.some((word: string): boolean => /^public SSH (opened|moved)/.test(word)) ? ` SSH answers the internet on port ${spec.ssh.port}: only ${spec.ssh.user}'s key gets in, and ${spec.ssh.user} has sudo.` : '';
  return { firstMachine, hostOwed, sshOpens };
}

/**
 * The build when both plans read nothing to do: the plans dropped, the VM
 * marked built to its spec, and what the machine itself is owed asked and done.
 *
 * @param context - The session.
 * @param deps - What the steps run over.
 * @param name - The VM.
 * @param spec - The spec the tenancy matches.
 * @param owed - The disks a build grew and left ungrown, if any.
 * @param host - What the host step owes, and the words public SSH opening says.
 * @returns What happened.
 */
async function buildNothing_answer(context: VmCommandContext, deps: VmDeps, name: string, spec: VmSpec, owed: VmRecord['growOwed'], host: Pick<BuildHost, 'hostOwed' | 'sshOpens'>): Promise<CommandEnvelope> {
  const { hostOwed, sshOpens } = host;
  context.store.file_remove(name, planFile_derive('data'));
  context.store.file_remove(name, planFile_derive('machine'));
  // The tenancy matches the spec declared: the build is done for it, so its line stops reading changed.
  if (context.store.record_read(name)?.built !== undefined) built_mark(context, name, spec);
  if (hostOwed.length > 0) {
    const yes: boolean = await repl_confirm(`vm build ${name}: ${hostOwed.join('; ')}.${sshOpens} Nothing bills. A NO changes nothing on the machine. Continue? [y/N]`, { purpose: STRATUS_PROMPT_PURPOSES.vmBuildHost, subject: { vm: name } });
    if (!yes) return envelope_ok(`${chalk.gray(`stopped before setting the machine up; nothing changed on it (vm build ${name} asks again)`)}\n`, { kind: LINE_DECLINED_MODEL_KIND, data: { line: 'build' } });
  }
  if (owed !== undefined || hostOwed.length > 0) return await grow_run(context, deps, name, owed, owed !== undefined ? `${name}: the plan has nothing to do; growing the filesystems an earlier build did not grow\n` : '', spec);
  return envelope_ok(`${name}: built; the plan has nothing to do\n`);
}

/**
 * What each plan kept does to what stands: a size changed in place, a port,
 * the backups; anything else is refused unless asked.
 *
 * @param context - The session's stores.
 * @param name - The VM.
 * @param allowAlter - Whether a plan that alters what stands may go on.
 * @returns Each plan's judgement, or the refusal.
 */
function buildPlans_judge(context: VmCommandContext, name: string, allowAlter: boolean): PlansJudged | BuildAnswer {
  const judged: Array<[VmPart, VmPlanJudged]> = (['data', 'machine'] as VmPart[])
    .map((part: VmPart): [VmPart, VmPlanJudged | null] => { const kept = planKept_read(context, name, part); return [part, kept === null ? null : vmPlan_judge(kept.plan)]; })
    .filter((entry): entry is [VmPart, VmPlanJudged] => entry[1] !== null);
  for (const [part, judge] of judged) {
    if (judge.refused.length > 0 && !allowAlter) return { answer: envelope_error('', undefined, `vm build: ${name}: the ${part} plan ${judge.refused.join('; ')}: refused unless vm build ${name} --allow-alter\n`) };
  }
  return { judged };
}

/** What the build's question says, and what a NO leaves. */
interface BuildQuestion {
  /** The disks the plans grow. */
  readonly grow: DisksGrown;
  readonly what: string;
  readonly warning: string;
  readonly growing: string;
  /** What was made, free, to plan it. */
  readonly made: string[];
  readonly already: string;
  /** The VM's record, whose stands is what runs. */
  readonly record: VmRecord | null;
  /** Whether a declaration since the build is written already. */
  readonly declaredSince: boolean;
}

/**
 * Formats the distinct change phrases across judged VM plans, naming the port
 * list before and after when a security group port opens or closes.
 *
 * @param nowOpen - The ports currently open on the standing VM, if known.
 * @param spec - The target VM spec.
 * @param judged - Each part's plan judgement.
 * @returns The deduplicated change phrases.
 */
function buildChanged_words(nowOpen: ReadonlyArray<number> | null | undefined, spec: VmSpec, judged: ReadonlyArray<[VmPart, VmPlanJudged]>): string[] {
  const ports_word = (list: ReadonlyArray<number>): string => (list.length === 0 ? 'none' : [...list].sort((a: number, b: number): number => a - b).join(','));
  const word_map = (word: string): string => (/^a port (opened|closed)$/.test(word) && nowOpen != null ? `ports ${ports_word(nowOpen)} → ${ports_word(vmPorts_openOf(spec))}` : word);
  return [...new Set(judged.flatMap(([, judge]): string[] => judge.words).map(word_map))];
}

/**
 * Summarizes the reboot warning and online-growth note from a build's judged
 * disk growth and reboot flags.
 *
 * @param name - The VM.
 * @param reboot - Whether any judged plan reboots the machine.
 * @param grow - Which disks the plans grow.
 * @param chrisUrl - The URL of the ChRIS on this VM, if any.
 * @returns The reboot warning and online-growth note.
 */
function buildGrow_notes(name: string, reboot: boolean, grow: DisksGrown, chrisUrl: string | undefined): { /** Reboot warning. */ warning: string; /** Online-growth note. */ growing: string } {
  const warning: string = reboot ? ` ${name} reboots to take its new shape: it${chrisUrl !== undefined ? `, and ChRIS at ${chrisUrl},` : ''} is down a few minutes.` : '';
  const growing: string = !reboot && (grow.boot || grow.data) ? ' Grown online, no reboot.' : '';
  return { warning, growing };
}

/**
 * The words of the build's question, from the plans and the records as they stand.
 *
 * @param context - The session's stores.
 * @param name - The VM.
 * @param spec - The spec the build builds.
 * @param plans - The plans' judgements and counts, the machine's null when it waits on the data.
 * @param hostOwed - What the host step owes.
 * @returns The words, and what a NO leaves.
 */
function buildQuestion_compose(context: VmCommandContext, name: string, spec: VmSpec, plans: BuildPlans, hostOwed: string[]): BuildQuestion {
  const { judged, data, machine } = plans;
  const reboot: boolean = judged.some(([, judge]): boolean => judge.reboot);
  const grow: DisksGrown = { boot: judged.some(([, judge]): boolean => judge.bootGrow !== null), data: judged.some(([, judge]): boolean => judge.dataGrow !== null) };
  // A port opened or closed is named: the ports as the security group opens them now, and as declared.
  const nowOpen = context.store.record_read(name)?.stands?.open;
  const changed: string[] = buildChanged_words(nowOpen, spec, judged);
  const chrisUrl: string | undefined = context.store.record_read(name)?.chris?.url;
  const { warning, growing } = buildGrow_notes(name, reboot, grow, chrisUrl);
  const machineWords: string = machine === null ? `planned once its data volume is built (${spec.vcpu} vCPU, ${spec.memory} GiB, disk ${spec.disk} GB)` : planCounts_words(machine.counts);
  const hostWords: string[] = hostOwed.filter((word: string): boolean => word.startsWith('public SSH') || word.endsWith('SSH key replaced'));
  const what: string = changed.length > 0 || hostWords.length > 0 ? `${[...changed, ...hostWords].join(', ')}.` : `data ${planCounts_words(data.counts)}; machine ${machineWords}.`;
  const made: string[] = context.store.record_read(name)?.planMade ?? [];
  // A plan's free things are named, as they stand whatever the answer (a-change-is-a-loop, 4d).
  const already: string = made.length === 0 ? '' : ` Already made, free, for the plan, and kept if you answer no: ${made.join(', ')}.`;
  // The declaration this build applies is written already (a BUILD declares, then builds): a NO keeps it.
  const record: VmRecord | null = context.store.record_read(name);
  const declaredSince: boolean = record?.declared !== undefined && (record.built === undefined || record.declared > record.built);
  return { grow, what, warning, growing, made, already, record, declaredSince };
}

/**
 * Applies a part's plan as a task.
 *
 * @param name - The VM.
 * @param part - Which stack.
 * @param deps - What it runs over.
 * @returns The refusal when the apply failed, else null.
 */
async function part_apply(name: string, part: VmPart, deps: VmDeps): Promise<CommandEnvelope | null> {
  const applied = await step_runFollowed(name, part === 'data' ? 'apply-data' : 'apply-machine', VM_JOBS.apply(name, part), `apply ${name} ${part}`, vmApplyRun_make(name, part, deps));
  if ('error' in applied) return envelope_error('', undefined, `vm build: ${applied.error}\n`);
  return null;
}

/**
 * Plans the machine once its data stands (it was not planned when the build
 * asked), judges the plan, and asks with its price before it applies.
 *
 * @param context - The session.
 * @param deps - What the steps run over.
 * @param name - The VM.
 * @param spec - The spec the build builds.
 * @param allowAlter - Whether a plan that alters what stands may go on.
 * @returns The machine plan's counts, or what the build answers instead.
 */
async function machineLate_plan(context: VmCommandContext, deps: VmDeps, name: string, spec: VmSpec, allowAlter: boolean): Promise<PartPlanned | BuildAnswer> {
  const planned = await part_plan(name, 'machine', deps, context);
  if ('error' in planned) return { answer: envelope_error('', undefined, `vm build: ${planned.error}\n`) };
  const kept = planKept_read(context, name, 'machine');
  const judge: VmPlanJudged | null = kept === null ? null : vmPlan_judge(kept.plan);
  if (judge !== null && judge.refused.length > 0 && !allowAlter) return { answer: envelope_error('', undefined, `vm build: ${name}: the machine plan ${judge.refused.join('; ')}: refused unless vm build ${name} --allow-alter\n`) };
  // The machine was not planned when the build asked (its data had to stand first): its own plan is asked before it applies.
  if (counts_total(planned.counts) > 0) {
    const priced: VmCost | null = await cost_read(context, spec);
    const dataStays: string = priced === null ? 'its data stays and keeps billing' : `its data stays, billing ${cost_words(priced.dataHour, priced.currency)}, until vm teardown ${name} --all`;
    const again: boolean = await repl_confirm(`vm build ${name}: its data stands; now the machine: ${planCounts_words(planned.counts)} (${spec.vcpu} vCPU, ${spec.memory} GiB, disk ${spec.disk} GB). It bills ${cost_line(priced)} with its data. A NO makes no machine: ${dataStays}. Continue? [y/N]`, { purpose: STRATUS_PROMPT_PURPOSES.vmBuild, subject: { vm: name } });
    if (!again) return { answer: envelope_ok(`${chalk.gray(`stopped before the machine; its data volume stays and keeps billing (vm build ${name} plans the machine and asks again; vm teardown ${name} --all removes the data)`)}\n`, { kind: LINE_DECLINED_MODEL_KIND, data: { line: 'build' } }) };
  }
  return { counts: planned.counts };
}

/**
 * Resolves the target VM for `vm build`, keeps its declaration in the tenancy
 * when supported, and verifies its network stands.
 *
 * @param context - The session's stores and cloud.
 * @param named - The VM's name, when given.
 * @param unkept - Given the line to say when the declaration could not be kept in the tenancy first.
 * @returns The prepared VM name, spec, deps, and host obligations, or the refusal envelope.
 */
async function buildTarget_prepare(context: VmCommandContext, named: string | undefined, unkept: BuildUnkept): Promise<{ /** VM name. */ name: string; /** Target spec. */ spec: VmSpec; /** Build deps. */ deps: VmDeps; /** Host obligations. */ host: BuildHost } | { /** Refusal envelope. */ envelope: CommandEnvelope }> {
  const need = await vm_needOrTake(context, named, 'build');
  if ('error' in need) return { envelope: envelope_error('', undefined, `${need.error}\n`) };
  if (vmKeyless_is(context.store, need.record)) return { envelope: envelope_error(need.said, undefined, `vm build: ${need.name}: ${VM_KEYLESS}\n`) };
  const refused: CommandEnvelope | null = tierRefusal_get('vm build');
  if (refused !== null) return { envelope: refused };
  const deps = deps_make(context);
  if ('error' in deps) return { envelope: envelope_error('', undefined, `vm build: ${deps.error}\n`) };
  if (context.builder?.keep_write !== undefined) await buildDeclaration_keep(context, need, unkept);
  const name: string = need.name;
  const keptNow = context.store.spec_read(name);
  const spec: VmSpec = keptNow !== null && 'spec' in keptNow ? keptNow.spec : need.spec;
  const host: BuildHost = buildHost_owed(context, name, spec);
  try {
    vmNet_read(context.nets, spec);
  } catch (error: unknown) {
    return { envelope: envelope_error('', undefined, `vm build: ${name}: ${error instanceof Error ? error.message : String(error)}\n`) };
  }
  return { name, spec, deps, host };
}

/**
 * Formats the declined envelope when the operator answers NO to `vm build`.
 *
 * @param name - The VM.
 * @param declaredSince - Whether a declaration since the build is written already.
 * @param made - Free resources made to plan the build.
 * @returns The declined envelope.
 */
function buildDeclined_answer(name: string, declaredSince: boolean, made: ReadonlyArray<string>): CommandEnvelope {
  const left: string[] = [...(declaredSince ? ['the declaration is kept as written'] : []), ...(made.length > 0 ? [`made, free, for the plan: ${made.join(', ')}`] : [])];
  const message: string = left.length === 0
    ? `stopped before the apply; nothing changed (vm build ${name} plans and asks again)`
    : `stopped before the apply; nothing was built (${left.join('; ')}; vm build ${name} plans and asks again)`;
  return envelope_ok(`${chalk.gray(message)}\n`, { kind: LINE_DECLINED_MODEL_KIND, data: { line: 'build' } });
}

/**
 * Records any boot or data disks grown by the accepted build so their
 * filesystems are grown after the apply.
 *
 * @param context - The session.
 * @param name - The VM.
 * @param grow - Which disks the plans grow.
 */
function buildGrow_record(context: VmCommandContext, name: string, grow: DisksGrown): void {
  if (!grow.boot && !grow.data) return;
  context.store.record_update(name, (current: VmRecord): void => {
    current.growOwed = { boot: grow.boot || current.growOwed?.boot === true, data: grow.data || current.growOwed?.data === true };
  });
}

/**
 * Applies the data and machine plans (planning the machine after the data
 * stands when it was not planned up front).
 *
 * @param context - The session.
 * @param deps - What the steps run over.
 * @param name - The VM.
 * @param spec - The target VM spec.
 * @param allowAlter - Whether a plan that alters what stands may go on.
 * @param data - The data plan's counts.
 * @param machine - The machine plan's counts, or null when it waits on the data.
 * @returns Null when both parts succeeded, or the envelope to answer.
 */
async function buildParts_apply(context: VmCommandContext, deps: VmDeps, name: string, spec: VmSpec, allowAlter: boolean, data: PartPlanned, machine: PartPlanned | null): Promise<CommandEnvelope | null> {
  if (counts_total(data.counts) > 0) {
    const failed: CommandEnvelope | null = await part_apply(name, 'data', deps);
    if (failed !== null) return failed;
  } else {
    context.store.file_remove(name, planFile_derive('data'));
  }
  let machineCounts: PlanCounts | undefined = machine?.counts;
  if (machine === null) {
    const late = await machineLate_plan(context, deps, name, spec, allowAlter);
    if ('answer' in late) return late.answer;
    machineCounts = late.counts;
  }
  if (machineCounts !== undefined && counts_total(machineCounts) > 0) {
    const failed: CommandEnvelope | null = await part_apply(name, 'machine', deps);
    if (failed !== null) return failed;
  } else {
    context.store.file_remove(name, planFile_derive('machine'));
  }
  return null;
}

/**
 * Plans the data stack and, when the data stack already stands, the machine
 * stack up front for `vm build`.
 *
 * @param context - The session.
 * @param deps - What the steps run over.
 * @param name - The VM.
 * @returns The data and optional machine plans, or the error envelope.
 */
async function buildInitial_plan(context: VmCommandContext, deps: VmDeps, name: string): Promise<{ /** Data plan. */ data: PartPlanned; /** Machine plan. */ machine: PartPlanned | null } | { /** Refusal envelope. */ envelope: CommandEnvelope }> {
  const data = await part_plan(name, 'data', deps, context);
  if ('error' in data) return { envelope: envelope_error('', undefined, `vm build: ${data.error}\n`) };
  const dataStands: boolean = context.store.record_read(name)?.dataOutputs !== undefined;
  const machine = dataStands ? await part_plan(name, 'machine', deps, context) : null;
  if (machine !== null && 'error' in machine) return { envelope: envelope_error('', undefined, `vm build: ${machine.error}\n`) };
  return { data, machine };
}

/**
 * The build itself: keeps what is declared, plans, asks, applies.
 *
 * @param context - The session's stores and cloud.
 * @param named - The VM's name, when given.
 * @param allowAlter - Whether a plan that alters what stands may go on.
 * @param unkept - Given the line to say when the declaration could not be kept in the tenancy first.
 * @returns What happened.
 */
async function vmBuild_plan(context: VmCommandContext, named: string | undefined, allowAlter: boolean, unkept: BuildUnkept): Promise<CommandEnvelope> {
  const prepared = await buildTarget_prepare(context, named, unkept);
  if ('envelope' in prepared) return prepared.envelope;
  const { name, spec, deps, host } = prepared;
  const { firstMachine, hostOwed, sshOpens } = host;
  const planned = await buildInitial_plan(context, deps, name);
  if ('envelope' in planned) return planned.envelope;
  const { data, machine } = planned;
  const owed = context.store.record_read(name)?.growOwed;
  if (counts_total(data.counts) === 0 && machine !== null && counts_total(machine.counts) === 0) return await buildNothing_answer(context, deps, name, spec, owed, { hostOwed, sshOpens });
  const plans = buildPlans_judge(context, name, allowAlter);
  if ('answer' in plans) return plans.answer;
  const asked: BuildQuestion = buildQuestion_compose(context, name, spec, { judged: plans.judged, data, machine }, hostOwed);
  const { grow, made, record, declaredSince } = asked;
  const offered: VmCost | null = await cost_read(context, spec);
  const yes: boolean = await repl_confirm(`vm build ${name}: ${asked.what}${asked.warning}${asked.growing}${sshOpens} ${await costChange_words(context, record, spec, offered)} A NO builds nothing${declaredSince ? '; the declaration stays written' : ''}.${asked.already} Continue? [y/N]`, { purpose: STRATUS_PROMPT_PURPOSES.vmBuild, subject: { vm: name } });
  if (!yes) return buildDeclined_answer(name, declaredSince, made);
  buildGrow_record(context, name, grow);
  const applyFailed: CommandEnvelope | null = await buildParts_apply(context, deps, name, spec, allowAlter, data, machine);
  if (applyFailed !== null) return applyFailed;
  // A data volume grown alone applies no machine: the build is still done for the spec declared.
  built_mark(context, name, spec);
  // A machine first built has its ports admitted by its first boot: only public SSH is still to set up on it.
  if (firstMachine) context.store.record_update(name, (current: VmRecord): void => { current.host = { ports: vmPorts_openOf(spec), ssh: null }; });
  return await grow_run(context, deps, name, context.store.record_read(name)?.growOwed, '', spec);
}

/**
 * The SSH line that reaches a VM through a bastion session: the bastion as
 * the proxy, the VM's own key for both hops, the VM's host key kept in its folder.
 *
 * @param session - The session's id and the bastion's host.
 * @param keyPath - The VM's private key.
 * @param privateIp - The VM's address inside the network.
 * @returns The line.
 */
export function sshLine_build(session: { sessionId: string; host: string }, keyPath: string, privateIp: string): string {
  // The same arguments the engine itself reaches the VM with, each written as a word of the operator's shell.
  return ['ssh', ...sshArgs_build(session, keyPath, privateIp)].map(shWord_write).join(' ');
}

/**
 * Reads the bastion OCID from a VM's network for `vm shell`.
 *
 * @param context - The session.
 * @param name - The VM.
 * @param spec - Its spec.
 * @returns The bastion OCID, or the refusal envelope.
 */
function bastionId_read(context: VmCommandContext, name: string, spec: VmSpec): { /** Bastion OCID. */ bastionId: string } | { /** Refusal envelope. */ envelope: CommandEnvelope } {
  let bastionId: string | undefined;
  try {
    bastionId = vmNet_read(context.nets, spec).outputs['bastion_id'];
  } catch (error: unknown) {
    return { envelope: envelope_error('', undefined, `vm shell: ${name}: ${error instanceof Error ? error.message : String(error)}\n`) };
  }
  if (bastionId === undefined) return { envelope: envelope_error('', undefined, `vm shell: ${name}: the network ${spec.net} has no bastion\n`) };
  return { bastionId };
}

/**
 * `vm shell <name>`: a session on the network's bastion, and the SSH line that uses it.
 *
 * @param context - The session.
 * @param named - The VM, or none for the only one.
 * @returns The envelope.
 */
async function vmShell_run(context: VmCommandContext, named: string | undefined): Promise<CommandEnvelope> {
  // A key is made (ssh-keygen) and a session opened from this host: programs here are the shell tier's, granted by the
  // operator, never by what an attached surface can relay. Asked first: a record taken over from the tenancy, or its
  // key restored from the vault, is work a refused line must not do.
  const refused: string | null = hostProcess_refusal('vm shell');
  if (refused !== null) return envelope_error('', undefined, `${refused}\n`);
  const need = await vm_needOrTake(context, named, 'shell');
  if ('error' in need) return envelope_error('', undefined, `${need.error}\n`);
  if (vmKeyless_is(context.store, need.record)) return envelope_error(need.said, undefined, `vm shell: ${need.name}: ${VM_KEYLESS}\n`);
  const { name, record, spec } = need;
  const privateIp: string | undefined = record.machineOutputs?.['private_ip'];
  if (record.built === undefined || privateIp === undefined) return envelope_error('', undefined, `vm shell: ${name}: not built (vm build ${name})\n`);
  const open = context.builder?.shellSession_open?.bind(context.builder);
  if (open === undefined) return envelope_error('', undefined, `vm shell: the ${context.builder?.id ?? 'session\'s'} cloud opens no shell sessions\n`);
  const bastion = bastionId_read(context, name, spec);
  if ('envelope' in bastion) return bastion.envelope;
  const key = context.store.key_ensure(name);
  try {
    const session = await open({ region: record.region, bastionId: bastion.bastionId, privateIp, publicKey: key.publicKey, ttlSeconds: SESSION_TTL_SECONDS, label: name }, { log: (): void => undefined, signal: new AbortController().signal });
    return envelope_ok(`${sshLine_build(session, key.privatePath, privateIp)}\n${chalk.gray(`(the session lasts three hours; the bastion may refuse the key for the first 30 seconds; run the line with ! here or in a terminal on this host)`)}\n`);
  } catch (error: unknown) {
    return envelope_error('', undefined, `vm shell: ${name}: ${error instanceof Error ? error.message : String(error)}\n`);
  }
}

/**
 * `vm protect <name> on|off`.
 *
 * @param context - The session.
 * @param nameWord - The VM.
 * @param setting - `on` or `off`.
 * @returns The envelope.
 */
async function vmProtect_run(context: VmCommandContext, nameWord: string, setting: 'on' | 'off'): Promise<CommandEnvelope> {
  const need = await vm_needOrTake(context, nameWord, 'protect');
  if ('error' in need) return envelope_error('', undefined, `${need.error}\n`);
  context.store.record_update(need.name, (current: VmRecord): void => { current.protected = setting === 'on'; current.protectedAt = new Date().toISOString(); });
  const said: string = `${need.said}${need.name}: ${setting === 'on' ? 'protected: teardown is refused' : `unprotected: vm teardown ${need.name} may remove it`}\n`;
  return envelope_ok(`${said}${await lock_keep(context, need.name)}`);
}

/**
 * Keeps a VM's lock in the tenancy from a MANAGE session, so a lock set on
 * one host holds on every host; below the tasks tier it stays on this host
 * and the line says so.
 *
 * @param context - The session.
 * @param name - The VM whose lock was just set.
 * @returns A line saying where the lock is kept.
 */
async function lock_keep(context: VmCommandContext, name: string): Promise<string> {
  const region: string = context.store.record_read(name)?.region ?? context.region() ?? '';
  if (!tasks_granted() || context.builder?.keep_write === undefined) {
    return `${chalk.yellow('kept on this host only; to keep the lock in the tenancy, run vm protect again in a session with the tasks tier')}\n`;
  }
  try {
    await vmKept_write(context.builder, context.store, name, region, { log: (): void => undefined, signal: new AbortController().signal });
    return `${chalk.gray('saved in the tenancy, so every session sees it')}\n`;
  } catch (error: unknown) {
    return `${chalk.yellow(`kept on this host only; saving it to the tenancy failed (${error instanceof Error ? error.message : String(error)})`)}\n`;
  }
}

/**
 * The lock as the tenancy keeps it now, read before a teardown acts on this
 * host's: a lock set since on another host stops it here.
 *
 * @param context - The session.
 * @param name - The VM.
 * @returns Its record after the read; this host's as it was when the vault does not answer; the refusal when its keep does not read whole.
 */
async function lock_refresh(context: VmCommandContext, name: string): Promise<VmRecord | string> {
  const record: VmRecord = context.store.record_read(name) as VmRecord;
  if (context.builder?.keep_read === undefined) return record;
  try {
    vmLock_adopt(context.store, name, await vmKept_read(context.builder, name, record.region));
  } catch (error: unknown) {
    // A keep that does not read whole stops it: its lock is not known, and this host's is not taken for it.
    if (error instanceof KeepFault) return error.message;
    // The vault did not answer: the lock stays as last read.
  }
  return context.store.record_read(name) as VmRecord;
}

/**
 * Asks the operator to confirm a VM teardown (either typing the VM's name for
 * `--all` or confirming the machine-only removal with the kept data cost).
 *
 * @param context - The session.
 * @param name - The VM.
 * @param record - Its record.
 * @param spec - Its spec.
 * @param all - Whether `--all` was given.
 * @returns Null when confirmed, or the declined envelope.
 */
async function vmTeardown_confirm(
  context: VmCommandContext,
  name: string,
  record: VmRecord,
  spec: VmSpec,
  all: boolean,
): Promise<CommandEnvelope | null> {
  const cost: VmCost | null = await cost_read(context, spec);
  const address: string = record.dataOutputs?.['public_ip'] ?? '';
  if (all) {
    const answer: string = (await repl_question(`Remove all of the VM ${name}: its machine, its data volume and backups, and its address ${address}? The data cannot be recovered. Type the VM's name to continue:`, { purpose: STRATUS_PROMPT_PURPOSES.vmTeardown, subject: { vm: name } })).trim();
    if (answer !== name) return envelope_ok(`${chalk.gray(`${answer === '' ? 'nothing typed' : `${answer} is not ${name}`}: nothing removed`)}\n`);
    return null;
  }
  const kept: string = cost === null ? '' : ` (${cost_words(cost.dataHour, cost.currency)})`;
  const yes: boolean = await repl_confirm(`vm teardown ${name}: remove its machine and boot disk; keep its data volume, backups and address ${address}${kept}. Continue? [y/N]`, { purpose: STRATUS_PROMPT_PURPOSES.vmTeardownMachine, subject: { vm: name } });
  return yes ? null : envelope_ok(`${chalk.gray('nothing removed')}\n`);
}

/**
 * `vm teardown <name> [--all]`.
 *
 * @param context - The session.
 * @param named - The VM.
 * @param all - Its data, backups and address go too.
 * @returns The envelope.
 */
async function vmTeardown_run(context: VmCommandContext, named: string, all: boolean): Promise<CommandEnvelope> {
  const need = await vm_needOrTake(context, named, 'teardown');
  if ('error' in need) return envelope_error('', undefined, `${need.error}\n`);
  const { name, record, spec } = need;
  if (need.said !== '') sink_dataLine(need.said.trimEnd());
  if (record.machineStackRef === undefined && (!all || record.dataStackRef === undefined)) return envelope_ok(`${name}: ${all ? 'nothing of it is built' : 'only its kept data is built (vm teardown --all removes that)'}\n`);
  const locked: VmRecord | string = await lock_refresh(context, name);
  if (typeof locked === 'string') return envelope_error('', undefined, `vm teardown: ${name}: ${locked}\n`);
  if (locked.protected === true) return envelope_error('', undefined, `vm teardown: ${name}: protected (vm protect ${name} off)\n`);
  const refused: CommandEnvelope | null = tierRefusal_get('vm teardown');
  if (refused !== null) return refused;
  const deps = deps_make(context);
  if ('error' in deps) return envelope_error('', undefined, `vm teardown: ${deps.error}\n`);
  const declined: CommandEnvelope | null = await vmTeardown_confirm(context, name, record, spec, all);
  if (declined !== null) return declined;
  // The VM's row is shown as each step begins and ends, so a screen watching draws the teardown going and gone.
  const shown = (): void => sink_get().event_write?.(STRATUS_VM_STATE_EVENT, vmRowKept_make(context, name));
  const ran = await job_runFollowed(VM_JOBS.teardown(name), `teardown ${name}`, vmTeardownRun_make(name, all, deps, shown), shown);
  if ('error' in ran) return envelope_error('', undefined, `vm teardown: ${ran.error}\n`);
  // What stands is read again from the tenancy, so the seat and its line read the teardown's receipt, not the read from before it.
  await vmStands_refresh(context);
  return envelope_ok(all ? `${name}: torn down completely; its spec stays (vm build ${name} builds it again, empty)\n` : `${name}: its machine is gone; its data and address stay (vm build ${name} rebuilds the machine on them)\n`);
}

/** `vm new`'s and `vm cost`'s options, by property, and the flag each is. */
const VM_FLAGS: Readonly<Record<string, string>> = {
  net: '--net', open: '--open', vcpu: '--vcpu', memory: '--memory', disk: '--disk', data: '--data', dataBackup: '--data-backup', os: '--os',
  ssh: '--ssh', sshUser: '--ssh-user', sshKey: '--ssh-key', sshKeyFile: '--ssh-key-file',
};

/** A VM's spec, as `vm new` and `vm cost` take it. */
const VM_SPEC_OPTIONS = {
  net: { long: 'net', summary: 'The built network it stands on', value: { name: 'network', kind: 'network' } },
  open: { long: 'open', summary: 'The ports open to the internet, comma-separated (80,443)', value: { name: 'ports', kind: 'word' } },
  vcpu: { long: 'vcpu', summary: 'Its vCPUs', value: { name: 'n', kind: 'word' } },
  memory: { long: 'memory', summary: 'Its memory, in GiB', value: { name: 'GiB', kind: 'word' } },
  disk: { long: 'disk', summary: 'Its boot disk, in GB', value: { name: 'GB', kind: 'word' } },
  data: { long: 'data', summary: 'Its data volume, in GB (50 at least)', value: { name: 'GB', kind: 'word' } },
  dataBackup: { long: 'data-backup', summary: 'Daily backups of its data, or none', value: { name: 'daily|none', kind: 'word' } },
  os: { long: 'os', summary: 'Its operating system (ubuntu-26.04)', value: { name: 'os', kind: 'word' } },
  ssh: { long: 'ssh', summary: 'Public SSH on this port, or off', value: { name: 'port|off', kind: 'word' } },
  sshUser: { long: 'ssh-user', summary: 'Public SSH\'s administrative user (default ops)', value: { name: 'user', kind: 'word' } },
  sshKey: { long: 'ssh-key', summary: 'Public SSH\'s public key, as text', value: { name: 'key', kind: 'word' } },
  sshKeyFile: { long: 'ssh-key-file', summary: 'Public SSH\'s public key, read from a file on this host', value: { name: 'key.pub', kind: 'hostPath' } },
} as const;

/** A VM, as a line names it. */
const VM_OPERAND = { name: 'name', kind: 'vm', summary: 'The VM' } as const;

/** The same, left out for the only one. */
const ONLY_VM_OPERAND = { name: 'name', kind: 'vm', optional: true, summary: 'The VM; none, the only one' } as const;

/** What a `vm` line may hold. */
const VM_GRAMMAR = {
  operands: [{ name: 'name', kind: 'vm', optional: true, summary: 'A VM: vm <name> shows its status' }],
  bare: { summary: 'The status of every VM declared here or running in the tenancy' },
  subcommands: {
    status: { summary: 'Where each VM stands', operands: [{ name: 'names', kind: 'vm', optional: true, repeat: true, summary: 'The VMs; none, every one' }] },
    new: { summary: 'Declare a VM, or compare with its declaration; builds nothing', operands: [{ name: 'name', kind: 'word', summary: 'Its name, a hostname' }], options: VM_SPEC_OPTIONS },
    cost: { summary: 'What a VM bills at list price, declaring nothing', operands: [{ ...VM_OPERAND, optional: true, summary: 'The VM, declared or not; none, every one declared' }], options: VM_SPEC_OPTIONS },
    limits: { summary: 'The sizes the VM shape offers, in the spec\'s terms' },
    plan: { summary: 'The VM\'s size, its network and its cost', operands: [ONLY_VM_OPERAND] },
    build: {
      summary: 'Plan its data and machine, show the changes and the cost, ask, then apply',
      operands: [ONLY_VM_OPERAND],
      options: { allowAlter: { long: 'allow-alter', summary: 'Let a plan replace or remove what exists' }, yes: YES_OPTION },
    },
    shell: { summary: 'A three-hour session on the network\'s bastion, and the ssh line (shell tier)', operands: [ONLY_VM_OPERAND], options: { print: { long: 'print', summary: 'Print the ssh line (it is always printed)' } } },
    protect: { summary: 'Block teardown, or allow it', operands: [VM_OPERAND, { name: 'setting', kind: 'enum', values: ['on', 'off'], summary: 'on blocks teardown; off allows it' }] },
    teardown: {
      summary: 'Remove the machine, keeping its data, backups and address',
      operands: [VM_OPERAND],
      options: { all: { long: 'all', summary: 'Its data, backups and address too, after you type its name' } },
    },
  },
} as const satisfies CommandGrammar;

/**
 * `vm <name>`: that VM's status, one the tenancy runs read by its name too;
 * a word naming none is refused.
 *
 * @param context - The session.
 * @param named - The word.
 * @returns The envelope.
 */
async function vmNamed_run(context: VmCommandContext, named: string): Promise<CommandEnvelope> {
  if (context.store.names_list().includes(named)) return vmStatus_run(context, [named]);
  // A VM the tenancy runs that this session keeps no record of is read by its name too.
  if (VM_NAME.test(named)) {
    const read: CommandEnvelope = await vmStatus_run(context, [named]);
    if (read.status === 'ok') return read;
  }
  return envelope_error('', undefined, `vm: ${named}: neither a verb (vm status, new, cost, limits, plan, build, shell, protect, teardown) nor a VM\n`);
}

/**
 * Runs one `vm` line.
 *
 * @param context - The session.
 * @param args - The line, parsed.
 * @returns The envelope.
 */
async function vmLine_run(context: VmCommandContext, args: CommandArguments<typeof VM_GRAMMAR>): Promise<CommandEnvelope> {
  switch (args.subcommand) {
    case null: return args.operands.name === undefined ? vmStatus_run(context, []) : vmNamed_run(context, args.operands.name);
    case 'status': return vmStatus_run(context, args.operands.names);
    case 'new': return await vmNew_run(context, args.operands.name, flags_map(args.options, VM_FLAGS));
    case 'cost': return await vmCost_run(context, args.operands.name, flags_map(args.options, VM_FLAGS));
    case 'limits': return await vmLimits_run(context);
    case 'plan': return await vmPlan_run(context, args.operands.name);
    case 'build': return await vmBuild_run(context, args.operands.name, args.options.allowAlter);
    case 'shell': return await vmShell_run(context, args.operands.name);
    case 'protect': return await vmProtect_run(context, args.operands.name, args.operands.setting);
    case 'teardown': return await vmTeardown_run(context, args.operands.name, args.options.all);
  }
}

/**
 * `vm`: the declaration, over the session's VMs.
 *
 * @param context - The session.
 * @returns The declaration.
 *
 * @example
 * ```ts
 * commands_register({ declarations: [vmCommand_make(context)] }, 'backend');
 * ```
 */
export function vmCommand_make(context: VmCommandContext): CommandDeclaration<typeof VM_GRAMMAR> {
  return command_declare({
    name: 'vm',
    grammar: VM_GRAMMAR,
    help: {
      summary: 'Declare, build, reach and tear down VMs on a network',
      category: 'Resources',
      description: VM_DESCRIPTION,
      examples: ['vm new store --net chrisproject-services --open 80,443 --vcpu 2 --memory 8 --disk 50 --data 50 --data-backup daily --os ubuntu-26.04', 'vm cost store --memory 16', 'vm cost blt --vcpu 4 --memory 16 --disk 50 --data 1024 --data-backup daily --os ubuntu-26.04', 'vm limits', 'vm plan store', 'vm build store', 'vm shell store', 'vm protect store off', 'vm teardown store'],
    },
    handler: (args): Promise<CommandEnvelope> => vmLine_run(context, args),
  });
}

/** What `help vm` says of it. */
const VM_DESCRIPTION: string = 'vm new declares a VM and builds nothing; on a VM already declared it compares, printing unchanged or the change (the script is the source of truth), and an option you leave out keeps its value. A VM sits on a built network (--net) and is described in cloud-neutral terms only: vCPUs, memory in GiB, a boot disk and a data volume in GB (50 at least), the operating system (ubuntu-26.04), the ports open to the internet (--open 80,443), public SSH for an administrative Linux user that is not a ChRIS account (--ssh <port>|off, --ssh-user, default ops, --ssh-key-file <key.pub> or --ssh-key: key-only, with sudo; off keeps the user and the key; the network\'s bastion reaches the machine either way) and daily backups of its data. The cloud driver picks the rest: on OCI an E5.Flex (two vCPUs to an OCPU), the newest image of the OS (pinned at the first build), the first availability domain. A VM is two stacks: its data (the volume, its backups, a reserved address) and its machine (the instance, its boot disk, a security group, the volume\'s attachment); cloud-init formats the volume once, mounts it at /srv/data and puts Docker\'s data there. vm cost says what a VM bills at list price, an hour and a month, and what its data alone keeps billing after a teardown; it declares and saves nothing. It takes vm new\'s options: on a declared VM they change its spec for the estimate and the difference is shown (vm cost store --memory 16); on an undeclared name they are the whole spec, without --net (priced in the session\'s region); with no name, every declared VM. vm limits shows the sizes the VM shape offers, in the same terms: vCPUs from the least to the most in the cloud\'s steps, memory in GiB and per vCPU, the disks\' minimum and maximum; sliders take their ends from it. vm plan says the size, the network and the cost. vm build plans as tasks (/proc/steps/vm-<name>-plan-data, -machine), shows the changes and the cost and asks, then applies the data and the machine and points the address at it. On a VM that already exists it resizes in place: new vCPUs or memory reshape the machine, which the cloud reboots (the question says so first); a grown boot disk or data volume has its filesystem grown after, over the bastion (/proc/steps/vm-<name>-grow); ports open and close (the machine\'s own firewall admits them over the bastion after the apply, /proc/steps/vm-<name>-host, which also makes public SSH\'s user, its key and sshd\'s port), backups turn on and off; a shrink, a new OS (a new machine) or a replaced volume is refused unless --allow-alter. vm shell (shell tier) opens a three-hour session on the network\'s bastion for the VM\'s own key and prints the ssh line. A new VM is protected: vm protect <name> off allows teardown. vm teardown removes the machine and keeps the data, backups and address, so the next build brings it back with its data and name; --all removes those too, after you type the VM\'s name. The tenancy is the source of truth and this host\'s records are a cache: a VM\'s SSH key and its ChRIS record and passwords are kept in the tenancy\'s vault (mise), so vm status on any host with the tenancy\'s credentials shows the full VM stratus built.';
