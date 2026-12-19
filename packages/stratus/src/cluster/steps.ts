/**
 * @file A cluster's build steps, written once over the three drivers
 * (docs/stratus.adoc, D3): their names and order, what each asks of the
 * cloud's builder and of the installer, and the run that takes a cluster from
 * its first step not done to where it was asked to stop.
 *
 * A run is one of the core runner's jobs (`/proc/steps/<cluster>-build`): it
 * outlives the command that started it and every surface. It stops on its
 * own before the first step that bills until the operator has accepted the
 * cost, which only the foreground `cluster build` asks; and before a step
 * this session does not have yet. Every step records what later ones need in
 * the cluster's state, so a run picked up after a restart starts from the
 * first step not done and repeats nothing the cloud already holds.
 *
 * The order and the waits are `harbor-oci`'s, proven live once: the hosts
 * have 45 minutes to register, the install 120.
 *
 * Key components:
 * - BUILD_STEPS: the steps, in order, through `verify`.
 * - buildRun_make: the run from the first step not done.
 * - planRun_make: a plan against the cluster's stack, applying nothing.
 *
 * Typical usage:
 * ```ts
 * runner.job_start(STEPS_SOURCE, buildJob_id('harbor'), 'build harbor', buildRun_make('harbor', undefined, deps));
 * ```
 *
 * Dependencies: the cloud's builder, the installer, and verify's reach.
 *
 * @module
 */
import type { JobContext, JobRun } from '@fnndsc/brasa/core';

import { clusterFiles_build, filesClass_ensure, filesHandle_read } from './files.js';
import { clusterHistory_append, clusterKept_sync } from './keep.js';
import { fips_word, specInstall_derive, specNodes_build, type ClusterSpec, type SpecNode } from './spec.js';
import type { ClusterRecord, ClusterStore, StepRecord } from './state.js';
import { jobCall_make } from './teardown.js';
import { verify_run, verifyChecks_keep, type VerifyCheck } from './verify.js';
import { workersInstalled_read, workersStep_run, workersUnaccepted_count } from './workers.js';
import { infraPlan_read, planCounts_alter, plan_count, planCounts_words, type BuildCall, type CloudBuilder, type InfraOutputs, type InfraPlan, type PreflightCheck, type WaitSaid } from '../cloud/builder.js';
import type { VerifyReach } from '../commands/verify.js';
import { installRefusal_read, platformManifests_read, type Installer, type InstallerEvent, type InstallerHost, type InstallerIds, type InstallStatus, type PlatformManifest } from '../installer/installer.js';
import type { ChrisWaits, ChrisWork, HostRun } from '../kube/chris.js';
import type { KubeApi } from '../kube/kube.js';

/**
 * The build's steps, in order: the machine, up to `verify`. ChRIS on it is a
 * thing of its own (`chris deploy <name> --on <cluster>`, docs/stratus.adoc
 * d18-split); a record that still carries the steps a build once ran after
 * `verify` keeps them, and they are never read. `workers` adds the day-2
 * workers the install could not take (`workers.ts`); `cluster grow` runs it again.
 */
export const BUILD_STEPS: ReadonlyArray<string> = ['compartment', 'preflight', 'cluster', 'iso', 'infra-plan', 'infra-apply', 'files', 'dns', 'manifests', 'hosts', 'run', 'postinstall', 'workers', 'verify'];

/** The first step that bills: the run stops before it until the cost is accepted. */
export const FIRST_BILLING_STEP: string = 'infra-apply';

/** The step that adds day-2 workers: it bills for them, so the run stops before it until their cost is accepted. */
export const WORKERS_STEP: string = 'workers';

/** The steps this session has; the run stops before any other. */
export const STEPS_WRITTEN: ReadonlyArray<string> = BUILD_STEPS;

/** The task source the runs are kept in. */
export const STEPS_SOURCE: string = 'steps';

/** What the steps run over. */
export interface BuildDeps {
  readonly store: ClusterStore;
  readonly builder: CloudBuilder;
  readonly installer: Installer;
  /** How many availability domains the region has. */
  readonly zones: number;
  /** The OpenShift version a cluster is made at. */
  readonly version: string;
  /** How often a wait asks again, in milliseconds. */
  readonly pollMs: number;
  /** How long the hosts have to register, in milliseconds. */
  readonly hostsWaitMs: number;
  /** How long the install has, in milliseconds. */
  readonly installWaitMs: number;
  /** How the steps after `run` reach the installed cluster: verify's reach. */
  readonly reach?: VerifyReach;
  /** ChRIS on a built cluster (`chris deploy --on`); the real cluster's unless a test or the fake world hands its own. */
  readonly chris?: ChrisWork;
  /** How `helm` and `uv` run on the host. */
  readonly host?: HostRun;
  /** The shape a family's nodes are, which verify checks them against. */
  readonly shape_find?: (region: string, family: string) => Promise<string | null>;
  /** How long a freshly installed cluster has to pass verify, in milliseconds. */
  readonly verifyWaitMs?: number;
  readonly chrisWaits?: ChrisWaits;
}

/** How long a new cluster has to settle until verify passes: its operators go on rolling after the install says done. */
export const VERIFY_WAIT_MS: number = 30 * 60_000;

/** The waits `harbor-oci` proved, polled each minute. */
export const BUILD_WAITS: Pick<BuildDeps, 'pollMs' | 'hostsWaitMs' | 'installWaitMs'> = { pollMs: 60_000, hostsWaitMs: 45 * 60_000, installWaitMs: 120 * 60_000 };

/**
 * A run's job id.
 *
 * @param cluster - The cluster.
 * @returns `<cluster>-build`.
 */
export function buildJob_id(cluster: string): string {
  return `${cluster}-build`;
}

/**
 * A teardown's job id.
 *
 * @param cluster - The cluster.
 * @returns `<cluster>-teardown`.
 */
export function teardownJob_id(cluster: string): string {
  return `${cluster}-teardown`;
}

/**
 * The first step not done. A cluster verified before the `workers` step
 * existed has no record of it and needs none: it is passed over there until
 * `cluster grow` asks it by name.
 *
 * @param record - The cluster's state.
 * @returns The step, or null when every step is done.
 *
 * @example
 * ```ts
 * stepNext_find(record); // 'infra-apply'
 * ```
 */
export function stepNext_find(record: ClusterRecord): string | null {
  const settled: boolean = !(WORKERS_STEP in record.steps) && stepRecord_read(record, 'verify')?.state === 'done';
  return BUILD_STEPS.find((step: string): boolean => stepRecord_read(record, step)?.state !== 'done' && !(step === WORKERS_STEP && settled)) ?? null;
}

/**
 * A step's history on the record, or undefined when the record holds none: the steps are a map read by key.
 *
 * @param record - The cluster's state.
 * @param step - The step.
 * @returns Its history, or undefined.
 *
 * @example
 * ```ts
 * stepRecord_read(record, 'run')?.state; // 'done'
 * ```
 */
export function stepRecord_read(record: Pick<ClusterRecord, 'steps'>, step: string): StepRecord | undefined {
  return Object.hasOwn(record.steps, step) ? record.steps[step] : undefined;
}

/** What a step is handed. */
interface StepCall extends BuildCall {
  readonly name: string;
  readonly spec: ClusterSpec;
  readonly deps: BuildDeps;
  readonly record: () => ClusterRecord;
  readonly remember: (ids: Record<string, string>) => void;
  /** Sets the job's progress. */
  readonly progress: JobContext['progress_set'];
  /** Says what the step waits on now, and how far it has come when counted: kept on its record while it runs, and logged when it changes unless said otherwise. */
  readonly wait_say: (text: string, said?: WaitSaid) => void;
}

/**
 * Waits a poll, unless stopped.
 *
 * @param ms - How long.
 * @param signal - Stops it.
 */
function poll_wait(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) return Promise.resolve();
  return new Promise<void>((resolve: () => void): void => {
    const timer: ReturnType<typeof setTimeout> = setTimeout(resolve, ms);
    signal.addEventListener('abort', (): void => { clearTimeout(timer); resolve(); }, { once: true });
  });
}

/**
 * An id a later step needs, or why it is missing.
 *
 * @param record - The cluster's state.
 * @param key - The id.
 * @param step - The step that records it.
 * @returns The id.
 * @throws Error - When it was never recorded.
 */
function id_need(record: ClusterRecord, key: string, step: string): string {
  const value: string | undefined = record.ids[key];
  if (value === undefined) throw new Error(`no ${key} recorded: the ${step} step is not done`);
  return value;
}

/**
 * The installer's ids, or why they are missing.
 *
 * @param record - The cluster's state.
 * @returns The ids.
 */
function ids_need(record: ClusterRecord): InstallerIds {
  return { clusterId: id_need(record, 'clusterId', 'cluster'), infraEnvId: id_need(record, 'infraEnvId', 'cluster') };
}

/**
 * The installed cluster's kubeconfig, or why there is none.
 *
 * @param call - The step.
 * @returns Its text.
 */
function kubeconfig_need(call: StepCall): string {
  const text: string | null = call.deps.store.secret_read(call.name, 'kubeconfig');
  if (text === null) throw new Error('no kubeconfig on this host: the run step is not done');
  return text;
}

/**
 * Resolves the installer role (`master` or `worker`) expected for a host from the spec's node list.
 *
 * @param nodes - The spec's expected nodes.
 * @param hostName - The host's name.
 * @returns The expected role.
 */
function hostRole_resolve(nodes: ReadonlyArray<SpecNode>, hostName: string): 'master' | 'worker' {
  return nodes.find((node: SpecNode): boolean => node.name === hostName)?.role === 'worker' ? 'worker' : 'master';
}

/**
 * Marks a newly registered installer host as assigned and logs its registration.
 *
 * @param call - The step call.
 * @param assigned - The set of host ids already assigned a role.
 * @param host - The registered host.
 * @param role - The role assigned to the host.
 */
function hostRegistered_record(call: StepCall, assigned: Set<string>, host: InstallerHost, role: 'master' | 'worker'): void {
  assigned.add(host.id);
  call.log(`${host.name} registered${host.zone !== '' ? ` in ${host.zone}` : ''} · role ${role}`);
}
/**
 * The `files` step: the cluster's file store, its file system kept outside the cluster's stack (`files.ts`).
 *
 * @param call - The step.
 * @returns The step's note.
 */
function filesStep_run(call: StepCall): Promise<string> {
  return clusterFiles_build({ name: call.name, log: call.log, signal: call.signal, builder: call.deps.builder, store: call.deps.store });
}

/**
 * The `postinstall` step: the file store's StorageClass, when the build mounted one.
 *
 * @param call - The step.
 * @returns The step's note.
 * @throws {Error} When the session cannot reach the cluster.
 */
async function postinstallStep_run(call: StepCall): Promise<string> {
  const record: ClusterRecord = call.record();
  if (filesHandle_read(record) === undefined) return 'nothing to do after the install on this cloud';
  if (call.deps.reach === undefined) throw new Error('this session cannot reach a cluster');
  return filesClass_ensure(call.deps.reach.kube_make(kubeconfig_need(call)), record);
}

/**
 * The `workers` step: the day-2 workers, over the cluster through its kubeconfig.
 *
 * @param call - The step.
 * @returns The step's note.
 */
function workersStep_make(call: StepCall): Promise<string> {
  return workersStep_run({
    name: call.name, spec: call.spec, store: call.deps.store, builder: call.deps.builder, installer: call.deps.installer,
    kube_make: (): KubeApi => {
      if (call.deps.reach === undefined) throw new Error('this session cannot reach a cluster');
      return call.deps.reach.kube_make(kubeconfig_need(call));
    },
    log: call.log, signal: call.signal,
    pollMs: call.deps.pollMs, hostsWaitMs: call.deps.hostsWaitMs, installWaitMs: call.deps.installWaitMs,
    progress_set: (current: number, total: number): void => { call.progress({ current, total, unit: 'nodes' }); },
  });
}

/** Each step's work. */
const STEP_WORK: Readonly<Record<string, (call: StepCall) => Promise<string>>> = {
  compartment: async (call: StepCall): Promise<string> => {
    const record: ClusterRecord = call.record();
    if (record.compartmentId !== undefined) return `in ${record.compartmentId}`;
    if (call.deps.builder.compartment_ensure === undefined) throw new Error('this cloud cannot make a compartment: name one with cluster new --compartment <id>');
    const own = await call.deps.builder.compartment_ensure({ cluster: call.name, region: record.region }, call);
    call.deps.store.record_update(call.name, (current: ClusterRecord): void => { current.compartmentId = own.id; });
    return `${own.made ? 'made' : 'found'} clusters/${call.name}: ${own.id}`;
  },
  preflight: async (call: StepCall): Promise<string> => {
    const record: ClusterRecord = call.record();
    const checks: PreflightCheck[] = await call.deps.builder.preflight({ cluster: call.name, spec: call.spec, region: record.region, baseDomain: record.baseDomain, compartmentId: record.compartmentId ?? '' }, call);
    const failed: PreflightCheck[] = checks.filter((check: PreflightCheck): boolean => !check.ok);
    if (failed.length > 0) throw new Error(`preflight: ${failed.map((check: PreflightCheck): string => `${check.name}: ${check.note}`).join('; ')}`);
    return `${checks.length} checks pass`;
  },
  cluster: async (call: StepCall): Promise<string> => {
    const record: ClusterRecord = call.record();
    if (record.ids['clusterId'] !== undefined) return `already made: ${record.ids['clusterId']}`;
    const made = await call.deps.installer.cluster_create({ name: call.name, baseDomain: record.baseDomain, version: call.deps.version, controlPlaneCount: call.spec.controlPlane.count, fips: call.spec.fips });
    call.remember({ clusterId: made.clusterId, infraEnvId: made.infraEnvId });
    call.log(`installer: cluster ${made.clusterId}, infra-env ${made.infraEnvId}, FIPS ${fips_word(call.spec.fips)}`);
    return `cluster ${made.clusterId}`;
  },
  iso: async (call: StepCall): Promise<string> => {
    const record: ClusterRecord = call.record();
    const image = await call.deps.installer.isoUrl_get(ids_need(record));
    const stored = await call.deps.builder.iso_store({ cluster: call.name, url: image.url, region: record.region, compartmentId: record.compartmentId ?? '' }, call);
    call.remember({ isoObject: stored.object, isoExpires: stored.expires, isoLinkId: stored.linkId });
    // The link opens the image to anyone holding it: a secret, kept on the host.
    call.deps.store.secret_write(call.name, 'iso-link', stored.link);
    return `${stored.object}, linked until ${stored.expires.slice(0, 10)}`;
  },
  'infra-plan': async (call: StepCall): Promise<string> => {
    const record: ClusterRecord = call.record();
    // The install's spec: the control plane alone, every worker left to the `workers` step; the count installed is pinned.
    const install: ClusterSpec = specInstall_derive(call.spec, workersInstalled_read(record, call.spec));
    const plan: InfraPlan = await call.deps.builder.infra_plan({
      cluster: call.name, spec: install, region: record.region, isoObject: id_need(record, 'isoObject', 'iso'),
      baseDomain: record.baseDomain, isoLink: call.deps.store.secret_read(call.name, 'iso-link') ?? '',
      ...(record.compartmentId !== undefined ? { compartmentId: record.compartmentId } : {}),
      ...(record.ids['stackRef'] !== undefined ? { stackRef: record.ids['stackRef'] } : {}),
    }, call);
    const counts = plan_count(plan);
    call.deps.store.file_write(call.name, 'plan.json', `${JSON.stringify(plan, null, 2)}\n`);
    call.remember({ planRef: plan.ref, installWorkers: String(install.workers.count), ...(plan.stackRef !== undefined ? { stackRef: plan.stackRef } : {}) });
    if (planCounts_alter(counts)) throw new Error(`the plan would change existing resources (${planCounts_words(counts)}); nothing was applied`);
    return planCounts_words(counts);
  },
  'infra-apply': async (call: StepCall): Promise<string> => {
    const record: ClusterRecord = call.record();
    if (record.ids['appliedAt'] !== undefined) return `already applied: ${record.ids['stackRef'] ?? ''}`;
    const text: string | null = call.deps.store.file_read(call.name, 'plan.json');
    if (text === null) throw new Error('no plan recorded: the infra-plan step is not done');
    const plan: InfraPlan = infraPlan_read(text, `${call.name}: plan.json`);
    const outputs: InfraOutputs = await call.deps.builder.infra_apply({ cluster: call.name, plan, region: record.region, ...(record.ids['stackRef'] !== undefined ? { stackRef: record.ids['stackRef'] } : {}) }, call);
    call.remember({ stackRef: outputs.stackRef, apiIp: outputs.apiIp, apiIntIp: outputs.apiIntIp, appsIp: outputs.appsIp, appliedAt: new Date().toISOString() });
    // The manifests the stack made, for the manifests step, kept with the cluster.
    call.deps.store.file_write(call.name, 'manifests.json', `${JSON.stringify(outputs.manifests, null, 2)}\n`);
    return `${plan_count(plan).create} created; billing since ${new Date().toISOString().slice(0, 16)}`;
  },
  // The file store: its file system kept outside the cluster's stack, its mount in the cluster's network (files.ts).
  files: filesStep_run,
  dns: async (call: StepCall): Promise<string> => {
    const record: ClusterRecord = call.record();
    const outputs: InfraOutputs = { stackRef: id_need(record, 'stackRef', 'infra-apply'), apiIp: id_need(record, 'apiIp', 'infra-apply'), apiIntIp: id_need(record, 'apiIntIp', 'infra-apply'), appsIp: id_need(record, 'appsIp', 'infra-apply'), manifests: [] };
    const names: string[] = await call.deps.builder.dns_upsert({ cluster: call.name, baseDomain: record.baseDomain, outputs, compartmentId: record.compartmentId ?? '', region: record.region }, call);
    return `${names.length} records`;
  },
  manifests: async (call: StepCall): Promise<string> => {
    const text: string | null = call.deps.store.file_read(call.name, 'manifests.json');
    if (text === null) throw new Error('no manifests recorded: the infra-apply step is not done');
    const manifests: PlatformManifest[] = platformManifests_read(text, `${call.name}: manifests.json`);
    await call.deps.installer.manifests_upload(ids_need(call.record()), manifests);
    call.log(`sent ${manifests.map((manifest: PlatformManifest): string => manifest.name).join(', ')}`);
    return `${manifests.length} platform manifests sent`;
  },
  hosts: async (call: StepCall): Promise<string> => {
    const ids: InstallerIds = ids_need(call.record());
    // The machines the install takes: day-2 workers register later, with an infra-env of their own.
    const nodes: SpecNode[] = specNodes_build(call.name, specInstall_derive(call.spec, workersInstalled_read(call.record(), call.spec)), call.deps.zones);
    const deadline: number = Date.now() + call.deps.hostsWaitMs;
    const assigned: Set<string> = new Set();
    let seen: number = -1;
    while (!call.signal.aborted) {
      const hosts: InstallerHost[] = await call.deps.installer.hosts_list(ids);
      for (const host of hosts.filter((entry: InstallerHost): boolean => !assigned.has(entry.id))) {
        const role: 'master' | 'worker' = hostRole_resolve(nodes, host.name);
        if (host.role !== role) await call.deps.installer.role_set(ids, host, role);
        hostRegistered_record(call, assigned, host, role);
      }
      const ready: number = hosts.filter((host: InstallerHost): boolean => host.ready).length;
      if (ready !== seen) { call.progress({ current: ready, total: nodes.length, unit: 'nodes' }); seen = ready; }
      call.wait_say(`waiting for discovery: ${String(hosts.length)} of ${String(nodes.length)} hosts registered, ${String(ready)} ready`);
      // Every host registered and passing the installer's checks (Assisted: `known`).
      if (hosts.length >= nodes.length && ready >= nodes.length) return `${hosts.length} of ${nodes.length} hosts registered and ready`;
      if (Date.now() >= deadline) throw new Error(`${hosts.length} of ${nodes.length} hosts registered, ${ready} ready, after ${Math.round(call.deps.hostsWaitMs / 60_000)} minutes`);
      await poll_wait(call.deps.pollMs, call.signal);
    }
    return 'stopped while waiting for hosts';
  },
  run: async (call: StepCall): Promise<string> => {
    const record: ClusterRecord = call.record();
    const ids: InstallerIds = ids_need(record);
    const deadline: number = Date.now() + call.deps.installWaitMs;
    let last: number = -1;
    while (!call.signal.aborted) {
      const status: InstallStatus = await call.deps.installer.install_status(ids);
      // The installer says when the cluster is ready; the install starts then, once.
      if (status.state === 'ready' && call.record().ids['installStarted'] === undefined) {
        await call.deps.installer.install_start(ids);
        call.remember({ installStarted: new Date().toISOString() });
        call.log('install started');
        continue;
      }
      // Started, then back to ready or insufficient: the installer refused it, and its event log says why. Never a wait.
      if (Object.hasOwn(call.record().ids, 'installStarted') && (status.state === 'ready' || status.phase === 'insufficient')) await installRefusal_throw(call, ids, status);
      if (status.percent !== last) { call.progress({ current: status.percent, total: 100 }); last = status.percent; }
      call.wait_say(`install ${String(status.percent)}% · ${status.note}`);
      if (status.state === 'installed') {
        call.deps.store.secret_write(call.name, 'kubeconfig', await call.deps.installer.kubeconfig_get(ids));
        call.deps.store.secret_write(call.name, 'kubeadmin-password', `${(await call.deps.installer.credentials_get(ids)).password}\n`);
        return 'installed; the kubeconfig and the kubeadmin password are saved on this host';
      }
      if (status.state === 'error') throw new Error(`the install failed: ${status.note}`);
      if (Date.now() >= deadline) throw new Error(`the install was at ${status.percent}% after ${Math.round(call.deps.installWaitMs / 60_000)} minutes`);
      await poll_wait(call.deps.pollMs, call.signal);
    }
    return 'stopped while installing';
  },
  postinstall: postinstallStep_run,
  // The day-2 workers: what the install could not take, and what `cluster grow` adds (workers.ts).
  workers: workersStep_make,
  verify: async (call: StepCall): Promise<string> => {
    if (call.deps.reach === undefined) throw new Error('this session cannot reach a cluster');
    const reach: VerifyReach = call.deps.reach;
    const record: ClusterRecord = call.record();
    const kube = reach.kube_make(kubeconfig_need(call));
    const shape: string | null = call.deps.shape_find === undefined ? null : await call.deps.shape_find(record.region, call.spec.family).catch((): null => null);
    const deadline: number = Date.now() + (call.deps.verifyWaitMs ?? VERIFY_WAIT_MS);
    while (!call.signal.aborted) {
      const checks: VerifyCheck[] = await verify_run({
        kube, resolve: reach.resolve, https_status: reach.https_status, cluster: call.name, baseDomain: record.baseDomain, shape,
        expectedNodes: call.spec.controlPlane.count + call.spec.workers.count,
        addresses: { api: record.ids['apiIp'], apiInt: record.ids['apiIntIp'], apps: record.ids['appsIp'] },
        // The build runs under the tasks tier, so the volume probe may write.
        probe: true, probeTimeoutMs: reach.probeTimeoutMs, pollMs: reach.pollMs, signal: call.signal,
        fileStore: filesHandle_read(record) !== undefined,
      });
      const summary: string = verifyChecks_keep(call.deps.store, call.name, checks);
      const failed: VerifyCheck[] = checks.filter((check: VerifyCheck): boolean => check.ok === false);
      if (failed.length === 0) return summary;
      const why: string = failed.map((check: VerifyCheck): string => `${check.name}: ${check.detail}`).join('; ');
      if (Date.now() >= deadline) throw new Error(`${summary} after ${Math.round((call.deps.verifyWaitMs ?? VERIFY_WAIT_MS) / 60_000)} minutes: ${why}`);
      call.log(`${summary}; the cluster may still be settling, checking again: ${why}`);
      await poll_wait(call.deps.pollMs, call.signal);
    }
    return 'stopped while verifying';
  },
};

/** How many of the installer's latest events a refused install is read from. */
const REFUSAL_EVENTS: number = 50;

/**
 * Fails the run step on an install the installer put back after it started:
 * the reason is the installer's own, from its event log
 * ({@link installRefusal_read}). The start is forgotten, so the next
 * `cluster build` starts the install again.
 *
 * @param call - The run step's call.
 * @param ids - The installer's ids.
 * @param status - Where the installer says the cluster stands now.
 * @throws {Error} Always: why the install stopped.
 */
async function installRefusal_throw(call: StepCall, ids: InstallerIds, status: InstallStatus): Promise<never> {
  // When the install was started, as recorded: the caller holds it there.
  const started: string = call.record().ids['installStarted'];
  const back: string = status.phase === 'insufficient' ? 'insufficient' : 'ready';
  const reason: string | null = installRefusal_read(await call.deps.installer.events_list(ids, REFUSAL_EVENTS).catch((): InstallerEvent[] => []), started);
  call.deps.store.record_update(call.name, (record: ClusterRecord): void => { delete record.ids['installStarted']; });
  const again: string = `run cluster build ${call.name} to start the install again`;
  throw new Error(reason === null
    ? `the installer put the cluster back to ${back} after the install started, and its event log does not say why; ${again}`
    : `the installer refused the install and put the cluster back to ${back}: ${reason}; fix that, then ${again}`);
}

/**
 * Records a step's state.
 *
 * @param store - The clusters.
 * @param name - The cluster.
 * @param step - The step.
 * @param change - What changed.
 */
function step_record(store: ClusterStore, name: string, step: string, change: StepRecord): void {
  store.record_update(name, (record: ClusterRecord): void => { record.steps[step] = { ...record.steps[step], ...change }; });
}

/**
 * Validates that a cluster can start a build run and returns its parsed spec.
 *
 * @param name - The cluster's name.
 * @param store - The cluster store.
 * @returns The cluster's spec.
 * @throws {Error} When the spec does not read or the cluster was adopted or torn down.
 */
function buildStart_validate(name: string, store: ClusterStore): ClusterSpec {
  const spec: ClusterSpec | null = store.spec_read(name)?.spec ?? null;
  if (spec === null) throw new Error(`${name}: its spec.yaml cannot be read`);
  if (store.record_read(name)?.adopted !== undefined) throw new Error(`${name} was adopted: stratus does not build on an adopted cluster`);
  if (store.record_read(name)?.gone !== undefined) throw new Error(`${name} was torn down: run cluster new to make a new one`);
  return spec;
}

/**
 * Keeps what a running step waits on (and how far it has come, when counted) on its record, and logs the line unless
 * the step keeps it off the log; a line said again unchanged does nothing.
 *
 * @param store - The cluster store.
 * @param name - The cluster's name.
 * @param step - The step's name.
 * @param text - What it waits on, in a line.
 * @param said - How far, and whether the line is logged.
 * @param context - The job context.
 */
function stepWait_say(store: ClusterStore, name: string, step: string, text: string, said: WaitSaid, context: JobContext): void {
  if (store.record_read(name)?.steps[step]?.waiting === text) return;
  store.record_update(name, (record: ClusterRecord): void => {
    const kept: StepRecord = { ...(record.steps[step] ?? { state: 'running' }), waiting: text };
    if (said.progress !== undefined) kept.progress = said.progress;
    record.steps[step] = kept;
  });
  if (said.logged !== false) context.log_write(`${step}: ${text}`);
}

/**
 * Marks a build step as running in the job context and cluster store, and constructs its `StepCall`.
 *
 * @param name - The cluster's name.
 * @param step - The step's name.
 * @param spec - The cluster's spec.
 * @param deps - The build dependencies.
 * @param context - The job context.
 * @returns The `StepCall` handed to `STEP_WORK[step]`.
 */
function stepCall_start(name: string, step: string, spec: ClusterSpec, deps: BuildDeps, context: JobContext): StepCall {
  context.data_set('step', step);
  // A step started again says nothing of what it waited on before: its wait is said afresh.
  deps.store.record_update(name, (record: ClusterRecord): void => {
    const kept: StepRecord = { ...(record.steps[step] ?? { state: 'not done' }), state: 'running', started: new Date().toISOString() };
    delete kept.waiting;
    delete kept.progress;
    record.steps[step] = kept;
  });
  context.log_write(`${step}: started`);
  return {
    name, spec, deps,
    log: (line: string): void => context.log_write(`${step}: ${line}`),
    signal: context.signal,
    record: (): ClusterRecord => deps.store.record_read(name) as ClusterRecord,
    remember: (ids: Record<string, string>): void => { deps.store.record_update(name, (current: ClusterRecord): void => { Object.assign(current.ids, ids); }); },
    progress: (progress): void => context.progress_set(progress),
    wait_say: (text: string, said: WaitSaid = {}): void => { stepWait_say(deps.store, name, step, text, said, context); },
  };
}

/**
 * Records a step failure in the cluster store and rethrows a step-prefixed error.
 *
 * @param store - The cluster store.
 * @param name - The cluster's name.
 * @param step - The step's name.
 * @param error - The error thrown by the step.
 * @throws {Error} Always throws the step-prefixed error.
 */
function stepFailure_throw(store: ClusterStore, name: string, step: string, error: unknown): never {
  const reason: string = error instanceof Error ? error.message : String(error);
  step_record(store, name, step, { state: 'failed', ended: new Date().toISOString(), note: reason });
  throw new Error(`${step}: ${reason}`);
}

/**
 * Records the outcome of a finished build step and reports whether the build loop should continue.
 *
 * @param store - The cluster store.
 * @param name - The cluster's name.
 * @param step - The step's name.
 * @param note - The step's completion note.
 * @param through - The last step requested, or undefined.
 * @param context - The job context.
 * @returns True when the build loop should continue to the next step.
 */
function stepOutcome_record(
  store: ClusterStore,
  name: string,
  step: string,
  note: string,
  through: string | undefined,
  context: JobContext,
): boolean {
  if (context.signal.aborted) {
    step_record(store, name, step, { state: 'not done', note: 'stopped when asked' });
    return false;
  }
  step_record(store, name, step, { state: 'done', ended: new Date().toISOString(), note });
  context.log_write(`${step}: done · ${note}`);
  if (step === through) {
    context.data_set('stoppedBefore', stepNext_find(store.record_read(name) as ClusterRecord) ?? '');
    return false;
  }
  return true;
}

/**
 * Checks whether the next step can run now, or logs why the build stops before it.
 *
 * @param step - The next step name, or null when all steps are done.
 * @param name - The cluster's name.
 * @param record - The cluster's record.
 * @param context - The job context.
 * @param deps - What the steps run over: the clusters, which say with the spec whether day-2 workers wait on the operator.
 * @param spec - The cluster's spec.
 * @returns True when `step` is non-null and ready to run.
 */
function stepGate_check(step: string | null, name: string, record: ClusterRecord, context: JobContext, deps: BuildDeps, spec: ClusterSpec): step is string {
  if (step === null) { context.log_write('every step is done'); return false; }
  if (!STEPS_WRITTEN.includes(step)) {
    context.log_write(`stopping before ${step}: this version of stratus cannot run it`);
    context.data_set('stoppedBefore', step);
    return false;
  }
  if (step === FIRST_BILLING_STEP && record.billingAccepted === undefined) {
    context.log_write(`stopping before ${step}: it starts billing and needs your yes (cluster build ${name})`);
    context.data_set('stoppedBefore', step);
    return false;
  }
  const unaccepted: number = step === WORKERS_STEP ? workersUnaccepted_count(deps.store, record, spec) : 0;
  if (unaccepted > 0) {
    context.log_write(`stopping before ${step}: ${String(unaccepted)} day-2 worker${unaccepted === 1 ? '' : 's'} would bill and need${unaccepted === 1 ? 's' : ''} your yes (cluster build ${name})`);
    context.data_set('stoppedBefore', step);
    return false;
  }
  return true;
}

/**
 * The run that builds a cluster from its first step not done. Its start and
 * its end each add a line to the cluster's history, and its end writes the
 * cluster's keep to the tenancy (`cluster/keep.ts`): its spec, its lock, what
 * it keeps and its history, so a rebuild can start from any host.
 *
 * @param name - The cluster.
 * @param through - The last step to run; absent, as far as this session's steps go.
 * @param deps - What the steps run over.
 * @returns The job's work.
 */
export function buildRun_make(name: string, through: string | undefined, deps: BuildDeps): JobRun {
  return async (context: JobContext): Promise<void> => {
    const spec: ClusterSpec = buildStart_validate(name, deps.store);
    const begun: ClusterRecord | null = deps.store.record_read(name);
    if (begun === null) throw new Error(`${name}: no such cluster`);
    const first: string | null = stepNext_find(begun);
    clusterHistory_append(deps.store, name, `build started${first === null ? '' : ` at ${first}`}`);
    // The keep is written with a stop of its own: a build stopped part way still keeps what it did.
    const keepCall: BuildCall = { ...jobCall_make(context), signal: new AbortController().signal };
    try {
      await buildSteps_run(name, through, deps, spec, context);
    } catch (error: unknown) {
      const failed: string | null = stepNow_find(deps.store, name);
      clusterHistory_append(deps.store, name, `build failed${failed === null ? '' : ` at ${failed}`}`);
      await clusterKept_sync(keepCall, deps.store, deps.builder, name);
      throw error;
    }
    const next: string | null = stepNow_find(deps.store, name);
    clusterHistory_append(deps.store, name, next === null ? 'build ended: every step done' : `build stopped before ${next}`);
    await clusterKept_sync(keepCall, deps.store, deps.builder, name);
  };
}

/**
 * The cluster's first step not done, read now.
 *
 * @param store - The clusters.
 * @param name - The cluster.
 * @returns The step, or null when every step is done or the record is gone.
 */
function stepNow_find(store: ClusterStore, name: string): string | null {
  const record: ClusterRecord | null = store.record_read(name);
  return record === null ? null : stepNext_find(record);
}

/**
 * A build's steps, run in order from the first not done until one stops the run.
 *
 * @param name - The cluster.
 * @param through - The last step to run, if given.
 * @param deps - What the steps run over.
 * @param spec - Its spec.
 * @param context - The task.
 * @throws {Error} When a step fails, named by its step.
 */
async function buildSteps_run(name: string, through: string | undefined, deps: BuildDeps, spec: ClusterSpec, context: JobContext): Promise<void> {
  for (;;) {
    if (context.signal.aborted) return;
    const record: ClusterRecord | null = deps.store.record_read(name);
    if (record === null) throw new Error(`${name}: no such cluster`);
    const step: string | null = stepNext_find(record);
    if (!stepGate_check(step, name, record, context, deps, spec)) return;
    const call: StepCall = stepCall_start(name, step, spec, deps, context);
    let note: string;
    try {
      note = await (STEP_WORK[step] as (call: StepCall) => Promise<string>)(call);
    } catch (error: unknown) {
      stepFailure_throw(deps.store, name, step, error);
    }
    if (!stepOutcome_record(deps.store, name, step, note, through, context)) return;
  }
}

/**
 * The run that plans a cluster against its stack and records the plan:
 * an adopted cluster's, or a built one's re-plan. It applies nothing.
 *
 * @param name - The cluster.
 * @param builder - The cloud's build half.
 * @param store - The clusters.
 * @returns The job's work.
 */
export function planRun_make(name: string, builder: CloudBuilder, store: ClusterStore): JobRun {
  return async (context: JobContext): Promise<void> => {
    const record: ClusterRecord | null = store.record_read(name);
    const spec: ClusterSpec | null = store.spec_read(name)?.spec ?? null;
    if (record === null || spec === null) throw new Error(`${name}: no such cluster, or its spec.yaml cannot be read`);
    const stackRef: string | undefined = record.ids['stackRef'];
    if (stackRef === undefined) throw new Error(`${name}: no stack yet`);
    // Planned at the install's spec: day-2 workers stand in stacks of their own, never the cluster's.
    const plan: InfraPlan = await builder.infra_plan(
      { cluster: name, spec: specInstall_derive(spec, workersInstalled_read(record, spec)), region: record.region, isoObject: record.ids['isoObject'] ?? '', stackRef },
      { log: (line: string): void => context.log_write(line), signal: context.signal },
    );
    if (context.signal.aborted) return;
    store.file_write(name, 'plan.json', `${JSON.stringify(plan, null, 2)}\n`);
    const counts = plan_count(plan);
    context.log_write(`plan: ${planCounts_words(counts)}`);
  };
}
