/**
 * @file What the TD controller draws of a cluster, read from the host
 * (docs/stratus.adoc, D13): its condition in one word, whether money runs,
 * what it is (built here, adopted, found in the tenancy) and what is refused
 * on it, its spec, each step with its times, the build's task while it
 * runs, the last plan counted with drift apart, and the last verify check by
 * check. Nothing here asks the cloud: `cluster status` adds the live counts
 * and the cost, and a build's state event carries this alone. SERVING is read
 * from the ChRIS that stand on the cluster, kept beside it by name.
 *
 * Key components:
 * - condition_derive: where a cluster stands in one word.
 * - clusterReadout_build, clusterSummary_read: what the controller draws.
 * - clusterChris_read: the ChRIS on a cluster.
 *
 * Typical usage:
 * ```ts
 * const summary: ClusterSummary = clusterSummary_read(store, clustersPath, cluster);
 * ```
 *
 * Dependencies: the cluster's store and the ChRIS kept beside it; the core's runner for the task.
 *
 * @module
 */
import * as fs from 'fs';
import * as path from 'path';

import { runner_get, type JobRecord } from '@fnndsc/brasa/core';
import { taskState_isOver, type ClusterCondition, type ClusterSummary, type FoundationChris, type PlanSummary, type VerifyCheckModel } from '@fnndsc/menu';

import { filesHandle_read } from './files.js';
import type { ClusterRecord, ClusterStore, TeardownStepRecord } from './state.js';
import { BUILD_STEPS, buildJob_id, FIRST_BILLING_STEP, stepNext_find, STEPS_SOURCE, teardownJob_id } from './steps.js';
import { VERIFY_FILE, verifyKept_read, verifyUnread_check, type VerifyKept } from './verify.js';
import { lastDone_find, type ShownCluster, type StepState } from './view.js';
import { CHRIS_JOBS } from '../chris/deploy.js';
import { chrisOn_list, chrisStore_beside, foundationChris_model } from '../chris/store.js';
import { infraPlan_read, plan_count, TEARDOWN_STEPS, type InfraPlan, type PlanRow, type TeardownStep } from '../cloud/builder.js';
import { lock_read, lockKept_is } from '../kept/lock.js';
import { ReadRefusal } from '../read.js';

export { VERIFY_FILE, type VerifyKept };

/** The parts of a summary the controller draws, beyond the tile's glance. */
export type ClusterReadout = Required<Pick<ClusterSummary, 'condition' | 'billing' | 'origin' | 'protected' | 'lock' | 'teardownRefused' | 'folder' | 'refused' | 'region' | 'compartment' | 'gone' | 'teardown' | 'spec' | 'next' | 'billingStep' | 'running' | 'plan' | 'verify' | 'asking' | 'chris' | 'cubeHost' | 'porterHost' | 'fileStore' | 'filesKept'>>;

/**
 * Whether a teardown stopped part way: steps done, the record not yet gone, no task running.
 *
 * @param record - The cluster's record.
 * @returns Whether it is partly torn.
 */
function partlyTorn_is(record: ClusterRecord | null): boolean {
  return record !== null && record.gone === undefined && record.teardown !== undefined && Object.values(record.teardown.steps).some((step): boolean => step.state === 'done');
}

/**
 * The teardown's steps for the model, in the order they run: each where it stands, or `not done`.
 *
 * @param record - The cluster's record.
 * @returns The teardown, or null when none has started.
 */
export function teardownSummary_build(record: ClusterRecord | null): NonNullable<ClusterSummary['teardown']> | null {
  if (record?.teardown === undefined) return null;
  const kept = record.teardown.steps;
  return {
    started: record.teardown.started,
    steps: TEARDOWN_STEPS.map((name: TeardownStep) => {
      const step: TeardownStepRecord | undefined = Object.hasOwn(kept, name) ? kept[name] : undefined;
      return { name, state: step?.state ?? 'not done', started: step?.started ?? null, ended: step?.ended ?? null, note: step?.note ?? null, waiting: step?.state === 'running' ? step.waiting ?? null : null };
    }),
  };
}

/**
 * A step's state, as kept or as the cloud attests it.
 *
 * @param cluster - The cluster.
 * @param name - The step.
 * @returns Its state, or `not done`.
 */
function stepState_read(cluster: ShownCluster, name: string): string {
  return cluster.steps.find((step: StepState): boolean => step.name === name)?.state ?? 'not done';
}

/** The task running on a cluster: its build, or its teardown. */
export type ClusterRun = 'build' | 'teardown';

/**
 * Which task a job is, when it still runs.
 *
 * @param job - The cluster's build or teardown job, when one was ever started.
 * @returns The task, or null when none runs.
 */
export function clusterRun_derive(job: JobRecord | undefined): ClusterRun | null {
  if (job === undefined || taskState_isOver(job.state)) return null;
  return job.id.endsWith('-teardown') ? 'teardown' : 'build';
}

/**
 * Whether a cluster with completed steps halted before the first billing step started.
 *
 * @param record - Its state on the host, or null.
 * @returns True when the build is still in the pre-billing phase (`PLANNED`).
 */
function beforeBilling_is(record: ClusterRecord | null): boolean {
  if (record === null || record.steps[FIRST_BILLING_STEP]?.started !== undefined) return false;
  const next: string | null = stepNext_find(record);
  return next !== null && BUILD_STEPS.indexOf(next) <= BUILD_STEPS.indexOf(FIRST_BILLING_STEP);
}

/**
 * Derives a cluster's condition from its completed steps when no task or question is active.
 *
 * @param cluster - The cluster.
 * @param record - Its state on the host, or null.
 * @param serving - Whether a ChRIS on it passed its smoke journey.
 * @returns The condition (`SERVING`, `UP`, `PLANNED`, `PARTLY BUILT`, or `SIZING`).
 */
function haltedCondition_derive(cluster: ShownCluster, record: ClusterRecord | null, serving: boolean): ClusterCondition {
  if (stepState_read(cluster, 'run') === 'done') return serving ? 'SERVING' : 'UP';
  // Adopted from the tenancy with its machines live: up, as the cloud said when it was found.
  if (record?.adopted?.from === 'the tenancy' && stepState_read(cluster, FIRST_BILLING_STEP) === 'done') return 'UP';
  // The build halted between steps: before anything bills (PLANNED) or after (PARTLY BUILT); the word is the build's, never the machines'.
  // Once the billing step has started (stopped, killed or failed part way), something it made may stand and bill: never PLANNED.
  if (cluster.steps.some((step: StepState): boolean => step.state === 'done')) return beforeBilling_is(record) ? 'PLANNED' : 'PARTLY BUILT';
  return 'SIZING';
}

/**
 * Where a cluster stands in one word.
 *
 * @param cluster - The cluster.
 * @param record - Its state on the host, or null for one found in the tenancy.
 * @param running - The task running on it (its build, or its teardown), or null.
 * @param asking - Whether the engine waits on a question about it.
 * @param serving - Whether a ChRIS on it passed its smoke journey (its record's, never a build step's).
 * @returns The condition.
 *
 * @example
 * ```ts
 * condition_derive(cluster, record, null, false, true); // 'SERVING' once its build ran
 * ```
 */
export function condition_derive(cluster: ShownCluster, record: ClusterRecord | null, running: ClusterRun | null, asking: boolean, serving: boolean = false): ClusterCondition {
  // A teardown under way is said before anything else: the record says gone only once it ends.
  if (running === 'teardown') return 'TEARING DOWN';
  if (record?.gone !== undefined) return 'GONE';
  // A teardown that stopped with steps done: said as such, before the build's steps, which still read done.
  if (partlyTorn_is(record)) return 'PARTLY TORN';
  // A found cluster keeps no steps here: the cloud said whether its machines live, its stack stands, or nothing is left.
  if (cluster.origin === 'found') return cluster.found?.condition ?? 'PARTLY BUILT';
  if (asking) return 'ASKING';
  if (running === 'build' || cluster.steps.some((step: StepState): boolean => step.state === 'running')) return 'BUILDING';
  if (cluster.steps.some((step: StepState): boolean => step.state === 'failed')) return 'FAILED';
  return haltedCondition_derive(cluster, record, serving);
}

/**
 * The verbs refused on a cluster, with why, in the words the verbs refuse with.
 *
 * @param cluster - The cluster.
 * @param record - Its state on the host, or null.
 * @returns By verb.
 */
export function refusals_derive(cluster: ShownCluster, record: ClusterRecord | null): Record<string, string> {
  // What the cluster is refuses a verb; the session's mode (READ asks the password, or holds) is the surface's to draw, never carried here.
  if (cluster.origin === 'found') {
    // Nothing left but its tag: there is nothing to plan, verify or build on, and teardown removes the tag's carriers.
    if (cluster.found?.condition === 'GONE') {
      const why: string = `only its tag is left in the tenancy: cluster teardown ${cluster.name} removes it`;
      return { plan: why, verify: why, build: why };
    }
    const why: string = `found in the tenancy but not adopted: run cluster adopt ${cluster.name} first`;
    return { plan: why, verify: why, build: why, teardown: why };
  }
  if (record === null) return { build: 'not recorded on this host', teardown: 'not recorded on this host' };
  if (record.gone !== undefined) return { build: 'torn down', teardown: 'already torn down' };
  if (partlyTorn_is(record)) {
    // Nothing is built on or planned against what is half gone; the teardown finishes it (its lock still guards it).
    const why: string = `partly torn down: cluster teardown ${cluster.name} finishes it`;
    return record.protected !== false ? { build: why, plan: why, verify: why, teardown: `protected: cluster protect ${cluster.name} off allows teardown` } : { build: why, plan: why, verify: why };
  }
  // An adopted cluster is never built on; it is torn down as a built one is, once its lock is lifted.
  const build: Record<string, string> = record.adopted !== undefined ? { build: `adopted from ${record.adopted.from}` } : {};
  return record.protected !== false ? { ...build, teardown: `protected: cluster protect ${cluster.name} off allows teardown` } : build;
}

/**
 * The last plan, counted, its rows grouped by action and kind.
 *
 * @param plan - The plan.
 * @param at - When it was made.
 * @returns The summary.
 */
export function planSummary_build(plan: InfraPlan, at: string | null): PlanSummary {
  const counts = plan_count(plan);
  const created: Set<string> = new Set(plan.rows.filter((row: PlanRow): boolean => row.action === 'create').map((row: PlanRow): string => row.name));
  const destroyed: Set<string> = new Set(plan.rows.filter((row: PlanRow): boolean => row.action === 'destroy').map((row: PlanRow): string => row.name));
  const groups: Map<string, PlanSummary['groups'][number]> = new Map();
  for (const row of plan.rows) {
    const replaced: boolean = created.has(row.name) && destroyed.has(row.name);
    if (replaced && row.action === 'destroy') continue;
    const action: string = replaced ? 'replace' : row.action === 'change' && row.drift === true ? 'drift' : row.action;
    const key: string = `${action}\u0000${row.kind}`;
    const group = groups.get(key) ?? { action, kind: row.kind, count: 0, names: [] };
    group.count++;
    group.names.push(row.name);
    groups.set(key, group);
  }
  return { create: counts.create, replace: counts.replace, change: counts.change, drift: counts.drift, destroy: counts.destroy, groups: [...groups.values()], at };
}

/**
 * When one of a cluster's files was written.
 *
 * @param store - The clusters kept.
 * @param name - The cluster.
 * @param file - The file.
 * @returns Its time, or null.
 */
function fileTime_read(store: ClusterStore, name: string, file: string): string | null {
  try {
    return fs.statSync(path.join(store.folder_derive(name), file)).mtime.toISOString();
  } catch {
    return null;
  }
}

/**
 * Reads the kept `verify.json` for a cluster's readout, turning an unreadable file into a single unread check.
 *
 * @param name - The cluster's name.
 * @param store - The clusters this daemon keeps, or null.
 * @returns The verify readout, or null when no `verify.json` is kept.
 */
function verifyReadout_read(name: string, store: ClusterStore | null): ClusterReadout['verify'] {
  const verifyText: string | null = store?.file_read(name, VERIFY_FILE) ?? null;
  if (verifyText === null) return null;
  try {
    const verify: VerifyKept = verifyKept_read(verifyText, `${name}: ${VERIFY_FILE}`);
    return { at: verify.at, checks: verify.checks };
  } catch (error: unknown) {
    return { at: '', checks: [verifyUnread_check(VERIFY_FILE, error instanceof ReadRefusal ? error.why : 'malformed')] };
  }
}

/**
 * Builds the plan summary for a cluster's readout from its already-read `plan.json` text.
 *
 * @param name - The cluster's name.
 * @param store - The clusters this daemon keeps, or null.
 * @param planText - The text of `plan.json`, or null.
 * @returns The plan summary, or null when no `plan.json` is kept.
 */
function planReadout_build(name: string, store: ClusterStore | null, planText: string | null): PlanSummary | null {
  if (planText === null || store === null) return null;
  return planSummary_build(infraPlan_read(planText, `${name}: plan.json`), fileTime_read(store, name, 'plan.json'));
}

/** Step states on the first billing step that mean billing has begun. */
const BILLING_STEP_STATES: ReadonlySet<string> = new Set(['done', 'running', 'failed']);

/**
 * Whether a cluster's machines have already been destroyed by teardown or marked gone.
 *
 * @param record - Its state on the host, or null.
 * @returns True when destroyed or gone.
 */
function teardownDestroyed_is(record: ClusterRecord | null): boolean {
  if (record === null) return false;
  return record.gone !== undefined || record.teardown?.steps['destroy']?.state === 'done';
}

/**
 * Whether a built or adopted cluster has reached or started its first billing step.
 *
 * @param cluster - The cluster.
 * @param record - Its state on the host, or null.
 * @returns True when the first billing step has started or completed.
 */
function clusterApplied_is(cluster: ShownCluster, record: ClusterRecord | null): boolean {
  // Billing starts with the first resource the billing step makes: once it runs (or failed part way), not only once it is done.
  const billingState: string = stepState_read(cluster, FIRST_BILLING_STEP);
  if (BILLING_STEP_STATES.has(billingState)) return true;
  if (record?.steps[FIRST_BILLING_STEP]?.started !== undefined) return true;
  return lastDone_find(cluster) !== null && (record === null || record.adopted !== undefined);
}

/**
 * Whether a cluster's resources are currently billing.
 *
 * @param cluster - The cluster.
 * @param record - Its state on the host, or null.
 * @param applied - Whether the first billing step has started or completed.
 * @returns True when billing.
 */
function clusterBilling_is(cluster: ShownCluster, record: ClusterRecord | null, applied: boolean): boolean {
  // A found cluster bills when its machines live; the host attests nothing else of it.
  if (cluster.origin === 'found') return cluster.found?.condition === 'UP';
  // Once the destroy step is done the machines are gone, whatever else of the teardown is left.
  return !teardownDestroyed_is(record) && applied;
}

/**
 * Finds the active step name when a build or teardown is running.
 *
 * @param cluster - The cluster.
 * @param running - Which task is running, or null.
 * @returns The step name, or null.
 */
function runningStep_find(cluster: ShownCluster, running: ClusterRun | null): string | null {
  // A teardown is one step of its own; a build names the step it is in.
  return running === 'teardown' ? 'teardown' : cluster.steps.find((step: StepState): boolean => step.state === 'running')?.name ?? null;
}

/**
 * Builds the active task descriptor for a cluster's readout when a build or teardown is running.
 *
 * @param record - Its state on the host, or null.
 * @param job - The build or teardown job record.
 * @param running - Which task is running, or null.
 * @param runningStep - The active step name, or null.
 * @returns The running descriptor, or null.
 */
function runningReadout_build(
  record: ClusterRecord | null,
  job: JobRecord | undefined,
  running: ClusterRun | null,
  runningStep: string | null,
): ClusterReadout['running'] {
  if (running === null || job === undefined) return null;
  return { job: job.id, step: runningStep, since: record?.steps[runningStep ?? '']?.started ?? job.started };
}

/**
 * Reads the origin, protection, lock, teardown refusal, and folder fields for a cluster's readout.
 *
 * @param cluster - The cluster.
 * @param record - Its state on the host, or null.
 * @param store - The clusters this daemon keeps, or null.
 * @returns The origin, protection, lock, teardown refusal, and folder fields.
 */
function clusterIdentity_read(
  cluster: ShownCluster,
  record: ClusterRecord | null,
  store: ClusterStore | null,
): Pick<ClusterReadout, 'origin' | 'protected' | 'lock' | 'teardownRefused' | 'folder'> {
  return {
    origin: cluster.origin === 'found' ? 'found' : record?.adopted !== undefined ? 'adopted' : 'built',
    protected: record?.protected !== false,
    lock: record === null ? null : { at: lock_read(record, true).at, kept: lockKept_is(record, true) },
    teardownRefused: record?.teardownRefused ?? null,
    folder: record === null || store === null ? null : store.folder_derive(cluster.name),
  };
}

/**
 * The name a deploy gave CUBE, or the sign-in page, beyond the cluster's own.
 *
 * @param record - The cluster's state on the host, or null.
 * @param porter - Whether the sign-in page's is asked for, else CUBE's.
 * @returns The name, or null.
 */
function hostKept_find(record: ClusterRecord | null, porter: boolean): string | null {
  return record?.cubeRecords?.find((kept): boolean => (kept.porter === true) === porter)?.name ?? null;
}

/**
 * Reads a cluster's region, compartment, gone timestamp and CUBE's own host from its host record and cloud view.
 *
 * @param cluster - The cluster.
 * @param record - Its state on the host, or null.
 * @returns The region, compartment, gone, CUBE host and sign-in host fields of the readout.
 */
function clusterLocation_read(
  cluster: ShownCluster,
  record: ClusterRecord | null,
): Pick<ClusterReadout, 'region' | 'compartment' | 'gone' | 'cubeHost' | 'porterHost' | 'fileStore' | 'filesKept'> {
  return {
    region: record?.region ?? cluster.settings['OCI_REGION'] ?? null,
    compartment: record?.compartmentId ?? cluster.settings['OCI_COMPARTMENT_OCID'] ?? null,
    gone: record?.gone ?? null,
    cubeHost: hostKept_find(record, false),
    porterHost: hostKept_find(record, true),
    fileStore: record !== null && filesHandle_read(record) !== undefined,
    filesKept: filesKept_read(record),
  };
}

/**
 * The file system a teardown kept: torn down with it kept, the one part of the cluster that still bills.
 *
 * @param record - Its state on the host, or null.
 * @returns Its id, or null when none is kept.
 */
function filesKept_read(record: ClusterRecord | null): string | null {
  if (record?.gone === undefined || !Object.hasOwn(record.ids, 'fileSystemId')) return null;
  return record.ids['fileSystemId'] ?? null;
}

/**
 * Reads a cluster's spec and next unbuilt step.
 *
 * @param cluster - The cluster.
 * @param record - Its state on the host, or null.
 * @param store - The clusters this daemon keeps, or null.
 * @returns The spec and next step fields of the readout.
 */
function clusterSpecNext_read(
  cluster: ShownCluster,
  record: ClusterRecord | null,
  store: ClusterStore | null,
): Pick<ClusterReadout, 'spec' | 'next'> {
  return {
    spec: store?.spec_read(cluster.name)?.spec ?? cluster.found?.spec ?? null,
    next: record === null || record.adopted !== undefined || record.gone !== undefined ? null : stepNext_find(record),
  };
}

/**
 * What the controller draws of a cluster, from the host.
 *
 * @param cluster - The cluster.
 * @param store - The clusters this daemon keeps, or null when it keeps none.
 * @param job - The build's or the teardown's task, when one was ever started.
 * @param asking - The question the engine waits on about it, or null.
 * @param chris - The ChRIS that stand on it.
 * @returns The readout.
 *
 * @example
 * ```ts
 * const readout: ClusterReadout = clusterReadout_build(cluster, store, clusterJob_find(cluster.name), null, clusterChris_read(store, cluster.name));
 * ```
 */
export function clusterReadout_build(cluster: ShownCluster, store: ClusterStore | null, job: JobRecord | undefined, asking: string | null = null, chris: ReadonlyArray<FoundationChris> = []): ClusterReadout {
  const record: ClusterRecord | null = store?.record_read(cluster.name) ?? null;
  const running: ClusterRun | null = clusterRun_derive(job);
  const runningStep: string | null = runningStep_find(cluster, running);
  const planText: string | null = store?.file_read(cluster.name, 'plan.json') ?? null;
  const verify: ClusterReadout['verify'] = verifyReadout_read(cluster.name, store);
  const applied: boolean = clusterApplied_is(cluster, record);
  return {
    condition: condition_derive(cluster, record, running, asking !== null, chris.some((one: FoundationChris): boolean => one.condition === 'SERVING')),
    billing: clusterBilling_is(cluster, record, applied),
    ...clusterIdentity_read(cluster, record, store),
    refused: refusals_derive(cluster, record),
    ...clusterLocation_read(cluster, record),
    teardown: teardownSummary_build(record),
    ...clusterSpecNext_read(cluster, record, store),
    billingStep: FIRST_BILLING_STEP,
    running: runningReadout_build(record, job, running, runningStep),
    plan: planReadout_build(cluster.name, store, planText),
    verify,
    asking,
    chris: [...chris],
  };
}

/**
 * The ChRIS that stand on a cluster, read from the ChRIS kept beside the clusters.
 *
 * @param store - The clusters this daemon keeps, or null.
 * @param name - The cluster.
 * @returns Each ChRIS as the status carries it; none when no clusters are kept here.
 *
 * @example
 * ```ts
 * clusterChris_read(store, 'harbor'); // [{ name: 'blt', condition: 'SERVING', … }]
 * ```
 */
export function clusterChris_read(store: ClusterStore | null, name: string): FoundationChris[] {
  if (store === null) return [];
  return chrisOn_list(chrisStore_beside(store.root), { kind: 'cluster', name }).map((record): FoundationChris => chrisTask_mark(foundationChris_model(record)));
}

/**
 * A ChRIS as its status carries it, its record read with its task. A phase
 * the record says runs and no task does is failed: the session ended while
 * it ran, and a deploy sent again resumes there. A task that runs while no
 * phase does is between two of them (the vault keeps the last one's
 * secrets): the phase it goes on to is pending, never stopped before.
 *
 * @param chris - The ChRIS, from its record.
 * @returns It, DEPLOYING exactly while its task runs and a phase is left.
 */
function chrisTask_mark(chris: FoundationChris): FoundationChris {
  const runner = runner_get();
  if (runner === null) return chris;
  const job: JobRecord | undefined = runner.job_get(STEPS_SOURCE, CHRIS_JOBS.deploy(chris.name));
  const runs: boolean = job !== undefined && !taskState_isOver(job.state);
  const deploying: boolean = chris.condition === 'DEPLOYING';
  if (runs === deploying) return chris;
  if (deploying) {
    return {
      ...chris, condition: 'FAILED',
      phases: chris.phases.map((phase) => phase.state === 'running' ? { ...phase, state: 'failed', note: 'interrupted when the session ended' } : phase),
    };
  }
  const next: number = chris.phases.findIndex((phase): boolean => phase.state !== 'done');
  if (next === -1) return chris;
  return { ...chris, condition: 'DEPLOYING', phases: chris.phases.map((phase, index: number) => index === next ? { ...phase, state: 'pending', started: null, ended: null, note: null } : phase) };
}

/**
 * A cluster's steps for the model: each with its name, evidence and times, and what a running one waits on.
 *
 * @param cluster - The cluster.
 * @param record - Its state on the host, or null.
 * @returns The steps.
 */
export function summarySteps_map(cluster: ShownCluster, record: ClusterRecord | null): ClusterSummary['steps'] {
  return cluster.steps.map((step: StepState) => ({
    folder: step.folder,
    state: step.state,
    name: step.name,
    evidence: step.evidence,
    started: record?.steps[step.name]?.started ?? null,
    ended: record?.steps[step.name]?.ended ?? null,
    // What it waits on is said only while it runs: a finished step's last wait is history, not now.
    waiting: step.state === 'running' ? record?.steps[step.name]?.waiting ?? null : null,
    progress: step.state === 'running' ? record?.steps[step.name]?.progress ?? null : null,
  }));
}

/**
 * One cluster's summary as the host knows it, without asking the cloud: the
 * live counts null and the cost absent. What a build's state event carries.
 *
 * @param store - The clusters this daemon keeps, or null.
 * @param clustersPath - The folder the clusters stand in.
 * @param cluster - The cluster.
 * @param asking - The question the engine waits on about it, or null.
 * @returns The summary.
 */
export function clusterSummary_read(store: ClusterStore | null, clustersPath: string, cluster: ShownCluster, asking: string | null = null): ClusterSummary {
  return {
    name: cluster.name,
    path: `${clustersPath}/${cluster.name}`,
    cluster: cluster.cluster,
    lastDone: lastDone_find(cluster)?.folder ?? null,
    steps: summarySteps_map(cluster, store?.record_read(cluster.name) ?? null),
    resources: null,
    ...clusterReadout_build(cluster, store, clusterJob_find(cluster.name), asking, clusterChris_read(store, cluster.name)),
  };
}

/**
 * The task on a cluster: its teardown while that runs, else its build (running or as it ended).
 *
 * @param name - The cluster.
 * @returns The job, or undefined when none was ever started.
 */
export function clusterJob_find(name: string): JobRecord | undefined {
  const runner = runner_get();
  if (runner === null) return undefined;
  const teardown: JobRecord | undefined = runner.job_get(STEPS_SOURCE, teardownJob_id(name));
  if (teardown !== undefined && !taskState_isOver(teardown.state)) return teardown;
  return runner.job_get(STEPS_SOURCE, buildJob_id(name));
}
