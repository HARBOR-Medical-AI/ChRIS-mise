/**
 * @file Where a script's lines stand (docs/stratus.adoc, D17): `play
 * --status` asks each verb, for its own line, what it would do, read from
 * the kept records and never from the cloud. A step on the script screen
 * wears the answer; chell prints it. Four states: not yet (what it stands
 * on is missing), ready, done (the line replays to unchanged or nothing to
 * do), changed (what it built moved under it, so a replay plans and asks).
 * A line whose build runs now carries that task's path beside its state
 * (`/proc/steps/vm-store-apply-machine`), so a surface can follow it with
 * `wait`: the state is what the records hold, the run is what is happening
 * to them.
 *
 * @module
 */
import { runner_get, type JobRecord, type JobRunner, type LineStatus, type LineStatusProvider } from '@fnndsc/brasa/core';
import { STRATUS_VALUE_OPTIONS, taskState_isOver } from '@fnndsc/menu';
import { chrisCubeHost_resolve, chrisPorterHost_resolve } from '../chris/clusterRun.js';
import { CHRIS_JOBS } from '../chris/deploy.js';
import { CHRIS_PROFILES } from '../chris/profiles.js';
import type { SavedPasswords } from '../chris/savedPasswords.js';
import { chrisPhaseNext_find, type ChrisRecord, type ChrisStore } from '../chris/store.js';
import { USER_JOBS } from '../chris/users.js';
import { PLUGIN_JOBS } from '../chris/plugins.js';
import { clusterSpec_diff, fipsChange_check, fipsFixed_read, specOptions_apply, type ClusterSpec } from '../cluster/spec.js';
import type { ClusterRecord, ClusterStore, StepRecord } from '../cluster/state.js';
import { buildJob_id, FIRST_BILLING_STEP, stepNext_find, STEPS_SOURCE } from '../cluster/steps.js';
import { NET_JOBS } from '../net/build.js';
import { admit_read, cidr_read, netSpec_diff, type NetSpec } from '../net/spec.js';
import type { NetRecord, NetStore } from '../net/state.js';
import { VM_JOBS } from '../vm/build.js';
import { sshKeyFile_resolve, VM_OPTIONS, vmSpec_diff, vmSpec_read, vmStands_diff, type VmSpec } from '../vm/spec.js';
import type { VmRecord, VmStands, VmStore } from '../vm/state.js';
import { NEW_OPTIONS, options_read, sizingOptions_pick } from './build.js';

/** What the providers read. */
export interface LineStatusDeps {
  readonly nets: NetStore;
  readonly vms: VmStore;
  /** The clusters kept here; absent, a `cluster` line has no state to read. */
  readonly clusters?: ClusterStore;
  /** The ChRIS kept here, for those on a cluster; absent, only a VM's is read. */
  readonly chris?: ChrisStore;
  /** The passwords saved for accounts not made yet; absent, none is. */
  readonly passwords?: SavedPasswords;
  /** The session's runner, for the step running now; the installed one when absent. */
  readonly runner?: () => JobRunner | null;
}

/**
 * The task running one of the given jobs now, as it is mounted.
 *
 * @param deps - The stores and the runner.
 * @param ids - The job ids the line's verb starts.
 * @param labelStart - What the job's label begins with, when one id serves many lines (a VM's user adds).
 * @returns `/proc/steps/<id>`, or undefined when none of them runs.
 */
function running_find(deps: LineStatusDeps, ids: ReadonlyArray<string>, labelStart?: string): string | undefined {
  const runner: JobRunner | null = (deps.runner ?? runner_get)();
  if (runner === null) return undefined;
  const record: JobRecord | undefined = runner.jobs_list(STEPS_SOURCE).find((job: JobRecord): boolean =>
    !taskState_isOver(job.state) && ids.includes(job.id) && (labelStart === undefined || job.label.startsWith(labelStart)));
  return record === undefined ? undefined : `/proc/${STEPS_SOURCE}/${record.id}`;
}

/**
 * A standing with the running task beside it, when one runs.
 *
 * @param standing - The standing from the records.
 * @param running - The task's path, or undefined.
 * @returns The standing, the run added when there is one.
 */
function running_add(standing: LineStatus, running: string | undefined): LineStatus {
  return running === undefined ? standing : { ...standing, running };
}

/** The words of a line after its verb and its subject: `--vcpu 2 …` as a map. */
function options_parse(words: ReadonlyArray<string>, from: number, known: ReadonlyArray<string>): { options: Map<string, string>; rest: string[] } | null {
  const read = options_read(words.slice(from), known);
  return 'error' in read ? null : { options: read.options, rest: read.rest };
}

/**
 * The spec a `net new` line declares, or why the line cannot run.
 *
 * @param words - The line's words.
 * @returns The spec, or the line's standing when it is refused.
 */
function netLineSpec_read(words: ReadonlyArray<string>): NetSpec | LineStatus {
  const read = options_parse(words, 3, ['--cidr', '--admit']);
  const cidrText: string | undefined = read?.options.get('--cidr');
  const cidr = cidrText === undefined ? null : cidr_read(cidrText);
  if (cidr === null || 'error' in cidr) return { state: 'ready', detail: cidr === null ? '--cidr <range> is needed' : `--cidr ${cidr.error}` };
  const admit = admit_read(read?.options.get('--admit') ?? '');
  if ('error' in admit) return { state: 'ready', detail: admit.error };
  return { cidr: cidr.cidr, ...(admit.admit.length > 0 ? { admit: admit.admit } : {}) };
}

/**
 * `net new <name> …`, from the kept record and spec.
 *
 * @param words - The line's words.
 * @param record - The network's record, or null.
 * @param keptSpec - The network's kept spec, or null.
 * @returns Its standing.
 */
function netNew_status(words: ReadonlyArray<string>, record: NetRecord | null, keptSpec: NetSpec | null): LineStatus {
  const declared: NetSpec | LineStatus = netLineSpec_read(words);
  if ('state' in declared) return declared;
  const spec: NetSpec = declared;
  if (keptSpec === null || record === null) return { state: 'ready', detail: '' };
  const changes: string[] = netSpec_diff(keptSpec, spec);
  // What the change does to what stands, said with it: a built network's CIDR is its VCN's and its subnet's.
  const replaces: string = record.built !== undefined && (record.builtCidr ?? keptSpec.cidr) !== spec.cidr ? '; a new CIDR on a built network replaces its VCN and subnet, and every machine on them: net build refuses it unless --allow-alter' : '';
  return changes.length === 0 ? { state: 'done', detail: 'unchanged' } : { state: 'changed', detail: `${changes.join(', ')}${replaces}` };
}

/**
 * `net build <name>`, from the kept record and spec.
 *
 * @param deps - The stores.
 * @param name - The network.
 * @param record - The network's record, or null.
 * @param keptSpec - The network's kept spec, or null.
 * @returns Its standing.
 */
function netBuild_status(deps: LineStatusDeps, name: string, record: NetRecord | null, keptSpec: NetSpec | null): LineStatus {
  const running: string | undefined = running_find(deps, [NET_JOBS.plan(name), NET_JOBS.apply(name)]);
  if (record === null || keptSpec === null) return running_add({ state: 'not yet', detail: `run net new ${name} first` }, running);
  if (record.gone !== undefined) return running_add({ state: 'ready', detail: 'torn down; a build brings it back' }, running);
  if (record.built === undefined) return running_add({ state: 'ready', detail: '' }, running);
  return running_add(record.declared !== undefined && record.declared > record.built ? { state: 'changed', detail: 'its settings changed since it was built' } : { state: 'done', detail: `built ${record.built.slice(0, 10)}` }, running);
}

/**
 * `net new <name> …` and `net build <name>`.
 *
 * @param deps - The stores.
 * @param words - The line's words.
 * @returns Its standing, or null for a verb with no state.
 */
async function net_read(deps: LineStatusDeps, words: ReadonlyArray<string>): Promise<LineStatus | null> {
  const [, verb, name] = words;
  if (name === undefined) return null;
  const record: NetRecord | null = deps.nets.record_read(name);
  const kept = deps.nets.spec_read(name);
  const keptSpec = kept !== null && 'spec' in kept ? kept.spec : null;
  if (verb === 'new') return netNew_status(words, record, keptSpec);
  if (verb === 'build') return netBuild_status(deps, name, record, keptSpec);
  return null;
}

/**
 * `vm new <name> …`, from the kept record and spec.
 *
 * @param deps - The stores.
 * @param words - The line's words.
 * @param record - The VM's record, or null.
 * @param keptSpec - The VM's kept spec, or null.
 * @returns Its standing.
 */
function vmNew_status(deps: LineStatusDeps, words: ReadonlyArray<string>, record: VmRecord | null, keptSpec: VmSpec | null): LineStatus {
  const read = options_parse(words, 3, [...VM_OPTIONS]);
  if (read === null) return { state: 'ready', detail: '' };
  const keyRead: string | null = sshKeyFile_resolve(read.options);
  if (keyRead !== null) return { state: 'ready', detail: keyRead };
  const spec = vmSpec_read(read.options, keptSpec);
  if ('error' in spec) return { state: 'ready', detail: spec.error };
  if (keptSpec === null || record === null) {
    const net: NetRecord | null = deps.nets.record_read(spec.spec.net);
    return net === null ? { state: 'not yet', detail: `run net new ${spec.spec.net} first` } : { state: 'ready', detail: '' };
  }
  const changes: string[] = vmSpec_diff(keptSpec, spec.spec);
  return changes.length === 0 ? { state: 'done', detail: 'unchanged' } : { state: 'changed', detail: changes.join(', ') };
}

/**
 * `vm protect <name> on|off`, from the kept record.
 *
 * @param name - The VM.
 * @param setting - The setting word.
 * @param record - The VM's record, or null.
 * @returns Its standing, or null when the setting is neither `on` nor `off`.
 */
function vmProtect_status(name: string, setting: string | undefined, record: VmRecord | null): LineStatus | null {
  if (record === null) return { state: 'not yet', detail: `run vm new ${name} first` };
  if (setting !== 'on' && setting !== 'off') return null;
  const want: boolean = setting === 'on';
  const where: string = record.lockKept !== undefined && record.lockKept === (record.protectedAt ?? record.created) ? 'kept in the tenancy' : 'this host only';
  const set: string = (record.protectedAt ?? record.created).slice(0, 16).replace('T', ' ');
  return (record.protected === true) === want ? { state: 'done', detail: `${want ? 'protected' : 'unprotected'} (${where}, set ${set} UTC)` } : { state: 'ready', detail: `${record.protected === true ? 'protected' : 'unprotected'} now (${where}, set ${set} UTC); this line ${want ? 'protects it' : 'removes the protection (the teardown after it still asks first)'}` };
}

/**
 * `vm teardown <name> [--all]`, from the kept record.
 *
 * @param deps - The stores.
 * @param words - The line's words.
 * @param name - The VM.
 * @param record - The VM's record, or null.
 * @returns Its standing.
 */
function vmTeardown_status(deps: LineStatusDeps, words: ReadonlyArray<string>, name: string, record: VmRecord | null): LineStatus {
  const all: boolean = words.includes('--all');
  const running: string | undefined = running_find(deps, [VM_JOBS.teardown(name)]);
  if (record === null) return running_add({ state: 'not yet', detail: `run vm new ${name} first` }, running);
  const stands = record.stands;
  const machine: boolean = stands !== undefined ? stands.vcpu !== null : record.built !== undefined;
  const data: boolean = stands !== undefined ? stands.data !== null : record.dataOutputs !== undefined && record.gone === undefined;
  const at: string = stands !== undefined ? ` (read from the tenancy ${stands.at.slice(11, 16)} UTC)` : '';
  if (all ? !machine && !data : !machine) return running_add({ state: 'done', detail: `${all ? 'nothing to remove' : 'its machine is gone'}${at}` }, running);
  const standingWords: string = all ? (machine ? 'its machine and data remain' : 'its machine is gone; its data remains') : 'its machine remains';
  return running_add({ state: record.protected === true ? 'not yet' : 'ready', detail: `${standingWords}${at}${record.protected === true ? `; protected (vm protect ${name} off first)` : ''}` }, running);
}

/**
 * The spec fields a tenancy listing read on a running VM.
 *
 * @param stands - What the listing read, or undefined.
 * @returns The field names read from the tenancy.
 */
function vmStands_keys(stands: VmStands | undefined): ReadonlySet<string> {
  if (stands === undefined) return new Set();
  return new Set([
    ...(['vcpu', 'memory', 'disk', 'data'] as const).filter((key): boolean => stands[key] !== null),
    ...(stands.open !== undefined && stands.open !== null ? ['open'] : []),
    ...(stands.backup !== undefined && stands.backup !== null ? ['dataBackup'] : []),
    ...(stands.os !== undefined && stands.os !== null ? ['os'] : []),
  ]);
}

/**
 * What a VM build owes between what runs (or was last applied) and what is declared.
 *
 * @param record - The VM's record.
 * @param keptSpec - The declared spec.
 * @returns The changes owed.
 */
function vmBuild_owed(record: VmRecord, keptSpec: VmSpec): string[] {
  const sizes: string[] | null = record.stands !== undefined ? vmStands_diff(record.stands, keptSpec) : null;
  const applied: string[] = record.builtSpec === undefined ? [] : vmSpec_diff(record.builtSpec, keptSpec);
  const read: ReadonlySet<string> = vmStands_keys(record.stands);
  return sizes === null ? applied : [...sizes, ...applied.filter((change: string): boolean => !read.has(change.split(' ')[0] ?? ''))];
}

/**
 * The standing of a built VM that has been declared again since its last build.
 *
 * @param record - The VM's record.
 * @param built - When the VM was last built.
 * @param keptSpec - The declared spec.
 * @returns Its standing.
 */
function vmBuildDeclared_status(record: VmRecord, built: string, keptSpec: VmSpec): LineStatus {
  const owed: string[] = vmBuild_owed(record, keptSpec);
  if ((record.stands !== undefined || record.builtSpec !== undefined) && owed.length === 0) return { state: 'done', detail: `built ${built.slice(0, 10)}; its settings are the same` };
  return { state: 'changed', detail: owed.length === 0 ? 'its settings changed since it was built; the build plans and asks' : `declared, not built: ${owed.join(', ')}; the build plans and asks` };
}

/**
 * `vm build <name>`, from the kept record and spec.
 *
 * @param deps - The stores.
 * @param name - The VM.
 * @param record - The VM's record, or null.
 * @param keptSpec - The VM's kept spec, or null.
 * @returns Its standing.
 */
function vmBuild_status(deps: LineStatusDeps, name: string, record: VmRecord | null, keptSpec: VmSpec | null): LineStatus {
  const running: string | undefined = running_find(deps, [VM_JOBS.plan(name, 'data'), VM_JOBS.plan(name, 'machine'), VM_JOBS.apply(name, 'data'), VM_JOBS.apply(name, 'machine')]);
  if (record === null || keptSpec === null) return running_add({ state: 'not yet', detail: `run vm new ${name} first` }, running);
  const net: NetRecord | null = deps.nets.record_read(keptSpec.net);
  if (net === null || net.built === undefined || net.gone !== undefined) return running_add({ state: 'not yet', detail: `run net build ${keptSpec.net} first` }, running);
  if (record.gone !== undefined || record.machineGone !== undefined) return running_add({ state: 'ready', detail: record.gone !== undefined ? 'torn down; a build makes it again, empty' : 'its machine is torn down; a build rebuilds it on its data' }, running);
  if (record.built === undefined) return running_add({ state: 'ready', detail: '' }, running);
  if (record.declared === undefined || record.declared <= record.built) return running_add({ state: 'done', detail: `built ${record.built.slice(0, 10)}` }, running);
  return running_add(vmBuildDeclared_status(record, record.built, keptSpec), running);
}

/**
 * `vm new <name> …`, `vm build <name>`, `vm protect <name> on|off` and `vm teardown <name> [--all]`.
 *
 * @param deps - The stores.
 * @param words - The line's words.
 * @returns Its standing, or null for a verb with no state (`vm cost`).
 */
async function vm_read(deps: LineStatusDeps, words: ReadonlyArray<string>): Promise<LineStatus | null> {
  const [, verb, name] = words;
  if (name === undefined) return null;
  const record: VmRecord | null = deps.vms.record_read(name);
  const kept = deps.vms.spec_read(name);
  const keptSpec = kept !== null && 'spec' in kept ? kept.spec : null;
  if (verb === 'new') return vmNew_status(deps, words, record, keptSpec);
  if (verb === 'protect') return vmProtect_status(name, words[3], record);
  if (verb === 'teardown') return vmTeardown_status(deps, words, name, record);
  if (verb === 'build') return vmBuild_status(deps, name, record, keptSpec);
  return null;
}

/**
 * The VMs with a ChRIS deployed on them: the one `--on` names, or every one kept.
 *
 * @param deps - The stores.
 * @param on - `--on`, when given.
 * @returns The VMs with ChRIS deployed.
 */
function chrisOnVms_list(deps: LineStatusDeps, on: string | undefined): VmRecord[] {
  return (on !== undefined ? [on] : deps.vms.names_list())
    .map((name: string): VmRecord | null => deps.vms.record_read(name))
    .filter((record): record is VmRecord => record !== null && record.chris !== undefined);
}

/** A ChRIS deployed, on a VM or a cluster, as these lines read it. */
interface ChrisDeployed {
  /** Its name, by which its jobs are known. */
  readonly name: string;
  /** Whether a porter runs beside it. */
  readonly porter: boolean;
}

/**
 * Every ChRIS deployed that `--on` may mean: a VM's, one on a cluster by its
 * own name, or the one a cluster of that name carries; all of them without it.
 *
 * @param deps - The stores.
 * @param on - `--on`, when given.
 * @returns The ChRIS.
 */
function chrisDeployed_list(deps: LineStatusDeps, on: string | undefined): ChrisDeployed[] {
  const vms: ChrisDeployed[] = chrisOnVms_list(deps, on).map((record: VmRecord): ChrisDeployed => ({ name: record.name, porter: record.chris?.porter !== undefined }));
  const store: ChrisStore | undefined = deps.chris;
  const kept: ChrisRecord[] = store === undefined ? [] : store.names_list().map((name: string): ChrisRecord | null => store.record_read(name))
    .filter((record): record is ChrisRecord => record !== null && record.target.kind === 'cluster' && record.deployed !== undefined && (on === undefined || record.name === on || record.target.name === on));
  return [...vms, ...kept.map((record: ChrisRecord): ChrisDeployed => ({ name: record.name, porter: record.porter !== undefined }))];
}

/**
 * `chris user add <name> …`, from the records.
 *
 * @param deps - The stores.
 * @param words - The line's words.
 * @returns Its standing.
 */
function chrisUserAdd_status(deps: LineStatusDeps, words: ReadonlyArray<string>): LineStatus {
  const read = options_parse(words, 4, ['--email', '--groups', '--password-file', '--on']);
  const on: string | undefined = read?.options.get('--on');
  const username: string | undefined = words[3];
  const deployed: ChrisDeployed[] = chrisDeployed_list(deps, on);
  // One add job serves a VM's every user line; the job's label names the user it adds.
  const running: string | undefined = username === undefined ? undefined : running_find(deps, deployed.map((one: ChrisDeployed): string => USER_JOBS.add(one.name)), `add ${username} `);
  if (deployed.length === 0) return running_add({ state: 'not yet', detail: on !== undefined ? `run chris deploy for ${on} first` : 'run chris deploy first' }, running);
  if (on === undefined && deployed.length > 1) return running_add({ state: 'ready', detail: `stratus runs ${deployed.length} ChRIS; add --on to say which` }, running);
  return running_add({ state: 'ready', detail: 'checks CUBE when it runs; an existing user is left unchanged' }, running);
}

/**
 * `chris plugin sync …`, from the records.
 *
 * @param deps - The stores.
 * @param words - The line's words.
 * @returns Its standing.
 */
function chrisPluginSync_status(deps: LineStatusDeps, words: ReadonlyArray<string>): LineStatus {
  const read = options_parse(words.filter((word: string): boolean => word !== '--plan'), 3, ['--ref', '--on']);
  const on: string | undefined = read?.options.get('--on');
  const deployed: ChrisDeployed[] = chrisDeployed_list(deps, on);
  const running: string | undefined = running_find(deps, deployed.map((one: ChrisDeployed): string => PLUGIN_JOBS.sync(one.name)));
  if (deployed.length === 0) return running_add({ state: 'not yet', detail: on !== undefined ? `run chris deploy for ${on} first` : 'run chris deploy first' }, running);
  if (on === undefined && deployed.length > 1) return running_add({ state: 'ready', detail: `stratus runs ${deployed.length} ChRIS; add --on to say which` }, running);
  const [only] = deployed;
  if (only === undefined || !only.porter) return running_add({ state: 'not yet', detail: `no porter on ${only?.name ?? on ?? '?'}; plugin sync needs porter's chell (chris deploy --porter)` }, running);
  return running_add({ state: 'ready', detail: 'reads the plan there when it runs; asks only if there is something to add' }, running);
}

/**
 * `chris deploy <vm> …`, `chris user add <name> …` and `chris plugin sync …`.
 *
 * @param deps - The stores.
 * @param words - The line's words.
 * @returns Its standing, or null for a verb with no state (`chris status`).
 */
async function chris_read(deps: LineStatusDeps, words: ReadonlyArray<string>): Promise<LineStatus | null> {
  const [, verb, third] = words;
  if (verb === 'deploy') {
    if (third === undefined) return null;
    return running_add(chrisDeploy_read(deps, words, third), running_find(deps, [CHRIS_JOBS.deploy(third)]));
  }
  if (verb === 'user' && third === 'add') return chrisUserAdd_status(deps, words);
  if (verb === 'plugin' && third === 'sync') return chrisPluginSync_status(deps, words);
  return null;
}

/**
 * Whether a deploy line's `--cube-host` or `--porter-host` is another than the one held: one
 * label is a name under the cluster's apps domain.
 *
 * @param asked - The option, when given.
 * @param held - The host held.
 * @returns True when it would change.
 */
function cubeHost_differs(asked: string | undefined, held: string): boolean {
  if (asked === undefined || asked === held) return false;
  return asked.includes('.') || !held.startsWith(`${asked}.`);
}

/**
 * What a deploy line would change of a ChRIS on a cluster.
 *
 * @param options - The line's options.
 * @param record - The ChRIS.
 * @param cluster - The cluster.
 * @returns Each change, as `profile minimal → complete`.
 */
function clusterDeployChanges_list(options: ReadonlyMap<string, string>, record: ChrisRecord, cluster: ClusterRecord): string[] {
  const { email = 'none', issuer = 'none' }: { email?: string; issuer?: string } = record.acme ?? {};
  const held: Array<[word: string, value: string]> = [
    ['--profile', record.profile], ['--berths', record.berths === true ? 'on' : 'off'], ['--studies', String(record.studies ?? 'shared')],
    ['--acme-email', email], ['--issuer', issuer],
  ];
  const changes: string[] = held.flatMap(([word, value]: [word: string, value: string]): string[] => {
    const asked: string = options.get(word) ?? value;
    return asked === value ? [] : [`${word.slice(2)} ${value} → ${asked}`];
  });
  for (const [flag, hostHeld] of [['--cube-host', chrisCubeHost_resolve(record, cluster)], ['--porter-host', chrisPorterHost_resolve(record, cluster)]] as Array<[string, string]>) {
    const host: string | undefined = options.get(flag);
    if (cubeHost_differs(host, hostHeld)) changes.push(`${flag.slice(2)} ${hostHeld} → ${host ?? ''}`);
  }
  return changes;
}

/**
 * A cluster's record, when this session keeps clusters and one by that name.
 *
 * @param deps - The stores.
 * @param name - The cluster.
 * @returns The record, or null.
 */
function clusterRecord_find(deps: LineStatusDeps, name: string): ClusterRecord | null {
  return deps.clusters?.record_read(name) ?? null;
}

/**
 * Whether a cluster stands built and checked.
 *
 * @param cluster - The cluster.
 * @returns True when ChRIS may go on it.
 */
function clusterVerified_is(cluster: ClusterRecord): boolean {
  return cluster.gone === undefined && cluster.steps['verify']?.state === 'done';
}

/**
 * `chris deploy <name> --on <cluster> …`, or with a cluster's own name, from
 * the records: which phase is next, or what the line would change.
 *
 * @param deps - The stores.
 * @param words - The line's words.
 * @param name - The ChRIS.
 * @returns Its standing, or null when the line is a VM's.
 */
function chrisClusterDeploy_read(deps: LineStatusDeps, words: ReadonlyArray<string>, name: string): LineStatus | null {
  const options: ReadonlyMap<string, string> = options_parse(words, 3, STRATUS_VALUE_OPTIONS['chris deploy'] ?? [])?.options ?? new Map<string, string>();
  const on: string = options.get('--on') ?? name;
  const cluster: ClusterRecord | null = clusterRecord_find(deps, on);
  if (cluster === null) return options.has('--on') ? { state: 'not yet', detail: `run cluster new ${on} first` } : null;
  if (!clusterVerified_is(cluster)) return { state: 'not yet', detail: `run cluster build ${on} first` };
  const record: ChrisRecord | null = deps.chris?.record_read(name) ?? null;
  if (record?.deployed === undefined) return { state: 'ready', detail: '' };
  const changes: string[] = clusterDeployChanges_list(options, record, cluster);
  if (changes.length > 0) return { state: 'changed', detail: changes.join(', ') };
  const next: string | null = chrisPhaseNext_find(record);
  return next === null ? { state: 'done', detail: `deployed ${record.deployed.slice(0, 10)}` } : { state: 'ready', detail: `goes on from ${next}` };
}

/**
 * `chris deploy <vm> …`, from the records.
 *
 * @param deps - The stores.
 * @param words - The line's words.
 * @param third - The VM.
 * @returns Its standing.
 */
function chrisDeploy_read(deps: LineStatusDeps, words: ReadonlyArray<string>, third: string): LineStatus {
  const onCluster: LineStatus | null = chrisClusterDeploy_read(deps, words, third);
  if (onCluster !== null) return onCluster;
  const record: VmRecord | null = deps.vms.record_read(third);
  if (record === null) return { state: 'not yet', detail: `run vm new ${third} first` };
  if (record.built === undefined || record.gone !== undefined || record.machineGone !== undefined) return { state: 'not yet', detail: `run vm build ${third} first` };
  const read = options_parse(words, 3, STRATUS_VALUE_OPTIONS['chris deploy'] ?? []);
  if (read === null) return { state: 'ready', detail: '' };
  const profile: string | undefined = read.options.get('--profile');
  if (profile !== undefined && CHRIS_PROFILES[profile] === undefined) return { state: 'ready', detail: `--profile ${profile}: one of ${Object.keys(CHRIS_PROFILES).join(', ')}` };
  if (record.chris === undefined) return { state: 'ready', detail: '' };
  const changes: string[] = [];
  const want = (word: string, kept: string | null | undefined, fallback: string | null): void => {
    const asked: string | null = read.options.get(word) ?? fallback;
    if ((asked ?? null) !== (kept ?? null)) changes.push(`${word.slice(2)} ${kept ?? 'none'} → ${asked ?? 'none'}`);
  };
  want('--profile', record.chris.profile, null);
  want('--compute', record.chris.compute, third);
  want('--host', record.chris.host, null);
  want('--porter', record.chris.porter, null);
  if (changes.length > 0) return { state: 'changed', detail: changes.join(', ') };
  if (record.chris.dns === 'waiting') return { state: 'ready', detail: `waiting on DNS for ${record.chris.host ?? ''}; a replay resumes from there` };
  // Declaring or resizing the VM changes nothing of its ChRIS: the line reads changed only for what it deploys.
  return { state: 'done', detail: `deployed ${record.chris.deployed.slice(0, 10)}` };
}

/**
 * Whether a cluster's spec was declared again after a step ended.
 *
 * @param record - The cluster's record, or null.
 * @param step - The step's record, or undefined.
 * @returns True when the step has a change to plan.
 */
function clusterStep_isStale(record: ClusterRecord | null, step: StepRecord | undefined): boolean {
  return record?.declared !== undefined && (step?.ended === undefined || record.declared > step.ended);
}

/**
 * `cluster new <name> …`, from the kept record and spec.
 *
 * @param words - The line's words.
 * @param record - The cluster's record, or null.
 * @param keptSpec - The cluster's kept spec, or null.
 * @returns Its standing.
 */
function clusterNew_status(words: ReadonlyArray<string>, record: ClusterRecord | null, keptSpec: ClusterSpec | null): LineStatus {
  const read = options_parse(words, 3, NEW_OPTIONS);
  if (read === null || record === null || keptSpec === null) return { state: 'ready', detail: '' };
  if (record.gone !== undefined) return { state: 'ready', detail: 'torn down; this line starts it over' };
  const zone: string | undefined = read.options.get('--base-domain');
  if (zone !== undefined && zone !== record.baseDomain) return { state: 'ready', detail: `--base-domain ${zone}: its names are under ${record.baseDomain}, so this line is refused` };
  const compartment: string | undefined = read.options.get('--compartment');
  if (compartment !== undefined && compartment !== record.compartmentId) return { state: 'ready', detail: `--compartment ${compartment}: it is in ${record.compartmentId ?? 'its own compartment'}, so this line is refused` };
  const sized = specOptions_apply(keptSpec, sizingOptions_pick(read.options));
  if ('error' in sized) return { state: 'ready', detail: sized.error };
  const fixed: string | null = fipsChange_check(record.name, keptSpec.fips, sized.spec.fips, fipsFixed_read(record));
  if (fixed !== null) return { state: 'ready', detail: `${fixed}; this line is refused` };
  const changes: string[] = clusterSpec_diff(keptSpec, sized.spec);
  return changes.length === 0 ? { state: 'done', detail: 'unchanged' } : { state: 'changed', detail: changes.join(', ') };
}

/**
 * `cluster plan <name>`, from the kept record.
 *
 * @param deps - The stores.
 * @param store - The cluster store.
 * @param name - The cluster.
 * @param record - The cluster's record, or null.
 * @returns Its standing.
 */
function clusterPlan_status(deps: LineStatusDeps, store: ClusterStore, name: string, record: ClusterRecord | null): LineStatus {
  if (record === null) return { state: 'not yet', detail: `run cluster new ${name} first` };
  const running: string | undefined = running_find(deps, [`${name}-plan`]);
  const planned: StepRecord | undefined = record.steps['infra-plan'];
  if (store.file_read(name, 'plan.json') === null) return running_add({ state: 'ready', detail: '' }, running);
  return running_add(clusterStep_isStale(record, planned) ? { state: 'changed', detail: 'its settings changed since it was planned' } : { state: 'done', detail: `planned${planned?.ended !== undefined ? ` ${planned.ended.slice(0, 10)}` : ''}` }, running);
}

/**
 * `cluster build <name>`, from the kept record.
 *
 * @param deps - The stores.
 * @param name - The cluster.
 * @param record - The cluster's record, or null.
 * @returns Its standing.
 */
function clusterBuild_status(deps: LineStatusDeps, name: string, record: ClusterRecord | null): LineStatus {
  if (record === null) return { state: 'not yet', detail: `run cluster new ${name} first` };
  const running: string | undefined = running_find(deps, [buildJob_id(name)]);
  const next: string | null = stepNext_find(record);
  if (next === null) return running_add(clusterStep_isStale(record, record.steps['run']) ? { state: 'changed', detail: 'its settings changed since it was built; the build plans and asks' } : { state: 'done', detail: 'every step done' }, running);
  if (record.adopted !== undefined) return running_add({ state: 'ready', detail: `adopted from ${record.adopted.from}: stratus does not build on an adopted cluster` }, running);
  return running_add({ state: 'ready', detail: `next: ${next}${next === FIRST_BILLING_STEP ? ' (bills; asks first)' : ''}` }, running);
}

/**
 * `cluster verify <name>`, from the kept record.
 *
 * @param name - The cluster.
 * @param record - The cluster's record, or null.
 * @returns Its standing.
 */
function clusterVerify_status(name: string, record: ClusterRecord | null): LineStatus {
  if (record === null) return { state: 'not yet', detail: `run cluster new ${name} first` };
  if (record.steps['run']?.state !== 'done') return { state: 'not yet', detail: `run cluster build ${name} first` };
  const verified: StepRecord | undefined = record.steps['verify'];
  if (verified?.state === 'done') return clusterStep_isStale(record, verified) ? { state: 'changed', detail: 'its settings changed since it was verified' } : { state: 'done', detail: verified.note ?? '' };
  return { state: 'ready', detail: verified?.state === 'failed' ? `last verify failed: ${verified.note ?? ''}` : '' };
}

/**
 * `cluster new <name> …`, `cluster plan <name>`, `cluster build <name>` and
 * `cluster verify <name>`, from the kept record: a spec declared again after
 * a plan, a build or a verify leaves that line changed.
 *
 * @param deps - The stores.
 * @param words - The line's words.
 * @returns Its standing, or null for a verb with no state (`cluster status`).
 */
async function cluster_read(deps: LineStatusDeps, words: ReadonlyArray<string>): Promise<LineStatus | null> {
  const [, verb, name] = words;
  if (name === undefined || deps.clusters === undefined) return null;
  const store: ClusterStore = deps.clusters;
  const record: ClusterRecord | null = store.record_read(name);
  const keptSpec: ClusterSpec | null = store.spec_read(name)?.spec ?? null;
  if (verb === 'new') return clusterNew_status(words, record, keptSpec);
  if (verb === 'plan') return clusterPlan_status(deps, store, name, record);
  if (verb === 'build') return clusterBuild_status(deps, name, record);
  if (verb === 'verify') return clusterVerify_status(name, record);
  return null;
}

/**
 * A line's words without `--yes`: who answers its questions is no part of
 * where the line stands.
 *
 * @param words - The line's words.
 * @returns The rest.
 */
function yes_drop(words: ReadonlyArray<string>): string[] {
  return words.filter((word: string): boolean => word !== '--yes' && word !== '-y');
}

/** An account whose password no file on its line gives. */
interface PasswordNeed {
  /** The account. */
  readonly username: string;
  /** The ChRIS it is on, or null when the line does not say. */
  readonly on: string | null;
}

/**
 * Whose password a line will need, when no file on the line gives it: a new
 * account's, or the admin's on a VM's first deploy (a cluster's chart makes
 * its own).
 *
 * @param deps - The stores.
 * @param words - The line's words.
 * @returns The account and the ChRIS it is on (null when the line does not say), or null when none is needed.
 */
function passwordNeed_find(deps: LineStatusDeps, words: ReadonlyArray<string>): PasswordNeed | null {
  const verb: string | undefined = words.at(1);
  const third: string | undefined = words.at(2);
  const fourth: string | undefined = words.at(3);
  if (verb === 'user' && third === 'add' && fourth !== undefined) {
    const options = options_parse(words, 4, ['--email', '--groups', '--password-file', '--on'])?.options;
    return options === undefined || options.has('--password-file') ? null : { username: fourth, on: options.get('--on') ?? null };
  }
  return verb === 'deploy' && third !== undefined ? adminNeed_find(deps, words, third) : null;
}

/**
 * Whether a deploy will need the admin's password: a VM's first, with no file for it.
 *
 * @param deps - The stores.
 * @param words - The line's words.
 * @param third - What it deploys to.
 * @returns The admin and the VM, or null.
 */
function adminNeed_find(deps: LineStatusDeps, words: ReadonlyArray<string>, third: string): PasswordNeed | null {
  const options = options_parse(words, 3, STRATUS_VALUE_OPTIONS['chris deploy'] ?? [])?.options;
  if (options === undefined || options.has('--on') || clusterRecord_find(deps, third) !== null) return null;
  if (options.has('--admin-password-file') || deps.vms.record_read(third)?.chris !== undefined) return null;
  return { username: 'chris', on: third };
}

/**
 * A `chris` line's standing, with whether the password it needs is saved.
 *
 * @param deps - The stores.
 * @param words - The line's words.
 * @returns Its standing, or null for a verb with no state.
 */
async function chrisLine_read(deps: LineStatusDeps, words: ReadonlyArray<string>): Promise<LineStatus | null> {
  const status: LineStatus | null = await chris_read(deps, words);
  const need = status === null ? null : passwordNeed_find(deps, words);
  if (status === null || need === null) return status;
  const saved: boolean = need.on !== null && (deps.passwords?.password_read(need.on, need.username) ?? null) !== null;
  return { ...status, password: saved ? 'saved' : 'asked' };
}

/**
 * The providers `play --status` asks for stratus's verbs.
 *
 * @param deps - The stores.
 * @returns One per verb.
 */
export function lineStatusProviders_make(deps: LineStatusDeps): LineStatusProvider[] {
  return [
    { verb: 'net', read: (words: ReadonlyArray<string>): Promise<LineStatus | null> => net_read(deps, yes_drop(words)) },
    { verb: 'vm', read: (words: ReadonlyArray<string>): Promise<LineStatus | null> => vm_read(deps, yes_drop(words)) },
    { verb: 'chris', read: (words: ReadonlyArray<string>): Promise<LineStatus | null> => chrisLine_read(deps, yes_drop(words)) },
    { verb: 'cluster', read: (words: ReadonlyArray<string>): Promise<LineStatus | null> => cluster_read(deps, yes_drop(words)) },
  ];
}
