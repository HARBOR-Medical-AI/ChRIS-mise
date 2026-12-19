/**
 * @file A cluster's file store (docs/stratus.adoc, D19): the ReadWriteMany
 * storage ChRIS's pfcon and its plugin pods share across nodes, on OCI an
 * OCI File Storage file system mounted over NFS.
 *
 * Two module stacks hold it, one per lifetime. The file system's stack lives
 * outside the cluster's compartment and is kept when the cluster goes: a
 * teardown records it as kept on purpose (`cluster keep`, the vault's
 * `mise-cluster-<name>`), a rebuild of the same name finds it by its tag and
 * mounts it again, and only `cluster teardown <name> --all` destroys it. The
 * mount stack (the mount target, its NFS rules, the export, the CSI driver's
 * policy) belongs to the cluster and goes before the cluster's own stack.
 *
 * Inside the cluster: the `oci-fss` StorageClass, Oracle's dynamic class on
 * the cluster's mount target, and, when ChRIS is deployed, a PersistentVolume
 * over the kept file system bound ahead of time to ChRIS's file-store claim.
 * The block class stays the default (Postgres and the queue).
 *
 * Key components:
 * - clusterFiles_build: the `files` build step.
 * - filesClass_ensure: the `oci-fss` StorageClass, after the install.
 * - StorebaseStorage, storebaseStorage_ensure: ChRIS's file-store claim on the kept file system, and whether it is shared.
 * - mountStack_drop, filesStack_drop: the teardown's `mount` step, and `--all`.
 *
 * Typical usage:
 * ```ts
 * const note: string = await clusterFiles_build({ name, log, signal, builder, store });
 * ```
 *
 * Dependencies: the cloud's module stacks (`cloud/builder.ts`), the cluster's Kubernetes API.
 *
 * @module
 */
import type { ClusterRecord, ClusterStore } from './state.js';
import { FILES_STORAGE_CLASS } from './verify.js';
import { planCounts_alter, plan_count, planCounts_words, type BuildCall, type CloudBuilder, type InfraPlan, type PlanCounts } from '../cloud/builder.js';
import { KubeError, type KubeApi } from '../kube/kube.js';

/** The freeform tag a cluster's file-system stack and file system carry: `mise-cluster-files=<name>`, how a rebuild finds them. */
export const FILES_TAG: string = 'mise-cluster-files';

/** The freeform tag a cluster's mount stack carries: `mise-cluster-mount=<name>`. */
export const MOUNT_TAG: string = 'mise-cluster-mount';

/** The CSI driver whose volumes are OCI File Storage. */
export const OCI_FILES_DRIVER: string = 'fss.csi.oraclecloud.com';

/** The kind a kept file system is named by in what a teardown keeps on purpose. */
export const FILES_KIND = 'filesystems' as const;

/** The ids the file system's stack leaves on the record; kept with the file system. */
const FILES_IDS: ReadonlyArray<string> = ['filesStackRef', 'fileSystemId', 'filesZone'];

/** The ids the mount stack leaves on the record; gone with the mount. */
const MOUNT_IDS: ReadonlyArray<string> = ['mountStackRef', 'mountTargetId', 'mountTargetIp', 'exportPath', 'filesCidr'];

/**
 * What the `files` step is handed.
 *
 * @example
 * const call: FilesStepCall = { log, signal, name: 'trial', builder, store };
 */
export interface FilesStepCall extends BuildCall {
  /** The cluster. */
  readonly name: string;
  /** The cloud's build half. */
  readonly builder: CloudBuilder;
  /** The clusters, the cluster's record among them. */
  readonly store: ClusterStore;
}

/**
 * The cluster's record as it stands now.
 *
 * @param call - The step.
 * @returns The record.
 * @throws {Error} When there is none.
 */
function stepRecord_read(call: FilesStepCall): ClusterRecord {
  const record: ClusterRecord | null = call.store.record_read(call.name);
  if (record === null) throw new Error(`${call.name}: no such cluster`);
  return record;
}

/**
 * Merges ids into the cluster's record.
 *
 * @param call - The step.
 * @param ids - The ids.
 */
function stepIds_remember(call: FilesStepCall, ids: Readonly<Record<string, string>>): void {
  call.store.record_update(call.name, (current: ClusterRecord): void => { Object.assign(current.ids, ids); });
}

/** A module stack planned and applied: its stack, its plan's counts and what its apply left. */
interface ModuleApplied {
  /** The stack. */
  readonly stackRef: string;
  /** Whether its plan made anything. */
  readonly made: boolean;
  /** What its apply left. */
  readonly outputs: Readonly<Record<string, string>>;
}

/** The file system, and the words saying whether it was made or found. */
interface FileSystemAnswer {
  /** Its id. */
  readonly id: string;
  /** What the step says of it. */
  readonly words: string;
}

/** A claim, by its namespace and name. */
interface ClaimName {
  /** Its namespace. */
  readonly namespace: string;
  /** Its name. */
  readonly name: string;
}

/**
 * An id the record holds, or undefined: the record's ids are a map read by key.
 *
 * @param record - The cluster's record.
 * @param key - The id.
 * @returns Its value, or undefined.
 *
 * @example
 * recordId_read(record, 'fileSystemId'); // 'ocid1.filesystem.oc1..f', or undefined
 */
export function recordId_read(record: Pick<ClusterRecord, 'ids'>, key: string): string | undefined {
  return Object.hasOwn(record.ids, key) ? record.ids[key] : undefined;
}

/**
 * A field of an answer read from the cluster, or undefined when it has none.
 *
 * @param value - The answer, or a part of it.
 * @param path - The fields, outermost first.
 * @returns The field's value.
 */
function field_read(value: unknown, ...path: ReadonlyArray<string>): unknown {
  let here: unknown = value;
  for (const key of path) {
    if (typeof here !== 'object' || here === null) return undefined;
    here = Reflect.get(here, key);
  }
  return here;
}

/**
 * The record's ids without some.
 *
 * @param ids - The ids.
 * @param keys - The keys left out.
 * @returns The rest.
 */
function ids_without(ids: Readonly<Record<string, string>>, keys: ReadonlyArray<string>): Record<string, string> {
  return Object.fromEntries(Object.entries(ids).filter(([key]: [string, string]): boolean => !keys.includes(key)));
}

/**
 * Plans and applies one of the file store's module stacks; a plan that would
 * touch what exists (the kept file system above all) is refused.
 *
 * @param call - The step.
 * @param module - Which module.
 * @param placeId - Where its stack is made.
 * @param inputs - What the module is given.
 * @returns The stack, whether its plan made anything, its outputs.
 * @throws {Error} When the plan alters what exists, or the cloud has no module stacks.
 */
async function moduleStack_apply(call: FilesStepCall, module: 'clusterFiles' | 'clusterMount', placeId: string, inputs: Record<string, string>): Promise<ModuleApplied> {
  const { builder } = call;
  if (builder.modulePlan_run === undefined || builder.moduleApply_run === undefined) throw new Error(`${builder.id}: this cloud has no module stacks`);
  const region: string = stepRecord_read(call).region;
  const tag: string = module === 'clusterFiles' ? FILES_TAG : MOUNT_TAG;
  const plan: InfraPlan = await builder.modulePlan_run({ module, owner: { tag, name: call.name }, region, placeId, inputs }, call);
  const counts: PlanCounts = plan_count(plan);
  const what: string = module === 'clusterFiles' ? 'files' : 'mount';
  if (planCounts_alter(counts)) throw new Error(`the ${what} plan would change existing resources (${planCounts_words(counts)}); nothing was applied`);
  if (plan.stackRef === undefined) throw new Error(`the ${what} plan names no stack`);
  const outputs: Record<string, string> = await builder.moduleApply_run({ region, stackRef: plan.stackRef, plan, label: `${call.name} ${what}` }, call);
  return { stackRef: plan.stackRef, made: counts.create > 0, outputs };
}

/**
 * An output an apply must leave.
 *
 * @param outputs - What it left.
 * @param key - The output.
 * @returns Its value.
 * @throws {Error} When it left none.
 */
function output_need(outputs: Readonly<Record<string, string>>, key: string): string {
  const value: string = Object.hasOwn(outputs, key) ? outputs[key] ?? '' : '';
  if (value === '') throw new Error(`the apply left no ${key}`);
  return value;
}

/**
 * The file system: made in the cloud's place for kept file systems, or found
 * there by its tag (a rebuild of a cluster torn down with its files kept).
 *
 * @param call - The step.
 * @returns The file system's id, and the words saying whether it was made or found.
 * @throws {Error} When the cloud keeps no file systems.
 */
async function fileSystem_ensure(call: FilesStepCall): Promise<FileSystemAnswer> {
  const record: ClusterRecord = stepRecord_read(call);
  const kept: string | undefined = recordId_read(record, 'fileSystemId');
  if (kept !== undefined && recordId_read(record, 'filesZone') !== undefined) return { id: kept, words: `the file system ${kept}` };
  if (call.builder.filesPlace_resolve === undefined) throw new Error(`${call.builder.id}: this cloud keeps no file systems`);
  const placeId: string = await call.builder.filesPlace_resolve({ region: record.region }, call);
  const applied: ModuleApplied = await moduleStack_apply(call, 'clusterFiles', placeId, {});
  const id: string = output_need(applied.outputs, 'file_system_id');
  stepIds_remember(call, { filesStackRef: applied.stackRef, fileSystemId: id, filesZone: output_need(applied.outputs, 'availability_domain') });
  const words: string = applied.made ? `made the file system ${id}` : `found the kept file system ${id}`;
  call.log(words);
  return { id, words };
}

/**
 * The `files` build step: the file system (kept, outside the cluster's
 * stack), then its mount in the cluster's network. Each stack's ids land on
 * the record as it is applied, so a rerun repeats nothing.
 *
 * @param call - The step.
 * @returns The step's note.
 * @throws {Error} When the cluster has no compartment, or a plan alters what exists.
 *
 * @example
 * await clusterFiles_build(call); // 'made the file system ocid1.filesystem…, mounted at 10.0.16.20:/trial-files'
 */
export async function clusterFiles_build(call: FilesStepCall): Promise<string> {
  const record: ClusterRecord = stepRecord_read(call);
  const handle: FilesHandle | undefined = filesHandle_read(record);
  if (recordId_read(record, 'mountTargetId') !== undefined && handle !== undefined) return `already made: ${handle.volumeHandle.replace(/:(?=[^:]*:[^:]*$)/, ' at ')}`;
  if (call.builder.modulePlan_run === undefined || call.builder.filesPlace_resolve === undefined) return 'this cloud makes no file store: every claim is a block volume';
  if (record.compartmentId === undefined) throw new Error('no compartment recorded: the compartment step is not done');
  const files: FileSystemAnswer = await fileSystem_ensure(call);
  const zone: string = recordId_read(stepRecord_read(call), 'filesZone') ?? '';
  const mount: ModuleApplied = await moduleStack_apply(call, 'clusterMount', record.compartmentId, { fileSystemId: files.id, availabilityDomain: zone });
  const ip: string = output_need(mount.outputs, 'mount_target_ip');
  const path: string = output_need(mount.outputs, 'export_path');
  stepIds_remember(call, {
    mountStackRef: mount.stackRef, mountTargetId: output_need(mount.outputs, 'mount_target_id'), mountTargetIp: ip, exportPath: path,
    filesCidr: output_need(mount.outputs, 'vcn_cidr'),
  });
  call.log(`mounted at ${ip}:${path}, NFS open to the cluster's network`);
  return `${files.words}, mounted at ${ip}:${path}`;
}

/**
 * The `oci-fss` StorageClass, as Oracle's CSI driver takes it: dynamic
 * provisioning on the cluster's own mount target, a new file system per
 * claim, exported to the cluster's network only. The parameters are
 * Oracle's (https://docs.oracle.com/en-us/iaas/Content/ContEng/Tasks/contengcreatingpersistentvolumeclaim_Provisioning_PVCs_on_FSS.htm):
 * `availabilityDomain` (the short name, without the tenancy's prefix),
 * `mountTargetOcid`, `compartmentOcid` and `exportOptions`.
 *
 * @param record - The cluster's record, its file store's ids recorded.
 * @returns The manifest.
 */
function filesClass_manifest(record: ClusterRecord): Record<string, unknown> {
  const zone: string = recordId_read(record, 'filesZone') ?? '';
  const exportOptions: string = JSON.stringify([{ source: recordId_read(record, 'filesCidr') ?? '', requirePrivilegedSourcePort: false, access: 'READ_WRITE', identitySquash: 'NONE' }]);
  return {
    apiVersion: 'storage.k8s.io/v1', kind: 'StorageClass', metadata: { name: FILES_STORAGE_CLASS },
    provisioner: OCI_FILES_DRIVER,
    parameters: { availabilityDomain: zone.slice(zone.indexOf(':') + 1), mountTargetOcid: recordId_read(record, 'mountTargetId') ?? '', compartmentOcid: record.compartmentId ?? '', exportOptions },
    reclaimPolicy: 'Delete', volumeBindingMode: 'Immediate',
  };
}

/**
 * Whether an object is there.
 *
 * @param kube - The cluster.
 * @param path - Its path.
 * @returns It, or null on 404.
 */
async function object_find(kube: KubeApi, path: string): Promise<unknown> {
  try {
    return await kube.json_get(path);
  } catch (error: unknown) {
    if (error instanceof KubeError && error.status === 404) return null;
    throw error;
  }
}

/**
 * Makes the `oci-fss` StorageClass unless it is there: the step after the
 * install (`postinstall`). The block class stays the default.
 *
 * @param kube - The installed cluster.
 * @param record - Its record.
 * @returns The step's note.
 *
 * @example
 * await filesClass_ensure(kube, record); // 'made the storage class oci-fss (ReadWriteMany, on ocid1.mounttarget…)'
 */
export async function filesClass_ensure(kube: KubeApi, record: ClusterRecord): Promise<string> {
  const mountTarget: string | undefined = recordId_read(record, 'mountTargetId');
  if (mountTarget === undefined) return 'nothing to do after the install on this cloud';
  const path: string = '/apis/storage.k8s.io/v1/storageclasses';
  if (await object_find(kube, `${path}/${FILES_STORAGE_CLASS}`) !== null) return `the storage class ${FILES_STORAGE_CLASS} is there`;
  await kube.json_post(path, filesClass_manifest(record));
  return `made the storage class ${FILES_STORAGE_CLASS} (ReadWriteMany, on ${mountTarget})`;
}

/**
 * The kept file system as a volume reaches it: its id, the mount target's address and the export.
 *
 * @example
 * const handle: FilesHandle = { volumeHandle: 'ocid1.filesystem.oc1..f:10.0.16.20:/trial-files' };
 */
export interface FilesHandle {
  /** `<FileSystemOCID>:<MountTargetIP>:<path>`, the CSI driver's volume handle for an existing file system. */
  readonly volumeHandle: string;
}

/**
 * The kept file system's handle, when the cluster's file store is mounted.
 *
 * @param record - The cluster's record.
 * @returns The handle, or undefined.
 *
 * @example
 * filesHandle_read(record)?.volumeHandle; // 'ocid1.filesystem.oc1..f:10.0.16.20:/trial-files'
 */
export function filesHandle_read(record: Pick<ClusterRecord, 'ids'>): FilesHandle | undefined {
  const parts: Array<string | undefined> = ['fileSystemId', 'mountTargetIp', 'exportPath'].map((key: string): string | undefined => recordId_read(record, key));
  if (parts.includes(undefined)) return undefined;
  return { volumeHandle: parts.join(':') };
}

/**
 * A PersistentVolume over the kept file system, bound ahead of time to one
 * claim (Oracle's static provisioning, with the claim named in `claimRef`), and
 * retained when the claim goes: the file system outlives it.
 *
 * @param handle - The file system.
 * @param claim - The claim it is for.
 * @param gib - Its size, the claim's request; File Storage ignores it.
 * @returns The manifest.
 */
function filesVolume_manifest(handle: FilesHandle, claim: ClaimName, gib: number): Record<string, unknown> {
  return {
    apiVersion: 'v1', kind: 'PersistentVolume', metadata: { name: `${claim.namespace}-${claim.name}` },
    spec: {
      capacity: { storage: `${String(gib)}Gi` }, volumeMode: 'Filesystem', accessModes: ['ReadWriteMany'], persistentVolumeReclaimPolicy: 'Retain',
      storageClassName: FILES_STORAGE_CLASS, claimRef: { namespace: claim.namespace, name: claim.name },
      csi: { driver: OCI_FILES_DRIVER, volumeHandle: handle.volumeHandle },
    },
  };
}

/**
 * What ChRIS's file-store claim is placed with.
 *
 * @example
 * const call: StorebaseCall = { kube, namespace: 'chris', claim: 'chris-storebase', gib: 20, log, files };
 */
export interface StorebaseCall extends Pick<BuildCall, 'log'> {
  /** The cluster. */
  readonly kube: KubeApi;
  /** The kept file system, when the cluster has one. */
  readonly files?: FilesHandle;
  /** The chart's namespace. */
  readonly namespace: string;
  /** The claim the chart makes (`<release>-storebase`). */
  readonly claim: string;
  /** The claim's size, in GiB. */
  readonly gib: number;
}

/**
 * Where ChRIS's file-store claim lives, and the chart's values that put it
 * there: the one answer every placement of ChRIS's pods follows.
 *
 * @example
 * const storage: StorebaseStorage = { shared: true, args: ['--set-string', 'pfcon.storage.storageClass=oci-fss', …] };
 */
export interface StorebaseStorage {
  /** True when the claim is ReadWriteMany on `oci-fss`: every pod that mounts it, and every plugin job, may run on any node. */
  readonly shared: boolean;
  /** The `helm` arguments to add. */
  readonly args: ReadonlyArray<string>;
}

/** A claim that stays ReadWriteOnce: a block volume, on the chart's own storage values. */
const STOREBASE_BLOCK: StorebaseStorage = { shared: false, args: [] };

/**
 * ChRIS's file-store claim on the kept file system: the volume over it made
 * and bound to the claim the chart makes, and the chart's values that make
 * that claim ReadWriteMany on `oci-fss`. A claim already made on another class
 * keeps it (a claim's class cannot change, and it holds that ChRIS's files);
 * a cluster with no file store answers nothing, its claim a block volume.
 * Either of those is ReadWriteOnce, so not shared.
 *
 * @param call - The cluster, the file store, the claim.
 * @returns Whether the claim is shared, and the `helm` arguments to add.
 *
 * @example
 * const storage: StorebaseStorage = await storebaseStorage_ensure(call); // { shared: true, args: ['--set-string', 'pfcon.storage.storageClass=oci-fss', …] }
 */
export async function storebaseStorage_ensure(call: StorebaseCall): Promise<StorebaseStorage> {
  if (call.files === undefined) return STOREBASE_BLOCK;
  const claim: unknown = await object_find(call.kube, `/api/v1/namespaces/${call.namespace}/persistentvolumeclaims/${call.claim}`);
  if (claim !== null) {
    const held: unknown = field_read(claim, 'spec', 'storageClassName');
    if (held !== FILES_STORAGE_CLASS) {
      call.log(`the claim ${call.claim} stays on ${typeof held === 'string' ? held : 'its storage class'}, not the file store: it already holds this ChRIS's files`);
      return STOREBASE_BLOCK;
    }
  }
  const named: string = `${call.namespace}-${call.claim}`;
  if (await object_find(call.kube, `/api/v1/persistentvolumes/${named}`) === null) {
    await call.kube.json_post('/api/v1/persistentvolumes', filesVolume_manifest(call.files, { namespace: call.namespace, name: call.claim }, call.gib));
    call.log(`made volume ${named} on the kept file system, bound to ${call.claim}`);
  }
  return { shared: true, args: ['--set-string', `pfcon.storage.storageClass=${FILES_STORAGE_CLASS}`, '--set', 'pfcon.storage.accessModes={ReadWriteMany}'] };
}

/**
 * The volumes the cluster's CSI driver made for its `oci-fss` claims: each a
 * file system of its own, deleted with its claim, and left billing if the
 * cluster went first. The volume over the kept file system is retained, never counted.
 *
 * @param kube - The cluster.
 * @returns Their names.
 *
 * @example
 * await filesClaims_read(kube); // ['csi-fss-1']
 */
export async function filesClaims_read(kube: KubeApi): Promise<string[]> {
  const items: unknown = field_read(await kube.json_get('/api/v1/persistentvolumes'), 'items');
  return (Array.isArray(items) ? items as unknown[] : [])
    .filter((volume: unknown): boolean => field_read(volume, 'spec', 'csi', 'driver') === OCI_FILES_DRIVER && field_read(volume, 'spec', 'persistentVolumeReclaimPolicy') === 'Delete')
    .map((volume: unknown): string => { const name: unknown = field_read(volume, 'metadata', 'name'); return typeof name === 'string' ? name : '?'; });
}

/**
 * Destroys the file store's mount stack: the teardown's `mount` step.
 *
 * @param store - The clusters.
 * @param builder - The cloud.
 * @param name - The cluster.
 * @param call - The step's log and stop.
 * @returns What went, or null when there was no mount.
 *
 * @example
 * await mountStack_drop(store, builder, 'trial', call); // "the file store's mount target, NFS rules, export and policy (…)"
 */
export async function mountStack_drop(store: ClusterStore, builder: CloudBuilder, name: string, call: BuildCall): Promise<string | null> {
  const record: ClusterRecord | null = store.record_read(name);
  const stackRef: string | undefined = record === null ? undefined : recordId_read(record, 'mountStackRef');
  if (record === null || stackRef === undefined || builder.moduleDestroy_run === undefined) return null;
  await builder.moduleDestroy_run({ region: record.region, stackRef, label: `${name} mount` }, call);
  store.record_update(name, (current: ClusterRecord): void => { current.ids = ids_without(current.ids, MOUNT_IDS); });
  return `the file store's mount target, NFS rules, export and policy (${stackRef})`;
}

/**
 * Destroys a cluster's kept file system and its stack (`cluster teardown
 * <name> --all`), and takes it off what is kept on purpose.
 *
 * @param store - The clusters.
 * @param builder - The cloud.
 * @param name - The cluster.
 * @param call - The step's log and stop.
 * @returns What went, or null when there was none.
 * @throws {Error} When the cloud cannot destroy a module stack.
 *
 * @example
 * await filesStack_drop(store, builder, 'trial', call); // 'the file system ocid1.filesystem… and its stack'
 */
export async function filesStack_drop(store: ClusterStore, builder: CloudBuilder, name: string, call: BuildCall): Promise<string | null> {
  const record: ClusterRecord | null = store.record_read(name);
  const stackRef: string | undefined = record === null ? undefined : recordId_read(record, 'filesStackRef');
  if (record === null || stackRef === undefined) return null;
  if (builder.moduleDestroy_run === undefined) throw new Error(`${builder.id}: this cloud cannot destroy a module stack`);
  const id: string = recordId_read(record, 'fileSystemId') ?? stackRef;
  await builder.moduleDestroy_run({ region: record.region, stackRef, label: `${name} files` }, call);
  store.record_update(name, (current: ClusterRecord): void => {
    current.ids = ids_without(current.ids, FILES_IDS);
    if (current.kept?.includes(FILES_KIND) === true) { current.kept = current.kept.filter((kind: string): boolean => kind !== FILES_KIND); current.keptAt = new Date().toISOString(); }
  });
  return `the file system ${id} and its stack`;
}

/**
 * Records a cluster's file system as kept on purpose: its kind among what the
 * teardown left (`cluster keep`), with when.
 *
 * @param store - The clusters.
 * @param name - The cluster.
 * @returns The kept file system's id, or null when the cluster has none.
 *
 * @example
 * filesKept_record(store, 'trial'); // 'ocid1.filesystem.oc1..f'
 */
export function filesKept_record(store: ClusterStore, name: string): string | null {
  const record: ClusterRecord | null = store.record_read(name);
  const id: string | undefined = record === null ? undefined : recordId_read(record, 'fileSystemId');
  if (id === undefined) return null;
  store.record_update(name, (current: ClusterRecord): void => {
    current.kept = [...new Set([...(current.kept ?? []), FILES_KIND])];
    current.keptAt = new Date().toISOString();
  });
  return id;
}

/**
 * The line a teardown ends with when the file system stays.
 *
 * @param name - The cluster.
 * @param id - The file system.
 * @returns The line.
 *
 * @example
 * filesKept_line('trial', 'ocid1.filesystem.oc1..f'); // 'the file system ocid1.filesystem.oc1..f is kept (…); …'
 */
export function filesKept_line(name: string, id: string): string {
  return `the file system ${id} is kept (OCI File Storage, billed per GB stored); rebuilding ${name} mounts it again; cluster teardown ${name} --all deletes it`;
}
