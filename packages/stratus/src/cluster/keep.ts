/**
 * @file What the tenancy keeps of a cluster beyond its stacks: its lock
 * (PROTECT), with when it was set, and what its teardown left on purpose
 * (`cluster keep`), as one secret in the tenancy's vault,
 * `mise-cluster-<name>` (AEGIS's a-change-is-a-loop, clause 1; the operator,
 * 2026-11-05 and 2026-12-11: the cloud is the truth, a host keeps a cache).
 * Set on one host, each holds on every host; of two the newer is kept.
 * Written when a MANAGE session sets either, read on each status and before a
 * teardown acts.
 *
 * @module
 */
import { z } from 'zod';

import { FILES_KIND, recordId_read } from './files.js';
import type { ClusterRecord, ClusterStore } from './state.js';
import type { BuildCall, CloudBuilder } from '../cloud/builder.js';
import { keptLockSchema, lock_adopt, lock_newer, lock_read, type KeptLock } from '../kept/lock.js';
import { json_read } from '../read.js';

/** What one cluster's secret holds. */
export interface ClusterKept {
  readonly cluster: string;
  readonly lock?: KeptLock;
  /** What its teardown left on purpose, by kind, with when that was said. */
  readonly kept?: KeptParts;
  /** Its kept file system (`cluster/files.ts`): what `cluster teardown <name> --all` destroys, from any host. */
  readonly files?: KeptFiles;
}

/**
 * A cluster's file system kept on purpose, as the vault holds it.
 *
 * @example
 * const files: KeptFiles = { fileSystemId: 'ocid1.filesystem.oc1..x', stackRef: 'ocid1.ormstack.oc1..y' };
 */
export interface KeptFiles {
  /** The file system. */
  readonly fileSystemId: string;
  /** The stack that holds it. */
  readonly stackRef: string;
}

/**
 * What a teardown left on purpose, as the vault holds it.
 *
 * @example
 * const parts: KeptParts = { kinds: ['dns', 'buckets'], at: '2026-12-11T20:00:00.000Z' };
 */
export interface KeptParts {
  /** The kinds kept. */
  readonly kinds: ReadonlyArray<string>;
  /** When they were named. */
  readonly at: string;
}

/** A cluster's keep as the vault holds it, read back by its shape: whose it is, its lock, and what is kept on purpose. */
const clusterKeptSchema = z.looseObject({
  cluster: z.string(), lock: keptLockSchema.optional(), kept: z.object({ kinds: z.array(z.string()), at: z.string() }).optional(),
  files: z.object({ fileSystemId: z.string(), stackRef: z.string() }).optional(),
});

/**
 * The kept file system the record names, for the vault.
 *
 * @param record - The cluster's record.
 * @returns It, or undefined when the record names none.
 */
function keptFiles_read(record: ClusterRecord): KeptFiles | undefined {
  const [fileSystemId, stackRef] = [recordId_read(record, 'fileSystemId'), recordId_read(record, 'filesStackRef')];
  return fileSystemId === undefined || stackRef === undefined ? undefined : { fileSystemId, stackRef };
}

/**
 * The newer of the record's and the vault's word on what is kept on purpose.
 *
 * @param record - This host's record.
 * @param vault - The vault's, or undefined when it keeps none.
 * @returns The newer, or undefined when neither says.
 */
function keptParts_newer(record: ClusterRecord, vault: KeptParts | undefined): KeptParts | undefined {
  const own: KeptParts | undefined = record.keptAt === undefined ? undefined : { kinds: record.kept ?? [], at: record.keptAt };
  if (own === undefined) return vault;
  if (vault === undefined) return own;
  return vault.at > own.at ? vault : own;
}

/**
 * The secret's name in the tenancy's vault.
 *
 * @param name - The cluster.
 * @returns `mise-cluster-<name>`.
 */
export function clusterKeepName_derive(name: string): string {
  return `mise-cluster-${name}`;
}

/**
 * The vault's keep of a cluster, read and checked.
 *
 * @param builder - The cloud.
 * @param name - The cluster.
 * @param region - Its region.
 * @returns The keep, or null when the vault keeps nothing of it (or this cloud keeps nothing).
 * @throws Error - When the secret is not a cluster's keep.
 */
export async function clusterKept_read(builder: CloudBuilder, name: string, region: string): Promise<ClusterKept | null> {
  if (builder.keep_read === undefined) return null;
  const content: string | null = await builder.keep_read({ region, name: clusterKeepName_derive(name) });
  if (content === null) return null;
  const kept: ClusterKept = json_read(content, clusterKeptSchema, clusterKeepName_derive(name));
  if (kept.cluster !== name) throw new Error(`${clusterKeepName_derive(name)}: the tenancy's secret is not a cluster's keep`);
  return kept;
}

/**
 * Takes the vault's lock into the record when newer, and keeps its time as the tenancy's.
 *
 * @param store - The clusters.
 * @param name - The cluster; its record must exist.
 * @param kept - The vault's keep.
 */
export function clusterLock_adopt(store: ClusterStore, name: string, kept: ClusterKept | null): void {
  if (store.record_read(name) === null) return;
  store.record_update(name, (current: ClusterRecord): void => {
    lock_adopt(current, kept?.lock, true);
    const parts: KeptParts | undefined = keptParts_newer(current, kept?.kept);
    if (parts !== undefined) { current.kept = [...parts.kinds]; current.keptAt = parts.at; }
    current.keptHeld = kept?.kept?.at;
    // A file system kept by a teardown on another host: its ids, so --all here destroys it.
    if (kept?.files !== undefined && recordId_read(current, 'filesStackRef') === undefined && current.kept?.includes(FILES_KIND) === true) Object.assign(current.ids, { fileSystemId: kept.files.fileSystemId, filesStackRef: kept.files.stackRef });
  });
}

/**
 * Writes the cluster's lock to the tenancy, the newer of this host's and the
 * vault's, and takes that one back into the record.
 *
 * @param builder - The cloud.
 * @param store - The clusters.
 * @param name - The cluster; its record must exist.
 * @param call - The step's log and stop.
 * @throws Error - When the cloud keeps nothing.
 */
export async function clusterLock_write(builder: CloudBuilder, store: ClusterStore, name: string, call: BuildCall): Promise<void> {
  if (builder.keep_write === undefined) throw new Error('this cloud keeps nothing in the tenancy');
  const record: ClusterRecord = store.record_read(name) as ClusterRecord;
  const vault: ClusterKept | null = await clusterKept_read(builder, name, record.region);
  const lock: KeptLock = lock_newer(lock_read(record, true), vault?.lock) as KeptLock;
  const parts: KeptParts | undefined = keptParts_newer(record, vault?.kept);
  const files: KeptFiles | undefined = keptFiles_read(record);
  const kept: ClusterKept = { cluster: name, lock, ...(parts === undefined ? {} : { kept: parts }), ...(files === undefined ? {} : { files }) };
  await builder.keep_write({ region: record.region, name: clusterKeepName_derive(name), content: JSON.stringify(kept) }, call);
  clusterLock_adopt(store, name, kept);
}

/**
 * The lock as the tenancy keeps it now, taken into the record; this host's as
 * it was when the vault does not answer or this cloud keeps nothing.
 *
 * @param builder - The cloud, or null.
 * @param store - The clusters.
 * @param name - The cluster; its record must exist.
 * @returns The record after the read.
 */
export async function clusterLock_refresh(builder: CloudBuilder | null, store: ClusterStore, name: string): Promise<ClusterRecord> {
  const record: ClusterRecord = store.record_read(name) as ClusterRecord;
  if (builder?.keep_read === undefined) return record;
  try {
    clusterLock_adopt(store, name, await clusterKept_read(builder, name, record.region));
  } catch {
    // The vault did not answer: the lock stays as last read.
  }
  return store.record_read(name) as ClusterRecord;
}
