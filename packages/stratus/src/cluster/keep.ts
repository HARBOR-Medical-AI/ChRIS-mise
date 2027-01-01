/**
 * @file What the tenancy keeps of a cluster beyond its stacks, as one secret
 * in the tenancy's vault, `mise-cluster-<name>` (AEGIS's a-change-is-a-loop,
 * clause 1; the operator, 2026-11-05, 2026-12-11 and 2026-12-19: the cloud is
 * the truth, a host keeps a copy): its lock (PROTECT), with when it was set;
 * what its teardown left on purpose (`cluster keep`) and its kept file
 * system; its spec as written, with its DNS zone and when it was declared;
 * the hosts CUBE was given beside the cluster's own; and a short history,
 * one line for each build's start and end and each teardown. Secrets (the
 * kubeconfig, the administrator's password under `auth/`) never go in it.
 *
 * Set on one host, each holds on every host. A write reads the vault first
 * and merges: of two locks, two kept lists, two specs, the newer is kept
 * (each carries its time); the history is the union of both, the newest
 * {@link CLUSTER_HISTORY_MAX} lines. The record on the host is a copy: it
 * takes the vault's when the vault's is newer and keeps the time of what the
 * vault last held (`lockKept`, `keptHeld`, `specKept`), so a readout says
 * whether the tenancy holds what this host acts on. When the vault does not
 * answer, the host's copy is used and the readout says so.
 *
 * A host with no record of a cluster the tenancy keeps as torn down takes
 * its spec back from here at `cluster new <name>` ({@link clusterRestore_read}).
 *
 * Key components:
 * - ClusterKept: what one cluster's secret holds.
 * - clusterKept_read: the vault's keep, read and checked.
 * - clusterKept_write: the merged keep written to the vault and taken back into the record.
 * - clusterKept_refresh: the vault's keep taken into the record, saying whether the vault answered.
 * - clusterHistory_append: one history line on the record, for the next write to carry.
 * - clusterRestore_read: what a cluster torn down elsewhere left to start over from.
 * - clusterKept_line: where the spec and the history are kept, in a line for `cluster status`.
 *
 * Typical usage:
 * ```ts
 * clusterHistory_append(store, 'trial', 'build started at compartment');
 * await clusterKept_write(builder, store, 'trial', call);
 * ```
 *
 * Dependencies: the cloud's vault (`CloudBuilder.keep_read`, `keep_write`)
 * and the clusters kept on the host.
 *
 * @module
 */
import { z } from 'zod';

import { FILES_KIND, recordId_read } from './files.js';
import { specYaml_parse, type ClusterSpec } from './spec.js';
import type { ClusterEvent, ClusterRecord, ClusterStore, CubeRecordKept } from './state.js';
import type { BuildCall, CloudBuilder } from '../cloud/builder.js';
import { KeepFault } from '../cloud/keepFault.js';
import { keptLockSchema, lock_adopt, lock_newer, lock_read, type KeptLock } from '../kept/lock.js';
import { json_read } from '../read.js';

/** How many history lines the keep and the record hold: the newest, older ones dropped as new ones come. */
export const CLUSTER_HISTORY_MAX: number = 20;

/**
 * The most a keep's JSON may weigh, in bytes. OCI Vault takes a secret bundle
 * of at most 25 KB ("The maximum allowable size for a secret bundle is 25 KB",
 * Creating a Secret, https://docs.oracle.com/iaas/Content/secret-management/Tasks/create-secret.htm),
 * and the keep is sent base64, a third larger: 16,000 bytes of JSON is about
 * 21,300 sent, well under it. A spec is about a kilobyte and a history line
 * under a hundred bytes, so a keep is a few kilobytes.
 */
export const CLUSTER_KEEP_BYTES_MAX: number = 16_000;

/** What one cluster's secret holds. */
export interface ClusterKept {
  readonly cluster: string;
  readonly lock?: KeptLock;
  /** What its teardown left on purpose, by kind, with when that was said. */
  readonly kept?: KeptParts;
  /** Its kept file system (`cluster/files.ts`): what `cluster teardown <name> --all` destroys, from any host. */
  readonly files?: KeptFiles;
  /** Its spec as written, its zone, and when it was declared, built or torn down. */
  readonly declared?: KeptDeclared;
  /** The hosts CUBE was given on it beside the cluster's own (`cubeRecords`), by name. */
  readonly cubeHosts?: ReadonlyArray<string>;
  /** Its history, oldest first, the newest {@link CLUSTER_HISTORY_MAX} lines. */
  readonly history?: ReadonlyArray<ClusterEvent>;
}

/**
 * A cluster's spec as the vault holds it: what a rebuild on any host needs.
 *
 * @example
 * const declared: KeptDeclared = { spec: specYaml_render(SPEC_DEFAULT), baseDomain: 'oci.example.org', created: '2026-12-01T00:00:00.000Z', at: '2026-12-01T00:00:00.000Z' };
 */
export interface KeptDeclared {
  /** The spec, as `spec.yaml` writes it. */
  readonly spec: string;
  /** The DNS zone its names live under. */
  readonly baseDomain: string;
  /** When this cluster's record was made (`cluster new`, or a start over): which build of the name it is. */
  readonly created: string;
  /** When its spec was last declared, or when it was torn down, whichever is later: of two, the newer wins. */
  readonly at: string;
  /** When its teardown removed what it built; absent while it stands or is only declared. */
  readonly gone?: string;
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

/** A cluster's keep as the vault holds it, read back by its shape; what it does not name kept. */
const clusterKeptSchema = z.looseObject({
  cluster: z.string(), lock: keptLockSchema.optional(), kept: z.object({ kinds: z.array(z.string()), at: z.string() }).optional(),
  files: z.object({ fileSystemId: z.string(), stackRef: z.string() }).optional(),
  declared: z.object({ spec: z.string(), baseDomain: z.string(), created: z.string(), at: z.string(), gone: z.string().optional() }).optional(),
  cubeHosts: z.array(z.string()).optional(),
  history: z.array(z.object({ at: z.string(), what: z.string() })).optional(),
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
 * The time a record's spec block carries: when it was declared (or made), or
 * when it was torn down, whichever is later.
 *
 * @param record - The record.
 * @returns The time.
 */
function declaredAt_read(record: ClusterRecord): string {
  const declared: string = record.declared ?? record.created;
  return record.gone !== undefined && record.gone > declared ? record.gone : declared;
}

/**
 * Whether the tenancy holds the spec this record acts on, as last read.
 *
 * @param record - The record.
 * @returns True when the vault's spec is this one.
 *
 * @example
 * specKept_is(record); // true once a write or a read found the vault holding it
 */
export function specKept_is(record: ClusterRecord): boolean {
  return record.specKept !== undefined && record.specKept === declaredAt_read(record);
}

/**
 * The record's spec block, for the vault.
 *
 * @param store - The clusters.
 * @param record - The record.
 * @returns It, or undefined when the record keeps no spec text.
 */
function keptDeclared_read(store: ClusterStore, record: ClusterRecord): KeptDeclared | undefined {
  const spec: string | null = store.specText_read(record.name);
  if (spec === null) return undefined;
  return { spec, baseDomain: record.baseDomain, created: record.created, at: declaredAt_read(record), ...(record.gone !== undefined ? { gone: record.gone } : {}) };
}

/**
 * The newer of two spec blocks (this host's on a tie).
 *
 * @param here - This host's, or undefined.
 * @param vault - The vault's, or undefined.
 * @returns The newer, or undefined when neither is.
 */
function declared_newer(here: KeptDeclared | undefined, vault: KeptDeclared | undefined): KeptDeclared | undefined {
  if (here === undefined) return vault;
  if (vault === undefined) return here;
  return vault.at > here.at ? vault : here;
}

/**
 * Two histories as one: every line either holds, once, oldest first, the newest {@link CLUSTER_HISTORY_MAX}.
 *
 * @param first - One, or undefined.
 * @param second - The other, or undefined.
 * @returns The merged history.
 *
 * @example
 * history_merge([{ at: '1', what: 'a' }], [{ at: '1', what: 'a' }, { at: '2', what: 'b' }]); // [a, b]
 */
export function history_merge(first: ReadonlyArray<ClusterEvent> | undefined, second: ReadonlyArray<ClusterEvent> | undefined): ClusterEvent[] {
  const lines: Map<string, ClusterEvent> = new Map();
  for (const line of [...(first ?? []), ...(second ?? [])]) lines.set(`${line.at} ${line.what}`, { at: line.at, what: line.what });
  return [...lines.values()].sort((a: ClusterEvent, b: ClusterEvent): number => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).slice(-CLUSTER_HISTORY_MAX);
}

/**
 * The hosts CUBE was given on the cluster, by name: this host's when its record names any, else the vault's.
 *
 * @param record - This host's record.
 * @param vault - The vault's, or undefined.
 * @returns The names, or undefined when neither names any.
 */
function cubeHosts_pick(record: ClusterRecord, vault: ReadonlyArray<string> | undefined): ReadonlyArray<string> | undefined {
  const own: string[] = (record.cubeRecords ?? []).filter((kept: CubeRecordKept): boolean => kept.porter !== true).map((kept: CubeRecordKept): string => kept.name);
  return own.length > 0 ? own : vault;
}

/**
 * The keep's text, within what the vault takes: the oldest history lines are
 * dropped first when it would weigh more than {@link CLUSTER_KEEP_BYTES_MAX}.
 *
 * @param kept - The keep.
 * @returns Its JSON.
 * @throws {KeepFault} When it weighs too much even without its history.
 */
function keptContent_render(kept: ClusterKept): string {
  const { history: whole, ...rest } = kept;
  let history: ReadonlyArray<ClusterEvent> = whole ?? [];
  for (;;) {
    const content: string = JSON.stringify(history.length === 0 ? rest : { ...rest, history });
    if (Buffer.byteLength(content, 'utf-8') <= CLUSTER_KEEP_BYTES_MAX) return content;
    if (history.length === 0) throw new KeepFault(`${clusterKeepName_derive(kept.cluster)}: what the tenancy would keep of it is ${String(Buffer.byteLength(content, 'utf-8'))} bytes, over the ${String(CLUSTER_KEEP_BYTES_MAX)} it takes`);
    history = history.slice(1);
  }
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
 * @throws {Error} When the secret is not a cluster's keep, or the spec it holds does not read (never quoted).
 *
 * @example
 * const kept: ClusterKept | null = await clusterKept_read(builder, 'blt', 'us-ashburn-1');
 */
export async function clusterKept_read(builder: CloudBuilder, name: string, region: string): Promise<ClusterKept | null> {
  if (builder.keep_read === undefined) return null;
  const content: string | null = await builder.keep_read({ region, name: clusterKeepName_derive(name) });
  if (content === null) return null;
  const kept: ClusterKept = json_read(content, clusterKeptSchema, clusterKeepName_derive(name));
  if (kept.cluster !== name) throw new Error(`${clusterKeepName_derive(name)}: the tenancy's secret is not a cluster record`);
  if (kept.declared !== undefined && 'error' in specYaml_parse(kept.declared.spec)) throw new KeepFault(`${clusterKeepName_derive(name)}: the spec the tenancy keeps does not read as spec.yaml`);
  return kept;
}

/**
 * Takes the vault's spec into the record when it is newer and of this same
 * build of the name (made at the same time, neither torn down): a spec
 * declared again on another host.
 *
 * @param store - The clusters.
 * @param record - This host's record.
 * @param vault - The vault's spec block, or undefined.
 */
function declared_adopt(store: ClusterStore, record: ClusterRecord, vault: KeptDeclared | undefined): void {
  if (vault === undefined || vault.created !== record.created || vault.gone !== undefined || record.gone !== undefined) return;
  if (vault.at <= declaredAt_read(record)) return;
  const read = specYaml_parse(vault.spec);
  if ('spec' in read) store.spec_declare(record.name, read.spec, vault.at);
}

/**
 * Takes the vault's keep into the record where it is newer, and keeps the
 * times of what the vault holds: the lock, the kept parts and their file
 * system, the spec, and the history (merged).
 *
 * @param store - The clusters.
 * @param name - The cluster; a record not kept is left alone.
 * @param kept - The vault's keep, or null when it holds none.
 *
 * @example
 * clusterKept_adopt(store, 'blt', await clusterKept_read(builder, 'blt', region));
 */
export function clusterKept_adopt(store: ClusterStore, name: string, kept: ClusterKept | null): void {
  const record: ClusterRecord | null = store.record_read(name);
  if (record === null) return;
  declared_adopt(store, record, kept?.declared);
  store.record_update(name, (current: ClusterRecord): void => {
    lock_adopt(current, kept?.lock, true);
    keptParts_adopt(current, kept);
    // The spec's time the vault holds, when it holds this build's.
    if (kept?.declared !== undefined && kept.declared.created === current.created) current.specKept = kept.declared.at;
    else delete current.specKept;
    const history: ClusterEvent[] = history_merge(current.history, kept?.history);
    if (history.length > 0) current.history = history;
  });
}

/**
 * Takes the vault's kept parts into a record being updated when newer, keeps
 * their time as the tenancy's, and takes the ids of a file system a teardown
 * on another host kept, so `--all` here destroys it.
 *
 * @param current - The record, being updated.
 * @param kept - The vault's keep, or null.
 */
function keptParts_adopt(current: ClusterRecord, kept: ClusterKept | null): void {
  const parts: KeptParts | undefined = keptParts_newer(current, kept?.kept);
  if (parts !== undefined) { current.kept = [...parts.kinds]; current.keptAt = parts.at; }
  current.keptHeld = kept?.kept?.at;
  if (kept?.files !== undefined && recordId_read(current, 'filesStackRef') === undefined && current.kept?.includes(FILES_KIND) === true) Object.assign(current.ids, { fileSystemId: kept.files.fileSystemId, filesStackRef: kept.files.stackRef });
}

/**
 * Writes the cluster's keep to the tenancy, merged with what the vault holds
 * (the newer of each part, the union of the histories), and takes that back
 * into the record.
 *
 * @param builder - The cloud.
 * @param store - The clusters.
 * @param name - The cluster; its record must exist.
 * @param call - The step's log and stop.
 * @throws {Error} When the cloud keeps nothing, the vault does not answer, or the keep weighs too much.
 *
 * @example
 * await clusterKept_write(builder, store, 'blt', call);
 */
export async function clusterKept_write(builder: CloudBuilder, store: ClusterStore, name: string, call: BuildCall): Promise<void> {
  if (builder.keep_write === undefined) throw new Error('this cloud keeps nothing in the tenancy');
  const record: ClusterRecord = store.record_read(name) as ClusterRecord;
  const vault: ClusterKept | null = await clusterKept_read(builder, name, record.region);
  const lock: KeptLock = lock_newer(lock_read(record, true), vault?.lock) as KeptLock;
  const parts: KeptParts | undefined = keptParts_newer(record, vault?.kept);
  const files: KeptFiles | undefined = keptFiles_read(record);
  const declared: KeptDeclared | undefined = declared_newer(keptDeclared_read(store, record), vault?.declared);
  const cubeHosts: ReadonlyArray<string> | undefined = cubeHosts_pick(record, vault?.cubeHosts);
  const history: ClusterEvent[] = history_merge(record.history, vault?.history);
  // The file system is this host's word alone, as before: a file system deleted here (--all) leaves the keep.
  const kept: ClusterKept = {
    cluster: name, lock, ...(parts === undefined ? {} : { kept: parts }), ...(files === undefined ? {} : { files }),
    ...(declared === undefined ? {} : { declared }), ...(cubeHosts === undefined ? {} : { cubeHosts }), ...(history.length === 0 ? {} : { history }),
  };
  await builder.keep_write({ region: record.region, name: clusterKeepName_derive(name), content: keptContent_render(kept) }, call);
  clusterKept_adopt(store, name, kept);
}

/**
 * The vault's keep read again and taken into the record, with whether the vault answered.
 *
 * @example
 * const read: KeptRefresh = await clusterKept_refresh(builder, store, 'trial');
 */
export interface KeptRefresh {
  /** The record after the read. */
  readonly record: ClusterRecord;
  /** True when the vault answered; false when it did not, or this cloud keeps nothing. */
  readonly reached: boolean;
}

/**
 * The keep as the tenancy holds it now, taken into the record; this host's
 * copy as it was when the vault does not answer or this cloud keeps nothing.
 *
 * @param builder - The cloud, or null.
 * @param store - The clusters.
 * @param name - The cluster; its record must exist.
 * @returns The record after the read, and whether the vault answered.
 *
 * @example
 * const { record, reached } = await clusterKept_refresh(builder, store, 'blt');
 */
export async function clusterKept_refresh(builder: CloudBuilder | null, store: ClusterStore, name: string): Promise<KeptRefresh> {
  const record: ClusterRecord = store.record_read(name) as ClusterRecord;
  if (builder?.keep_read === undefined) return { record, reached: false };
  try {
    clusterKept_adopt(store, name, await clusterKept_read(builder, name, record.region));
  } catch {
    // The vault did not answer: the record stays as last read.
    return { record: store.record_read(name) as ClusterRecord, reached: false };
  }
  return { record: store.record_read(name) as ClusterRecord, reached: true };
}

/**
 * The lock as the tenancy keeps it now, taken into the record ({@link clusterKept_refresh}).
 *
 * @param builder - The cloud, or null.
 * @param store - The clusters.
 * @param name - The cluster; its record must exist.
 * @returns The record after the read.
 *
 * @example
 * const record: ClusterRecord = await clusterLock_refresh(builder, store, 'blt');
 */
export async function clusterLock_refresh(builder: CloudBuilder | null, store: ClusterStore, name: string): Promise<ClusterRecord> {
  return (await clusterKept_refresh(builder, store, name)).record;
}

/**
 * Adds one line to the cluster's history on its record, the newest
 * {@link CLUSTER_HISTORY_MAX} kept; the next write to the vault carries it.
 *
 * @param store - The clusters.
 * @param name - The cluster; a record not kept is left alone.
 * @param what - What happened, in a few plain words (`build started at compartment`).
 * @param at - When; now by default.
 *
 * @example
 * clusterHistory_append(store, 'trial', 'torn down; its file system kept');
 */
export function clusterHistory_append(store: ClusterStore, name: string, what: string, at: string = new Date().toISOString()): void {
  if (store.record_read(name) === null) return;
  store.record_update(name, (current: ClusterRecord): void => { current.history = history_merge(current.history, [{ at, what }]); });
}

/**
 * Writes the keep to the tenancy at the end of an act (a build's pass, a
 * teardown); a refusal leaves it on this host and is logged.
 *
 * @param call - The act's log and stop.
 * @param store - The clusters.
 * @param builder - The cloud.
 * @param name - The cluster.
 *
 * @example
 * await clusterKept_sync(call, store, builder, 'trial');
 */
export async function clusterKept_sync(call: BuildCall, store: ClusterStore, builder: CloudBuilder, name: string): Promise<void> {
  if (builder.keep_write === undefined || store.record_read(name) === null) return;
  try {
    await clusterKept_write(builder, store, name, call);
  } catch (error: unknown) {
    call.log(`the cluster's record is saved on this host only: writing it to the tenancy failed (${error instanceof Error ? error.message : String(error)})`);
  }
}

/**
 * What the tenancy keeps of a cluster torn down, to start it over from on a
 * host with no record of it.
 *
 * @example
 * const restore: ClusterRestore = { spec, baseDomain: 'oci.example.org', gone: '2026-12-18T00:00:00.000Z', history: [], cubeHosts: [] };
 */
export interface ClusterRestore {
  /** Its last spec. */
  readonly spec: ClusterSpec;
  /** The DNS zone its names lived under. */
  readonly baseDomain: string;
  /** When it was torn down. */
  readonly gone: string;
  /** Its history, oldest first. */
  readonly history: ReadonlyArray<ClusterEvent>;
  /** The hosts CUBE was given on it. */
  readonly cubeHosts: ReadonlyArray<string>;
}

/**
 * Why the tenancy's keep could not be read.
 *
 * @example
 * const unread: KeepUnread = { unread: 'vault down' };
 */
export interface KeepUnread {
  /** Why, as the cloud said it. */
  readonly unread: string;
}

/** What {@link clusterRestore_read} finds of a name in the tenancy. */
export type RestoreRead = ClusterRestore | 'standing' | 'none' | KeepUnread;

/**
 * What a cluster the tenancy keeps left to start over from, read for
 * `cluster new <name>` on a host with no record of it.
 *
 * @param builder - The cloud, or null.
 * @param name - The cluster.
 * @param region - The session's region, where its vault is.
 * @returns What to start over from; `standing` when the tenancy keeps it not torn down (built or declared on another host); `none` when it keeps no spec of it or this cloud keeps nothing; `unread` with why when the vault did not answer.
 *
 * @example
 * const read: RestoreRead = await clusterRestore_read(builder, 'blt', 'us-ashburn-1');
 */
export async function clusterRestore_read(builder: CloudBuilder | null, name: string, region: string): Promise<RestoreRead> {
  if (builder?.keep_read === undefined) return 'none';
  let kept: ClusterKept | null;
  try {
    kept = await clusterKept_read(builder, name, region);
  } catch (error: unknown) {
    return { unread: error instanceof Error ? error.message : String(error) };
  }
  if (kept?.declared === undefined) return 'none';
  if (kept.declared.gone === undefined) return 'standing';
  const read = specYaml_parse(kept.declared.spec);
  if (!('spec' in read)) return 'none';
  return { spec: read.spec, baseDomain: kept.declared.baseDomain, gone: kept.declared.gone, history: kept.history ?? [], cubeHosts: kept.cubeHosts ?? [] };
}

/**
 * Where the cluster's spec and history are kept, in a line for `cluster status`.
 *
 * @param record - Its record, as last read.
 * @param reached - Whether the vault answered the read just made.
 * @returns The line.
 *
 * @example
 * clusterKept_line(record, true); // 'spec kept in the tenancy (declared 2026-12-19 03:00 UTC); history: 4 lines kept (the newest 20 at most), last 2026-12-19 03:10 UTC build ended: every step done'
 */
export function clusterKept_line(record: ClusterRecord, reached: boolean): string {
  const at: string = declaredAt_read(record);
  const where: string = !reached
    ? 'spec on this host only: the tenancy did not answer, so this is the copy kept here'
    : specKept_is(record) ? `spec kept in the tenancy (as of ${minute_say(at)})` : `spec on this host only (as of ${minute_say(at)}): the tenancy holds no copy of it yet`;
  const history: ReadonlyArray<ClusterEvent> = record.history ?? [];
  const last: ClusterEvent | undefined = history.at(-1);
  const lines: string = last === undefined ? 'history: none yet' : `history: ${String(history.length)} line${history.length === 1 ? '' : 's'} kept (the newest ${String(CLUSTER_HISTORY_MAX)} at most), last ${minute_say(last.at)} ${last.what}`;
  return `${where}; ${lines}`;
}

/**
 * A time to the minute, for a readout.
 *
 * @param time - An ISO time.
 * @returns `2026-12-19 03:10 UTC`.
 */
function minute_say(time: string): string {
  return `${time.slice(0, 16).replace('T', ' ')} UTC`;
}
