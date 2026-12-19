/**
 * @file A cluster's teardown, its first form (docs/stratus.adoc, D6, decided
 * 2026-10-22): what this daemon built, removed, and nothing else.
 *
 * The day-2 workers' stacks go first (their machines stand in the cluster's
 * subnet), then the stack's own resources by a destroy job; then the cluster's DNS
 * records, the discovery image and its link, the volumes the cluster's CSI
 * driver made for its claims (which the stack never knew), and the
 * installer's records. The CSI volumes are named by the cluster itself, read
 * from its PersistentVolumes before the destroy: OCI's attribution tag on them
 * is the same for every cluster, so it cannot say whose they are.
 *
 * The records a ChRIS deploy wrote in the cluster's zone for CUBE's public
 * host go with the cluster's own; a record the operator added at another DNS
 * host was never stratus's, so the teardown names it instead.
 *
 * The file store's mount goes first (the cluster's subnet cannot go while a
 * mount target stands in it); its file system is kept on purpose last, and
 * recorded so in the tenancy's keep, unless the teardown was asked `--all`.
 *
 * @module
 */
import type { JobContext, JobRun } from '@fnndsc/brasa/core';

import { filesKept_record, filesStack_drop, mountStack_drop, recordId_read } from './files.js';
import { clusterHistory_append, clusterKept_sync } from './keep.js';
import type { ClusterRecord, ClusterStore, CubeRecordKept, TeardownStepRecord } from './state.js';
import { workersTeardown_read } from './workers.js';
import { EARLIER_PASS, teardownStep_run, type BuildCall, type CloudBuilder, type TeardownCall, type TeardownStep, type TeardownStepState } from '../cloud/builder.js';
import type { Installer, InstallerIds } from '../installer/installer.js';
import type { KubeApi } from '../kube/kube.js';

/** The CSI driver whose volumes are the cloud's block volumes. */
export const OCI_BLOCK_DRIVER: string = 'blockvolume.csi.oraclecloud.com';

/**
 * The block volumes a cluster's claims hold, from its PersistentVolumes.
 *
 * @param kube - The cluster.
 * @returns The volumes' ids.
 */
export async function clusterVolumes_read(kube: KubeApi): Promise<string[]> {
  const answer = await kube.json_get('/api/v1/persistentvolumes') as { items?: Array<{ spec?: { csi?: { driver?: string; volumeHandle?: string } } }> };
  return (answer.items ?? [])
    .filter((volume): boolean => volume.spec?.csi?.driver === OCI_BLOCK_DRIVER && typeof volume.spec.csi.volumeHandle === 'string')
    .map((volume): string => volume.spec?.csi?.volumeHandle as string);
}

/**
 * The A records stratus wrote in the cluster's zone for CUBE's public host,
 * as the cluster's record keeps them: what its teardown's dns step removes
 * beside the cluster's own three.
 *
 * @param record - The cluster's record.
 * @returns The records' names; none when no ChRIS deploy wrote one.
 *
 * @example
 * zoneRecords_read(record); // ['blt.oci.example.org']
 */
export function zoneRecords_read(record: Pick<ClusterRecord, 'cubeRecords'>): string[] {
  return (record.cubeRecords ?? []).filter((kept: CubeRecordKept): boolean => kept.written).map((kept: CubeRecordKept): string => kept.name);
}

/**
 * A task's call, as a cloud's builder is handed one: its log and its stop.
 *
 * @param context - The task.
 * @returns The call.
 *
 * @example
 * const call: BuildCall = jobCall_make(context);
 */
export function jobCall_make(context: Pick<JobContext, 'log_write' | 'signal'>): BuildCall {
  return { log: (line: string): void => { context.log_write(line); }, signal: context.signal };
}

/**
 * The teardown's last step: the cluster's file system destroyed when asked
 * (`--all`), else kept on purpose, said on the record; the teardown's end
 * writes it to the tenancy's keep, so every session reads it.
 *
 * @param call - The teardown's call.
 * @param store - The clusters.
 * @param builder - The cloud.
 * @param name - The cluster.
 * @param all - Whether the file system goes too.
 * @returns What went, or null when the file system was kept or there was none.
 */
async function filesStep_run(call: TeardownCall, store: ClusterStore, builder: CloudBuilder, name: string, all: boolean): Promise<string | null> {
  if (all) return await teardownStep_run(call, 'files', (): Promise<string | null> => filesStack_drop(store, builder, name, call));
  if (call.done.has('files')) { call.step('files', 'done', EARLIER_PASS); return null; }
  const id: string | null = filesKept_record(store, name);
  if (id === null) { call.step('files', 'skipped', 'no file system'); return null; }
  call.step('files', 'skipped', `kept: the file system ${id} (cluster teardown ${name} --all deletes it)`);
  return null;
}

/**
 * The teardown's `installer` step: the cluster and its infra-env at the
 * installer, and the day-2 cluster its workers were added through.
 *
 * @param installer - The installer, or null when none is reachable.
 * @param record - The cluster's state.
 * @param dayTwo - The day-2 cluster's ids, when workers were added.
 * @returns What went, or null when there was nothing to remove.
 */
async function installerRecords_drop(installer: Installer | null, record: ClusterRecord, dayTwo: InstallerIds | null): Promise<string | null> {
  if (installer === null) return null;
  const went: string[] = [];
  if (dayTwo !== null) {
    await installer.cluster_delete(dayTwo);
    went.push('the day-2 cluster and its infra-env');
  }
  const clusterId: string | undefined = recordId_read(record, 'clusterId');
  const infraEnvId: string | undefined = recordId_read(record, 'infraEnvId');
  if (clusterId !== undefined && infraEnvId !== undefined) {
    await installer.cluster_delete({ clusterId, infraEnvId });
    went.unshift('the installer\'s cluster and infra-env');
  }
  return went.length === 0 ? null : went.join(', ');
}

/**
 * The job that tears a cluster down.
 *
 * @param store - The clusters.
 * @param builder - The cloud's build half.
 * @param installer - The installer, or null when none is reachable.
 * @param name - The cluster.
 * @param volumeIds - The cluster's own volumes, read before.
 * @param done - The steps an earlier pass finished: passed over, not asked for again.
 * @param shown - Called as each step begins and ends, the record written: a surface watching redraws.
 * @param all - Whether the kept file system goes too (`cluster teardown --all`).
 * @returns The job's work.
 */
export function teardownRun_make(store: ClusterStore, builder: CloudBuilder, installer: Installer | null, name: string, volumeIds: ReadonlyArray<string>, done: ReadonlySet<TeardownStep> = new Set(), shown: () => void = (): void => undefined, all: boolean = false): JobRun {
  return async (context: JobContext): Promise<void> => {
    const record: ClusterRecord | null = store.record_read(name);
    if (record === null) throw new Error(`${name}: no such cluster`);
    if (builder.teardown_run === undefined) throw new Error(`${builder.id}: this cloud cannot tear a cluster down`);
    const call: BuildCall = jobCall_make(context);
    clusterHistory_append(store, name, record.teardown === undefined ? 'teardown started' : 'teardown resumed');
    // One line for how it ended, and one write to the tenancy's keep: what it removed, what it kept, and the history.
    let ended: string;
    try {
      ended = await teardownSteps_run(context, store, builder, installer, record, volumeIds, done, shown, all);
    } catch (error: unknown) {
      clusterHistory_append(store, name, `teardown failed${teardownFailed_where(store, name)}`);
      await clusterKept_sync(call, store, builder, name);
      throw error;
    }
    clusterHistory_append(store, name, ended);
    await clusterKept_sync(call, store, builder, name);
  };
}

/**
 * Where a failed teardown stopped, in words, from its record.
 *
 * @param store - The clusters.
 * @param name - The cluster.
 * @returns ` at <step>`, or nothing when no step reads failed.
 */
function teardownFailed_where(store: ClusterStore, name: string): string {
  const steps: Record<string, TeardownStepRecord> = store.record_read(name)?.teardown?.steps ?? {};
  const failed: string | undefined = Object.keys(steps).find((step: string): boolean => steps[step]?.state === 'failed');
  return failed === undefined ? '' : ` at ${failed}`;
}

/**
 * The teardown's steps, in order, each landing on the record as it begins and ends.
 *
 * @param context - The task.
 * @param store - The clusters.
 * @param builder - The cloud's build half; it can tear a cluster down.
 * @param installer - The installer, or null when none is reachable.
 * @param record - The cluster's record as the teardown began.
 * @param volumeIds - The cluster's own volumes, read before.
 * @param done - The steps an earlier pass finished.
 * @param shown - Called as each step begins and ends.
 * @param all - Whether the kept file system goes too.
 * @returns How it ended, as a history line.
 */
async function teardownSteps_run(context: JobContext, store: ClusterStore, builder: CloudBuilder, installer: Installer | null, record: ClusterRecord, volumeIds: ReadonlyArray<string>, done: ReadonlySet<TeardownStep>, shown: () => void, all: boolean): Promise<string> {
  const name: string = record.name;
  if (builder.teardown_run === undefined) throw new Error(`${builder.id}: this cloud cannot tear a cluster down`);
  const now = (): string => new Date().toISOString();
  // Each step lands on the record as it begins and ends, so a stopped teardown reads as such and resumes from the
  // first step not done, and the state is shown each time.
  store.record_update(name, (current: ClusterRecord): void => { current.teardown = { started: current.teardown?.started ?? now(), steps: { ...(current.teardown?.steps ?? {}) } }; delete current.teardownRefused; });
  shown();
  // The step under way, for what it says it waits on.
  let under: TeardownStep | null = null;
  const step_mark = (stepName: TeardownStep, state: TeardownStepState, note?: string): void => {
    under = state === 'running' ? stepName : null;
    store.record_update(name, (record: ClusterRecord): void => {
      const steps: Record<string, TeardownStepRecord> = record.teardown?.steps ?? {};
      const was: TeardownStepRecord | undefined = steps[stepName];
      // A step an earlier pass finished and kept keeps that pass's time and words; the pass over it is only logged.
      // One the earlier pass did without keeping it (an empty stack, read before steps were kept) lands now.
      if (note === EARLIER_PASS && was?.state === 'done') return;
      // A step begun or ended says nothing of what it waited on before.
      const kept: TeardownStepRecord = was === undefined ? { state } : { ...was };
      delete kept.waiting;
      steps[stepName] = { ...kept, state, ...(state === 'running' ? { started: now() } : { ended: now() }), ...(note !== undefined ? { note } : {}) };
      record.teardown = { started: record.teardown?.started ?? now(), steps };
    });
    if (state !== 'running') context.log_write(`${stepName}: ${state}${note !== undefined ? ` (${note})` : ''}`);
    shown();
  };
  // What the step under way waits on (a Resource Manager job's state and last log line): kept on its record, shown when it changes.
  const wait_say = (text: string): void => {
    const stepName: TeardownStep | null = under;
    if (stepName === null || store.record_read(name)?.teardown?.steps[stepName]?.waiting === text) return;
    store.record_update(name, (record: ClusterRecord): void => {
      const was: TeardownStepRecord | undefined = record.teardown?.steps[stepName];
      if (record.teardown === undefined || was?.state !== 'running') return;
      record.teardown.steps[stepName] = { ...was, waiting: text };
    });
    shown();
  };
  const call: TeardownCall = { ...jobCall_make(context), step: step_mark, done, wait_say };
  const mount: string | null = await teardownStep_run(call, 'mount', (): Promise<string | null> => mountStack_drop(store, builder, name, call));
  const gone: string[] = mount === null ? [] : [mount];
  // The day-2 workers' stacks and images, as `workers.json` keeps them; the cloud finds by its tag any it lost.
  const workers = workersTeardown_read(store, name);
  const [stackRef, isoObject, isoLinkId] = ['stackRef', 'isoObject', 'isoLinkId'].map((key: string): string | undefined => recordId_read(record, key));
  gone.push(...await builder.teardown_run({
    cluster: name, region: record.region, compartmentId: record.compartmentId ?? '', baseDomain: record.baseDomain, volumeIds,
    workerStackRefs: workers.stackRefs, workerImages: workers.images, zoneRecords: zoneRecords_read(record),
    ...(stackRef !== undefined ? { stackRef } : {}), ...(isoObject !== undefined ? { isoObject } : {}), ...(isoLinkId !== undefined ? { isoLinkId } : {}),
  }, call));
  if (context.signal.aborted) return 'teardown stopped before the installer\'s records';
  const installed: string | null = await teardownStep_run(call, 'installer', (): Promise<string | null> => installerRecords_drop(installer, record, workers.installer));
  if (installed !== null) gone.push(installed);
  const files: string | null = await filesStep_run(call, store, builder, name, all);
  if (files !== null) gone.push(files);
  store.record_update(name, (current: ClusterRecord): void => { current.gone = now(); });
  context.log_write(`gone: ${gone.join('; ')}`);
  const kept: boolean = recordId_read(store.record_read(name) ?? record, 'fileSystemId') !== undefined;
  return `torn down${files !== null ? '; its file system deleted' : kept ? '; its file system kept' : ''}`;
}
