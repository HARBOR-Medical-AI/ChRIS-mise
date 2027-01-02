/**
 * @file Persistent checkpoints for the daemon process index.
 *
 * The checkpoint is a directory of shards under an identity-keyed,
 * mode-0700 folder: `roster.json` (the feed index) and one `feed-<id>.json`
 * per feed that holds topology. A mutation to one feed rewrites one shard,
 * so a growing 80k-node feed never drags the whole index back to disk, and
 * a torn write can damage at most one feed. Every file is mode 0600 and
 * written with a same-directory atomic rename.
 *
 * Restore reads the roster and every shard, assembles one snapshot, and
 * validates it whole before replacing live cache state — a shard whose feed
 * is not in the roster is an orphan and is ignored. A legacy single-file v2
 * checkpoint is read once and migrated into shards.
 *
 * The watcher persists what changed, throttled per shard: a shard is
 * written no more than once per {@link PROC_CHECKPOINT_FLOOR_MS}, and never
 * later than that after its first pending mutation. It keeps the index from
 * the moment its feed list is whole, not from the end of the topology index:
 * an identity that sees every feed (an admin on a CUBE of a million jobs)
 * sweeps for days, and a daemon restarted inside that had written nothing.
 * Until the sweep ends, only the roster and the feeds whose topology is
 * whole are written; a restore of that walks the rest feed by feed.
 *
 * Whether the index is kept, and how its last write went, is said by
 * {@link procCheckpointKeeping_get}: a writer that was never armed, or whose
 * writes fail, is a fact a readout names, never a silence.
 *
 * Beside the index, the folder keeps where a surface last laid the space
 * out, one `layout-<name>.json` per layout: the universe is placed once per
 * identity, not once per browser, and every surface after the first draws
 * at once from the session's copy.
 *
 * @module
 */
import { createHash } from 'crypto';
import { promises as fs, type Stats } from 'fs';
import { basename, dirname, join } from 'path';

import { xdgDir_resolve, recordFile_writeAsync, type RecordWrite } from '@fnndsc/fond';

import {
  procCache_get,
  status_isTerminal,
  type ProcCacheChange,
  type ProcCacheSnapshot,
  type ProcFeed,
  type ProcFeedSnapshot,
  type ProcInstance,
  type ProcFeedDataFacts,
} from './procCache';
import { identityCache_usable, identityChange_listen, identityEpoch_get } from '../connect/identityEpoch';
import { errorStack } from '../error/errorStack';

// v3: per-feed shards. v2 (one file, instances with metrics) is still read
// for migration; v1 never carried metrics and is not read.
const PROC_CHECKPOINT_SCHEMA: number = 3;
const LEGACY_CHECKPOINT_SCHEMA: number = 2;
const ROSTER_FILE: string = 'roster.json';
const SHARD_PATTERN: RegExp = /^feed-(\d+)\.json$/;

/** Minimum spacing between two writes of the same shard. */
export const PROC_CHECKPOINT_FLOOR_MS: number = 30 * 1000;

interface LegacyCheckpointFile {
  schemaVersion: number;
  identity: string;
  writtenAt: string;
  snapshot: ProcCacheSnapshot;
}

interface RosterFile {
  schemaVersion: number;
  identity: string;
  writtenAt: string;
  feeds: ProcFeed[];
  /** Feeds marked NEW since the last visit; absent in a roster written before the mark existed. */
  unseen?: number[];
}

interface ShardFile {
  schemaVersion: number;
  identity: string;
  writtenAt: string;
  feedID: number;
  loaded: boolean;
  instances: ProcInstance[];
  /** What the feed's data is; absent from a shard written before it was read, or before facts existed. */
  dataFacts?: ProcFeedDataFacts;
}

/** The formats a feed's data facts may name. */
const DATA_FORMATS: ReadonlySet<string> = new Set(['dicom', 'nifti', 'mgz', 'jpeg', 'png', 'other', 'unknown']);

/**
 * Validates a feed's data facts, read back from a shard. A shard whose facts
 * fail keeps its topology and loses only the facts: they are read again.
 *
 * @param value - Parsed facts candidate.
 * @returns True when the facts are well formed.
 */
export function dataFacts_check(value: unknown): value is ProcFeedDataFacts {
  if (!value || typeof value !== 'object') return false;
  const facts = value as Record<string, unknown>;
  const optionalText = (key: string): boolean => facts[key] === undefined || typeof facts[key] === 'string';
  return typeof facts['format'] === 'string' && DATA_FORMATS.has(facts['format'])
    && optionalText('modality') && optionalText('seriesDescription') && optionalText('reason')
    && (facts['sourceFeed'] === undefined || integer_check(facts['sourceFeed']))
    && (facts['reader'] === undefined || integer_check(facts['reader']));
}

/**
 * Outcome of attempting to restore a local process-cache checkpoint.
 *
 * @property restored - Whether validated snapshot data replaced the cache.
 * @property count - Number of restored plugin instances.
 * @property writtenAt - Checkpoint creation time when restoration succeeded.
 * @property reason - Human-readable reason when restoration was skipped.
 * @property migrated - True when a legacy single-file checkpoint was
 *   converted into shards during this restore.
 */
export interface ProcCheckpointRestoreResult {
  restored: boolean;
  count: number;
  writtenAt?: string;
  reason?: string;
  migrated?: boolean;
  /** Feeds whose shard was left out of a restore, each with why (`feed 800: instance 7209 names parent 7203, …`). */
  torn?: string[];
}

/**
 * Whether this session's /proc index is being kept on disk, and how its
 * last write went.
 *
 * @example
 * ```ts
 * const keeping: ProcCheckpointKeeping = { kept: true, writtenAt: '2026-12-16T23:50:45.229Z' };
 * ```
 */
export interface ProcCheckpointKeeping {
  /** Whether a writer is armed for the session's identity. */
  kept: boolean;
  /** Why the index is not kept, when it is not. */
  why?: string;
  /** When a write last landed on disk. */
  writtenAt?: string;
  /** What the last write's failure said; cleared by the next write that lands. */
  failure?: string;
  /** Bytes of the index on disk (the roster and every feed's file), once any is there. */
  bytes?: number;
  /** Feeds whose file is on disk, once any is there. */
  feeds?: number;
}

/** The session's keeping, as the writer last left it. */
let keeping: ProcCheckpointKeeping = { kept: false, why: 'no checkpoint writer was started' };

/** The index files in the watched folder, by name, with their sizes: kept as the writer writes, never re-read. */
interface KeptFolder {
  /** The folder. */
  dir: string;
  /** Each index file's size in bytes. */
  sizes: Map<string, number>;
  /** Their sum. */
  bytes: number;
  /** How many are a feed's file. */
  feeds: number;
}

/** The watched folder's tally, or null while no writer is armed. */
let keptFolder: KeptFolder | null = null;

/** Who hears each change to the keeping: a host's readout says the first write. */
const keepingListeners: Set<(keeping: ProcCheckpointKeeping) => void> = new Set();

/**
 * Hears each change to what is kept on disk: a write that lands, or the
 * folder's tally once it is read at the writer's start.
 *
 * @param listener - Called with the keeping as it now stands.
 * @returns Stops listening.
 *
 * @example
 * const stop: () => void = procCheckpointKeeping_listen((kept) => log(kept.bytes));
 */
export function procCheckpointKeeping_listen(listener: (keeping: ProcCheckpointKeeping) => void): () => void {
  keepingListeners.add(listener);
  return (): void => { keepingListeners.delete(listener); };
}

/** Tells every listener the keeping as it now stands. */
function keeping_announce(): void {
  const now: ProcCheckpointKeeping = procCheckpointKeeping_get();
  for (const keeping_hear of keepingListeners) keeping_hear(now);
}

/**
 * Notes one index file written or removed in the watched folder.
 *
 * @param path - The file.
 * @param bytes - Its size now, or null when it was removed.
 *
 * @example
 * keptFile_note('/cache/chell/proc/ab12/feed-7.json', 2048);
 */
function keptFile_note(path: string, bytes: number | null): void {
  const folder: KeptFolder | null = keptFolder;
  if (folder === null || dirname(path) !== folder.dir) return;
  const name: string = basename(path);
  const isShard: boolean = SHARD_PATTERN.test(name);
  if (name !== ROSTER_FILE && !isShard) return;
  const before: number | undefined = folder.sizes.get(name);
  if (before !== undefined) {
    folder.bytes -= before;
    if (isShard) folder.feeds--;
    folder.sizes.delete(name);
  }
  if (bytes === null) return;
  folder.sizes.set(name, bytes);
  folder.bytes += bytes;
  if (isShard) folder.feeds++;
}

/**
 * Reads the watched folder's sizes once, as the writer starts: what a
 * restored checkpoint already holds. A file written since is not read over.
 *
 * @param folder - The tally to fill.
 * @returns Resolves when the folder was read (or found missing).
 */
async function keptFolder_seed(folder: KeptFolder): Promise<void> {
  let names: string[];
  try {
    names = await fs.readdir(folder.dir);
  } catch {
    return;
  }
  let newest: number = 0;
  for (const name of names) {
    if (name !== ROSTER_FILE && !SHARD_PATTERN.test(name)) continue;
    if (folder.sizes.has(name)) continue;
    const stat: Stats | null = await fs.stat(join(folder.dir, name)).catch((): null => null);
    if (stat === null || keptFolder !== folder || folder.sizes.has(name)) continue;
    keptFile_note(join(folder.dir, name), stat.size);
    newest = Math.max(newest, stat.mtimeMs);
  }
  if (keptFolder !== folder) return;
  if (keeping.writtenAt === undefined && newest > 0) keeping = { ...keeping, writtenAt: new Date(newest).toISOString() };
  keeping_announce();
}

/**
 * Arms the keeping for a writer that starts: the index is kept, and the
 * tally of its folder begins. What is on disk is read once here and kept as
 * the writer writes, so a readout never scans the folder.
 *
 * @param dir - The identity's checkpoint folder.
 * @returns The tally, now the one in force.
 */
function keptFolder_arm(dir: string): KeptFolder {
  keeping = { kept: true };
  const folder: KeptFolder = { dir, sizes: new Map(), bytes: 0, feeds: 0 };
  keptFolder = folder;
  void keptFolder_seed(folder);
  return folder;
}

/**
 * Says whether the /proc index is kept on disk, and how its last write went.
 *
 * @returns A copy of the keeping state.
 *
 * @example
 * ```ts
 * const keeping: ProcCheckpointKeeping = procCheckpointKeeping_get();
 * if (keeping.failure !== undefined) console.log(`not saved: ${keeping.failure}`);
 * ```
 */
export function procCheckpointKeeping_get(): ProcCheckpointKeeping {
  const folder: KeptFolder | null = keptFolder;
  if (folder === null || folder.sizes.size === 0) return { ...keeping };
  return { ...keeping, bytes: folder.bytes, feeds: folder.feeds };
}

/**
 * Records that the index is not kept on disk, and why: a host that does not
 * arm the writer says so here rather than leaving the readout to guess.
 *
 * @param why - Why no writer keeps the index.
 *
 * @example
 * ```ts
 * procCheckpointKeeping_refuse('the session names no identity');
 * ```
 */
export function procCheckpointKeeping_refuse(why: string): void {
  keeping = { kept: false, why };
}

/**
 * Records a write that landed on disk, clearing any failure before it.
 *
 * @param writtenAt - The write's time.
 *
 * @example
 * keepingWrite_land(new Date().toISOString());
 */
function keepingWrite_land(writtenAt: string): void {
  keeping = { kept: keeping.kept, ...(keeping.why !== undefined ? { why: keeping.why } : {}), writtenAt };
  keeping_announce();
}

/**
 * Records a write that did not land, and names it on the error stack.
 *
 * @param failure - What went wrong, in words.
 *
 * @example
 * keepingWrite_fail('the roster was not confirmed on disk');
 */
function keepingWrite_fail(failure: string): void {
  keeping = { ...keeping, failure };
  errorStack.stack_push('warning', `proc checkpoint: not written — ${failure}`);
}

/**
 * Whether the index as it stands is whole: a sweep made it current, or it
 * came back from a checkpoint. Anything else is a feed list whose topology
 * is still arriving, of which the watcher writes only the roster and the
 * feeds already whole.
 *
 * @returns True when every shard the cache holds may be written.
 *
 * @example
 * const partial: boolean = !index_isWhole();
 */
function index_isWhole(): boolean {
  const state: string = procCache_get().lifecycle_get().state;
  return state === 'current' || state === 'restored';
}

/**
 * Whether the index is worth keeping at all: whole, or with its feed list
 * read in full. An empty cache, or one whose feed list is still being read,
 * is never written over what is on disk.
 *
 * @returns True when a change may be written.
 *
 * @example
 * if (index_isKeepable()) shard_schedule('roster');
 */
function index_isKeepable(): boolean {
  return index_isWhole() || procCache_get().built;
}

/** Returns the default directory for persistent process-cache files. */
function procCheckpointRoot_get(): string {
  return join(xdgDir_resolve('cache'), 'chell', 'proc');
}

/** Hashes an identity into a short, non-revealing directory key. */
function identityKey_get(identity: string): string {
  return createHash('sha256').update(identity).digest('hex').slice(0, 16);
}

/**
 * Builds the legacy (v2, single-file) checkpoint path for an identity.
 *
 * @param identity - Canonical ChRIS identity string.
 * @param root - Checkpoint directory override.
 * @returns The v2 file path, read only for migration.
 */
export function procCheckpointPath_get(identity: string, root: string = procCheckpointRoot_get()): string {
  return join(root, `proc-${identityKey_get(identity)}-v${LEGACY_CHECKPOINT_SCHEMA}.json`);
}

/**
 * Builds the identity-keyed checkpoint directory without exposing the identity.
 *
 * @param identity - Canonical ChRIS identity string.
 * @param root - Checkpoint directory override.
 * @returns The directory holding `roster.json` and the feed shards.
 */
export function procCheckpointDir_get(identity: string, root: string = procCheckpointRoot_get()): string {
  return join(root, identityKey_get(identity));
}

/** Path of one feed's shard inside a checkpoint directory. */
function shardPath_get(dir: string, feedID: number): string {
  return join(dir, `feed-${feedID}.json`);
}

/** Reports whether a value is a finite integer. */
function integer_check(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value);
}

/** Reports whether a value is a structurally valid persisted feed. */
function procFeed_check(value: unknown): value is ProcFeed {
  if (!value || typeof value !== 'object') return false;
  const feed: Partial<ProcFeed> = value as Partial<ProcFeed>;
  return integer_check(feed.id) &&
    typeof feed.title === 'string' &&
    typeof feed.ownerUsername === 'string' &&
    typeof feed.public === 'boolean' &&
    typeof feed.creationDate === 'string' &&
    integer_check(feed.finishedJobs) &&
    integer_check(feed.erroredJobs) &&
    integer_check(feed.startedJobs) &&
    integer_check(feed.scheduledJobs) &&
    integer_check(feed.cancelledJobs) &&
    integer_check(feed.createdJobs);
}

/**
 * Whether a persisted status is one an instance may be saved in: none yet,
 * or a terminal one.
 *
 * @param status - The persisted status.
 * @returns True when it is null or a terminal status.
 */
function procInstanceStatus_check(status: Partial<ProcInstance>['status']): boolean {
  return status === null ||
    (typeof status === 'string' && status_isTerminal(status));
}

/**
 * Whether a persisted instance's run record is well formed: its start, end,
 * output size, pipeline and workflow each absent or of its kind (the last
 * two may be null).
 *
 * @param instance - The persisted instance.
 * @returns True when every run field is absent or well formed.
 */
function procInstanceMetrics_check(instance: Partial<ProcInstance>): boolean {
  return (instance.startedAt === undefined || typeof instance.startedAt === 'string') &&
    (instance.finishedAt === undefined || typeof instance.finishedAt === 'string') &&
    (instance.outputBytes === undefined || typeof instance.outputBytes === 'number') &&
    (instance.pipelineName === undefined || instance.pipelineName === null || typeof instance.pipelineName === 'string') &&
    (instance.errorCode === undefined || typeof instance.errorCode === 'string') &&
    (instance.workflowID === undefined || instance.workflowID === null || typeof instance.workflowID === 'number');
}

/** Reports whether a value is a structurally valid persisted instance. */
function procInstance_check(value: unknown): value is ProcInstance {
  if (!value || typeof value !== 'object') return false;
  const instance: Partial<ProcInstance> = value as Partial<ProcInstance>;
  const parentValid: boolean = instance.parentID === null || integer_check(instance.parentID);
  const pluginTypeValid: boolean = instance.pluginType === undefined || typeof instance.pluginType === 'string';
  const statusValid: boolean = procInstanceStatus_check(instance.status);
  const joinsValid: boolean = instance.joinParentIDs === undefined ||
    (Array.isArray(instance.joinParentIDs) && instance.joinParentIDs.every(integer_check));
  const metricsValid: boolean = procInstanceMetrics_check(instance);
  return metricsValid &&
    integer_check(instance.id) &&
    integer_check(instance.feedID) &&
    parentValid &&
    typeof instance.pluginName === 'string' &&
    pluginTypeValid &&
    instance.params === null &&
    statusValid &&
    joinsValid;
}

/**
 * Why one feed's shard cannot stand on its own, or null when it can: every
 * instance well formed and of this feed, ids unique, every parent and join
 * parent present in the shard, no cycle. A shard written from a walk that
 * lost a row (observed: 475 of a feed's 477 instances, two naming a parent
 * the walk never saw) fails here and costs its feed, not the checkpoint.
 *
 * @param feedID - The feed the shard claims.
 * @param instances - The shard's instances, unvalidated.
 * @returns The first fault found, in words, or null.
 */
function shardGraph_fault(feedID: number, instances: unknown[]): string | null {
  if (!instances.every(procInstance_check)) return 'an instance is malformed';
  const byID: Map<number, ProcInstance> = new Map();
  for (const instance of instances) {
    if (instance.feedID !== feedID) return `instance ${instance.id} belongs to feed ${instance.feedID}`;
    if (byID.has(instance.id)) return `instance ${instance.id} appears twice`;
    byID.set(instance.id, instance);
  }
  for (const instance of byID.values()) {
    const fault: string | null = shardInstanceParents_fault(instance, byID);
    if (fault !== null) return fault;
  }
  return null;
}

/**
 * Why one instance of a shard does not stand on the shard's own instances,
 * or null when it does: its parent and each join parent held (a join
 * parent never the instance itself), and no cycle above it.
 *
 * @param instance - The instance.
 * @param byID - The shard's instances, by id.
 * @returns The first fault found, in words, or null.
 */
function shardInstanceParents_fault(instance: ProcInstance, byID: Map<number, ProcInstance>): string | null {
  if (instance.parentID !== null && !byID.has(instance.parentID)) {
    return `instance ${instance.id} names parent ${instance.parentID}, which the shard does not hold`;
  }
  for (const id of instance.joinParentIDs ?? []) {
    if (id === instance.id || !byID.has(id)) return `instance ${instance.id} names join parent ${id}, which the shard does not hold`;
  }
  const parent: ProcInstance | undefined = instance.parentID === null ? undefined : byID.get(instance.parentID);
  if (ancestry_isCyclic(instance.id, parent, byID)) return `instance ${instance.id} sits on a cycle`;
  return null;
}

/**
 * Whether the chain of parents above an instance comes back on itself.
 *
 * @param id - The instance's id.
 * @param parent - Its parent, or undefined for a root.
 * @param byID - The instances the chain is read through, by id.
 * @returns True when an ancestor repeats (the instance's own id included).
 */
function ancestry_isCyclic(id: number, parent: ProcInstance | undefined, byID: Map<number, ProcInstance>): boolean {
  const ancestors: Set<number> = new Set([id]);
  let ancestor: ProcInstance | undefined = parent;
  while (ancestor) {
    if (ancestors.has(ancestor.id)) return true;
    ancestors.add(ancestor.id);
    ancestor = ancestor.parentID === null ? undefined : byID.get(ancestor.parentID);
  }
  return false;
}

/**
 * Validates all snapshot fields and graph relationships before restoration.
 *
 * @param value - Parsed checkpoint snapshot candidate.
 * @returns True when feeds, instances, loaded markers, and parent graphs are safe.
 */
function procCacheSnapshot_check(value: unknown): value is ProcCacheSnapshot {
  if (!value || typeof value !== 'object') return false;
  const snapshot: Partial<ProcCacheSnapshot> = value as Partial<ProcCacheSnapshot>;
  if (!snapshotRows_check(snapshot)) {
    return false;
  }

  const feedIDs: Set<number> = new Set(snapshot.feeds.map((feed: ProcFeed): number => feed.id));
  const instanceByID: Map<number, ProcInstance> = new Map(
    snapshot.instances.map((instance: ProcInstance): [number, ProcInstance] => [instance.id, instance]),
  );
  if (!snapshotIDs_check(snapshot, feedIDs, instanceByID)) {
    return false;
  }

  for (const instance of snapshot.instances) {
    if (!snapshotInstance_stands(instance, feedIDs, instanceByID)) return false;
  }
  return true;
}

/** A snapshot whose three lists are there, as `snapshotRows_check` found them. */
type SnapshotRows = Partial<ProcCacheSnapshot> & Pick<ProcCacheSnapshot, 'feeds' | 'instances' | 'topologyLoaded'>;

/**
 * Whether a snapshot's feeds, instances and loaded marks are lists of
 * well-formed entries.
 *
 * @param snapshot - The snapshot candidate.
 * @returns True when all three are lists and every entry is well formed.
 */
function snapshotRows_check(snapshot: Partial<ProcCacheSnapshot>): snapshot is SnapshotRows {
  return Array.isArray(snapshot.feeds) &&
    Array.isArray(snapshot.instances) &&
    Array.isArray(snapshot.topologyLoaded) &&
    snapshot.feeds.every(procFeed_check) &&
    snapshot.instances.every(procInstance_check) &&
    snapshot.topologyLoaded.every(integer_check);
}

/**
 * Whether a snapshot's ids are unique (feeds, instances and loaded marks)
 * and every loaded mark names a feed it holds.
 *
 * @param snapshot - The snapshot, its lists well formed.
 * @param feedIDs - Its feeds' ids.
 * @param instanceByID - Its instances, by id.
 * @returns True when no id repeats and no loaded mark is a stranger.
 */
function snapshotIDs_check(snapshot: SnapshotRows, feedIDs: Set<number>, instanceByID: Map<number, ProcInstance>): boolean {
  return !(feedIDs.size !== snapshot.feeds.length ||
      instanceByID.size !== snapshot.instances.length ||
      new Set(snapshot.topologyLoaded).size !== snapshot.topologyLoaded.length ||
      snapshot.topologyLoaded.some((feedID: number): boolean => !feedIDs.has(feedID)));
}

/**
 * Whether one instance of a snapshot stands: its feed held, its parent and
 * each join parent held in its own feed (a join parent never itself), and
 * no cycle above it.
 *
 * @param instance - The instance.
 * @param feedIDs - The snapshot's feeds' ids.
 * @param instanceByID - The snapshot's instances, by id.
 * @returns True when the instance stands.
 */
function snapshotInstance_stands(instance: ProcInstance, feedIDs: Set<number>, instanceByID: Map<number, ProcInstance>): boolean {
  if (!feedIDs.has(instance.feedID)) return false;
  const parent: ProcInstance | undefined = instance.parentID === null
    ? undefined
    : instanceByID.get(instance.parentID);
  if (instance.parentID !== null && (!parent || parent.feedID !== instance.feedID)) return false;
  if (instance.joinParentIDs?.some((id: number): boolean => {
    const joinParent: ProcInstance | undefined = instanceByID.get(id);
    return !joinParent || joinParent.feedID !== instance.feedID || id === instance.id;
  })) return false;
  return !ancestry_isCyclic(instance.id, parent, instanceByID);
}

/** Shared header checks for any checkpoint file of the current schema. */
function header_check(value: unknown, identity: string): value is { identity: string; writtenAt: string } {
  if (!value || typeof value !== 'object') return false;
  const file: Partial<RosterFile> = value as Partial<RosterFile>;
  return file.schemaVersion === PROC_CHECKPOINT_SCHEMA &&
    file.identity === identity &&
    typeof file.writtenAt === 'string' &&
    !Number.isNaN(Date.parse(file.writtenAt));
}

/** Reports whether parsed JSON is a compatible roster file for an identity. */
function rosterFile_check(value: unknown, identity: string): value is RosterFile {
  return header_check(value, identity) && Array.isArray((value as Partial<RosterFile>).feeds);
}

/** Reports whether parsed JSON is a compatible shard file for an identity. */
function shardFile_check(value: unknown, identity: string): value is ShardFile {
  if (!header_check(value, identity)) return false;
  const file: Partial<ShardFile> = value as Partial<ShardFile>;
  return integer_check(file.feedID) && typeof file.loaded === 'boolean' && Array.isArray(file.instances);
}

/** Reports whether parsed JSON is a compatible legacy (v2) checkpoint for an identity. */
function legacyFile_check(value: unknown, identity: string): value is LegacyCheckpointFile {
  if (!value || typeof value !== 'object') return false;
  const file: Partial<LegacyCheckpointFile> = value as Partial<LegacyCheckpointFile>;
  return file.schemaVersion === LEGACY_CHECKPOINT_SCHEMA &&
    file.identity === identity &&
    typeof file.writtenAt === 'string' &&
    !Number.isNaN(Date.parse(file.writtenAt)) &&
    procCacheSnapshot_check(file.snapshot);
}

/** Reads and parses one JSON file; null when it does not exist. */
async function json_read(path: string): Promise<unknown> {
  try {
    return JSON.parse(await fs.readFile(path, 'utf8'));
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/**
 * Names why a shard could not be read: the system's error code (`EIO` from
 * a bad sector, `EACCES`), or `not JSON` for a file cut short by a crash.
 *
 * @param error - What reading the shard threw.
 * @returns The fault's name.
 */
function shardReadFault_name(error: unknown): string {
  if (error instanceof SyntaxError) return 'not JSON';
  const code: unknown = (error as NodeJS.ErrnoException | null)?.code;
  if (typeof code === 'string') return code;
  return error instanceof Error ? error.message : String(error);
}

/**
 * Writes one mode-0600 JSON file through a same-directory atomic rename.
 *
 * @param path - The file.
 * @param value - What it holds.
 * @returns Whether the commit is confirmed on disk.
 */
async function json_write(path: string, value: unknown): Promise<RecordWrite> {
  const text: string = `${JSON.stringify(value)}\n`;
  const written: RecordWrite = await recordFile_writeAsync(path, text, { mode: 0o600 });
  // In place, confirmed or not: the folder's tally counts what is there.
  keptFile_note(path, Buffer.byteLength(text));
  return written;
}

/** Ensures the checkpoint directory exists, private to the user. */
async function dir_ensure(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  await fs.chmod(dirname(dir), 0o700);
  await fs.chmod(dir, 0o700);
}

/**
 * The feeds a roster marks unseen, whole ids only; none from a roster
 * written before the mark existed.
 *
 * @param roster - The roster.
 * @returns The unseen feeds' ids.
 */
function rosterUnseen_read(roster: RosterFile): number[] {
  return Array.isArray(roster.unseen) ? roster.unseen.filter((id: unknown): id is number => Number.isInteger(id)) : [];
}

/**
 * Whether parsed JSON is a compatible roster file for an identity whose
 * every feed is well formed.
 *
 * @param value - The parsed roster.
 * @param identity - Canonical ChRIS identity string.
 * @returns True when the roster may be read.
 */
function rosterFile_fits(value: unknown, identity: string): value is RosterFile {
  return rosterFile_check(value, identity) && value.feeds.every(procFeed_check);
}

/**
 * Whether parsed JSON is a compatible shard file for an identity that
 * holds the feed its file name says.
 *
 * @param value - The parsed shard.
 * @param identity - Canonical ChRIS identity string.
 * @param feedID - The feed its file name says.
 * @returns True when the shard may be read as that feed's.
 */
function shardFile_fits(value: unknown, identity: string, feedID: number): value is ShardFile {
  return shardFile_check(value, identity) && value.feedID === feedID;
}

/**
 * Takes a shard that stands into a snapshot: its instances, its feed's
 * loaded mark when the shard was loaded, and its data facts when they are
 * well formed.
 *
 * @param snapshot - The snapshot being assembled; added to in place.
 * @param feedID - The shard's feed.
 * @param shard - The shard.
 */
function shard_take(snapshot: ProcCacheSnapshot, feedID: number, shard: ShardFile): void {
  snapshot.instances.push(...shard.instances);
  if (shard.loaded) snapshot.topologyLoaded.push(feedID);
  if (shard.dataFacts !== undefined && dataFacts_check(shard.dataFacts) && snapshot.dataFacts !== undefined) snapshot.dataFacts[feedID] = shard.dataFacts;
}

/**
 * Assembles the sharded checkpoint into one snapshot. Shards whose feed is
 * absent from the roster are orphans (a feed removed after its shard was
 * written) and are skipped; a shard that fails its own header check is
 * skipped too; a shard whose graph does not stand on its own (see
 * {@link shardGraph_fault}) is left out and named, and its feed stays in
 * the roster with no topology, to be walked again. A shard that cannot be
 * read or parsed is left out and named the same way. One bad file costs one
 * feed, not the checkpoint: on titan a single torn shard once refused
 * 210,010 instances and a restart booted cold, and on pangea one shard on a
 * failing disk sector (EIO) did the same to 738 good ones.
 *
 * @param dir - The checkpoint directory.
 * @param identity - Canonical ChRIS identity string.
 * @returns The assembled snapshot with its roster's write time and the
 *   torn shards' feeds, or null when there is no roster.
 */
async function shards_assemble(
  dir: string,
  identity: string,
): Promise<{ snapshot: ProcCacheSnapshot; writtenAt: string; torn: string[] } | null> {
  const roster: unknown = await json_read(join(dir, ROSTER_FILE));
  if (roster === null) return null;
  if (!rosterFile_fits(roster, identity)) throw new Error('incompatible checkpoint');
  const feedIDs: Set<number> = new Set(roster.feeds.map((feed: ProcFeed): number => feed.id));

  const unseen: number[] = rosterUnseen_read(roster);
  const snapshot: ProcCacheSnapshot = { feeds: roster.feeds, instances: [], topologyLoaded: [], dataFacts: {}, unseen };
  let skipped: number = 0;
  const torn: string[] = [];
  for (const name of await fs.readdir(dir)) {
    const match: RegExpMatchArray | null = SHARD_PATTERN.exec(name);
    if (!match) continue;
    const feedID: number = Number(match[1]);
    if (!feedIDs.has(feedID)) { skipped++; continue; }
    let shard: unknown;
    try {
      shard = await json_read(join(dir, name));
    } catch (error: unknown) {
      torn.push(`feed ${feedID}: unreadable (${shardReadFault_name(error)})`);
      continue;
    }
    if (!shardFile_fits(shard, identity, feedID)) { skipped++; continue; }
    const fault: string | null = shardGraph_fault(feedID, shard.instances);
    if (fault !== null) { torn.push(`feed ${feedID}: ${fault}`); continue; }
    shard_take(snapshot, feedID, shard);
  }
  if (skipped > 0) {
    errorStack.stack_push('warning', `proc checkpoint: ${skipped} feed shard(s) skipped (orphaned or unreadable)`);
  }
  if (torn.length > 0) {
    errorStack.stack_push('warning', `proc checkpoint: ${torn.length} feed shard(s) torn, those feeds walk again — ${torn.join('; ')}`);
  }
  return { snapshot, writtenAt: roster.writtenAt, torn };
}

/**
 * Restores a matching, fully validated checkpoint into the process cache.
 * A sharded (v3) checkpoint is preferred; failing that, a legacy single-file
 * v2 checkpoint is restored and migrated into shards.
 *
 * @param identity - Canonical ChRIS identity string.
 * @param root - Checkpoint directory override.
 * @returns Restoration outcome without throwing for absent or invalid files.
 */
export async function procCheckpoint_restore(
  identity: string,
  root: string = procCheckpointRoot_get(),
): Promise<ProcCheckpointRestoreResult> {
  const dir: string = procCheckpointDir_get(identity, root);
  const began: number = identityEpoch_get();
  try {
    const assembled: { snapshot: ProcCacheSnapshot; writtenAt: string; torn: string[] } | null = await shards_assemble(dir, identity);
    // The identity changed while the checkpoint was being read: it is the one before's, and is not put into
    // the cache of whoever is connected now.
    if (began !== identityEpoch_get() || !identityCache_usable()) return { restored: false, count: 0, reason: 'the identity changed' };
    if (assembled) {
      if (!procCacheSnapshot_check(assembled.snapshot)) {
        return { restored: false, count: 0, reason: 'incompatible checkpoint' };
      }
      procCache_get().snapshot_restore(assembled.snapshot, assembled.writtenAt);
      return {
        restored: true,
        count: assembled.snapshot.instances.length,
        writtenAt: assembled.writtenAt,
        ...(assembled.torn.length > 0 ? { torn: assembled.torn } : {}),
      };
    }

    const legacy: unknown = await json_read(procCheckpointPath_get(identity, root));
    if (began !== identityEpoch_get() || !identityCache_usable()) return { restored: false, count: 0, reason: 'the identity changed' };
    if (legacy === null) return { restored: false, count: 0, reason: 'no checkpoint' };
    if (!legacyFile_check(legacy, identity)) {
      return { restored: false, count: 0, reason: 'incompatible checkpoint' };
    }
    procCache_get().snapshot_restore(legacy.snapshot, legacy.writtenAt);
    await procCheckpoint_save(identity, root);
    return { restored: true, count: legacy.snapshot.instances.length, writtenAt: legacy.writtenAt, migrated: true };
  } catch (error: unknown) {
    return {
      restored: false,
      count: 0,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Whether the in-memory roster is internally consistent: every feed whose
 * topology is loaded must exist in it. A cache violating that has been
 * amputated in memory (observed: a transiently-empty public-feeds walk
 * removed 641 feeds, and the watcher persisted the amputation over a good
 * checkpoint). Never durably replace good data with it.
 *
 * @returns True when the roster may be written.
 */
function roster_isConsistent(): boolean {
  const cache = procCache_get();
  const rosterIDs: Set<number> = new Set(cache.feedIDs_get());
  const orphaned: number = cache.shardedFeedIDs_get()
    .filter((id: number): boolean => cache.topologyLoaded_has(id) && !rosterIDs.has(id)).length;
  if (orphaned > 0) {
    keepingWrite_fail(`${orphaned} topology-loaded feeds missing from the roster (inconsistent snapshot)`);
    return false;
  }
  return true;
}

/**
 * Atomically writes the roster shard (the feed index) for an identity.
 *
 * @param identity - Canonical ChRIS identity string.
 * @param root - Checkpoint directory override.
 * @param partial - Whether the sweep still runs: the roster is kept, but the cache is not called checkpointed.
 * @returns True once the roster is written and its commit confirmed on disk;
 *   false when nothing was written (the roster inconsistent, another
 *   identity's) or the commit is unconfirmed, and then the cache is not
 *   marked checkpointed.
 */
export async function procCheckpointRoster_save(
  identity: string,
  root: string = procCheckpointRoot_get(),
  partial: boolean = false,
): Promise<boolean> {
  // Written only by the session's own identity's work: what other work sees of the tree is not its to save
  // under this name.
  if (!identityCache_usable()) return false;
  if (!roster_isConsistent()) return false;
  const dir: string = procCheckpointDir_get(identity, root);
  const cache = procCache_get();
  // What is written is the roster as it stands now, taken before anything is waited for: a change of
  // identity while the folder is being made cannot put the next identity's roster in this one's file.
  const began: number = identityEpoch_get();
  const file: RosterFile = {
    schemaVersion: PROC_CHECKPOINT_SCHEMA,
    identity,
    writtenAt: new Date().toISOString(),
    feeds: cache.feedIDs_get().map((id: number): ProcFeed => ({ ...cache.feed_get(id)! })),
    unseen: cache.unseen_get(),
  };
  await dir_ensure(dir);
  const written: RecordWrite = await json_write(join(dir, ROSTER_FILE), file);
  // A roster in place but not confirmed on disk may come back as the one before after a crash: the cache is
  // not called checkpointed on it.
  if (!written.durable) {
    keepingWrite_fail('the roster was not confirmed on disk');
    return false;
  }
  keepingWrite_land(file.writtenAt);
  // A roster written while the sweep still runs is kept, but the cache is not called checkpointed on it: what
  // it holds is a feed list, not yet the index.
  if (began === identityEpoch_get() && !partial) cache.checkpoint_mark(file.writtenAt);
  return true;
}

/**
 * Atomically writes one feed's shard, or removes it when the feed, still in
 * the cache, no longer holds topology. A feed gone from the cache is left
 * alone: its shard goes only in the sweep after a confirmed roster.
 *
 * @param identity - Canonical ChRIS identity string.
 * @param feedID - The feed whose shard to write.
 * @param root - Checkpoint directory override.
 * @param partial - Whether the sweep still runs: a feed whose topology is not whole is then left alone.
 * @returns Promise resolved after the shard is durable in place.
 */
export async function procCheckpointFeed_save(
  identity: string,
  feedID: number,
  root: string = procCheckpointRoot_get(),
  partial: boolean = false,
): Promise<void> {
  if (!identityCache_usable()) return;
  const dir: string = procCheckpointDir_get(identity, root);
  const cache = procCache_get();
  const snapshot: ProcFeedSnapshot = cache.feedSnapshot_create(feedID);
  const path: string = shardPath_get(dir, feedID);
  // A feed gone from the cache keeps its shard: the roster on disk may still name it (its rewrite may fail or be
  // unconfirmed), and only the sweep after a confirmed roster (procCheckpoint_save) removes what no roster names.
  if (!cache.feed_get(feedID)) return;
  // While the sweep runs, a feed whose topology is not whole is part-way through being read: it is neither
  // written nor removed, and a restore walks it again.
  if (!snapshot.loaded && partial) return;
  // A feed still here whose topology was let go has nothing to keep.
  if (snapshot.instances.length === 0 && !snapshot.loaded && snapshot.dataFacts === undefined) {
    await fs.rm(path, { force: true });
    keptFile_note(path, null);
    return;
  }
  await dir_ensure(dir);
  const file: ShardFile = {
    schemaVersion: PROC_CHECKPOINT_SCHEMA,
    identity,
    writtenAt: new Date().toISOString(),
    feedID,
    loaded: snapshot.loaded,
    instances: snapshot.instances,
    ...(snapshot.dataFacts === undefined ? {} : { dataFacts: snapshot.dataFacts }),
  };
  const written: RecordWrite = await json_write(path, file);
  if (written.durable) keepingWrite_land(file.writtenAt);
}

/**
 * Saves the whole process cache: the roster and every feed shard, removing
 * shards for feeds no longer in the roster once that roster is confirmed on
 * disk (an unconfirmed one may come back as the one before, which still
 * names them).
 *
 * @param identity - Canonical ChRIS identity string.
 * @param root - Checkpoint directory override.
 * @param partial - Whether the sweep still runs: only the roster and the feeds whose topology is whole are
 *   written, and the cache is not called checkpointed.
 * @returns Promise resolved after every file is durable in place; resolves
 *   without writing when the roster is inconsistent.
 */
export async function procCheckpoint_save(
  identity: string,
  root: string = procCheckpointRoot_get(),
  partial: boolean = false,
): Promise<void> {
  if (!identityCache_usable()) return;
  if (!roster_isConsistent()) return;
  const dir: string = procCheckpointDir_get(identity, root);
  const cache = procCache_get();
  const began: number = identityEpoch_get();
  const wanted: Set<number> = new Set(cache.shardedFeedIDs_get());
  // A shard is removed when its feed holds no topology; while the sweep runs, only when its feed has left the
  // roster (a feed part-way through being read keeps what it had).
  const kept: Set<number> = !partial ? wanted : new Set(cache.feedIDs_get());
  const confirmed: boolean = await procCheckpointRoster_save(identity, root, partial);
  for (const feedID of wanted) {
    // The identity changed part-way: the rest of the tree is the next identity's, and none of it is written here.
    if (began !== identityEpoch_get()) return;
    await procCheckpointFeed_save(identity, feedID, root, partial);
  }
  if (began !== identityEpoch_get() || !confirmed) return;
  for (const name of await fs.readdir(dir)) {
    const match: RegExpMatchArray | null = SHARD_PATTERN.exec(name);
    if (!match || kept.has(Number(match[1]))) continue;
    await fs.rm(join(dir, name), { force: true });
    keptFile_note(join(dir, name), null);
  }
}

/** The shard a change maps to: the roster, one feed, or everything. */
type ShardKey = 'roster' | 'all' | number;

/**
 * Starts a throttled, per-shard checkpoint writer for mutations to a
 * current cache. Each touched shard is written at least `delayMs` after
 * its first pending mutation and no more often than once per `floorMs`;
 * a burst of mutations to one feed coalesces into one write, and a quiet
 * feed's shard is never rewritten at all.
 *
 * @param identity - Canonical ChRIS identity string.
 * @param root - Checkpoint directory override.
 * @param delayMs - Debounce interval in milliseconds.
 * @param floorMs - Minimum spacing between two writes of the same shard.
 * @returns Function that stops watching and cancels pending saves.
 */
export function procCheckpoint_watch(
  identity: string,
  root: string = procCheckpointRoot_get(),
  delayMs: number = 1000,
  floorMs: number = PROC_CHECKPOINT_FLOOR_MS,
): () => void {
  // Installed only by the session's own identity's work: a warm-up that outlived a change of identity (its
  // restore came back after someone else connected) watches nothing, and writes nothing under its name.
  if (!identityCache_usable()) {
    procCheckpointKeeping_refuse('the identity changed before the writer started');
    return (): void => undefined;
  }
  const folder: KeptFolder = keptFolder_arm(procCheckpointDir_get(identity, root));
  const timers: Map<ShardKey, NodeJS.Timeout> = new Map();
  const lastWrite: Map<ShardKey, number> = new Map();
  // Layouts are kept beside the index this watcher keeps.
  procLayoutHome_set({ identity, root });

  // The identity this watcher writes for is the one connected when it was started. Once another has
  // connected, the tree is the other's: nothing more is written under this name.
  const began: number = identityEpoch_get();

  const shard_write = async (key: ShardKey): Promise<void> => {
    if (identityEpoch_get() !== began) return;
    // Judged when the write runs: the sweep may have ended since the change was heard.
    const partial: boolean = !index_isWhole();
    if (key === 'roster') await procCheckpointRoster_save(identity, root, partial);
    else if (key === 'all') await procCheckpoint_save(identity, root, partial);
    else await procCheckpointFeed_save(identity, key, root, partial);
  };

  const shard_schedule = (key: ShardKey): void => {
    if (timers.has(key) || identityEpoch_get() !== began) return;
    const earliest: number = (lastWrite.get(key) ?? 0) + floorMs;
    const wait: number = Math.max(delayMs, earliest - Date.now());
    const timer: NodeJS.Timeout = setTimeout((): void => {
      timers.delete(key);
      const now: number = Date.now();
      lastWrite.set(key, now);
      // A whole write is every shard written: each one's floor starts now,
      // or the next touch of a feed just written would write it again at once.
      if (key === 'all') {
        lastWrite.set('roster', now);
        for (const feedID of procCache_get().feedIDs_get()) lastWrite.set(feedID, now);
      }
      // Said, not swallowed: the readout names the failure until a later write lands; the next mutation retries.
      void shard_write(key).catch((error: unknown): void => {
        keepingWrite_fail(error instanceof Error ? error.message : String(error));
      });
    }, wait);
    timer.unref();
    timers.set(key, timer);
  };

  // Before the sweep makes the cache current, what is kept so far is written once the feed list is whole: the
  // roster, and each feed whose topology is whole (a visit, a catch-up walk). A daemon stopped inside a sweep of
  // days keeps its feed list and every feed it finished, where it had kept nothing.
  const partialChange_schedule = (change: ProcCacheChange): void => {
    if (!index_isKeepable() || timers.has('all')) return;
    if (change.scope === 'feed') {
      if (procCache_get().topologyLoaded_has(change.feedID)) shard_schedule(change.feedID);
      return;
    }
    shard_schedule(change.scope === 'roster' ? 'roster' : 'all');
  };

  const listener_remove: () => void = procCache_get().changeListener_add((change: ProcCacheChange): void => {
    if (procCache_get().lifecycle_get().state !== 'current') {
      partialChange_schedule(change);
      return;
    }
    if (change.scope === 'lifecycle') {
      // The cache has just become current: the sweep that built it emitted
      // its reconcile and every feed it marked BEFORE this moment, and all
      // of that was dropped above as not-yet-current. Nothing else will
      // announce the finished index — a quiet CUBE mutates nothing for
      // hours — so the roster and every shard are written whole now. A
      // session whose sweep ended at 16:47 and was killed at 18:30 had
      // fifty-six shards and no roster, and its next boot was cold.
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      shard_schedule('all');
      return;
    }
    if (change.scope === 'all') {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      shard_schedule('all');
      return;
    }
    if (timers.has('all')) return;
    shard_schedule(change.scope === 'roster' ? 'roster' : change.feedID);
  });

  const watch_stop = (): void => {
    procCheckpointKeeping_refuse('the writer stopped: the identity changed');
    if (keptFolder === folder) keptFolder = null;
    listener_remove();
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    retire_remove();
  };
  // Retired at a change of identity: the tree it watched is no longer the one it writes for.
  const retire_remove: () => void = identityChange_listen(watch_stop);
  return watch_stop;
}

// ── Layouts ───────────────────────────────────────────────────────────────────

/** A node's place: x, y, z. */
export type ProcLayoutPosition = [number, number, number];

/**
 * Where a surface laid the space out under one layout.
 *
 * @property name - The layout (`galaxy`, `constellations`, ...).
 * @property positions - Every node's place, by the surface's node id.
 * @property writtenAt - When it was kept (ISO 8601).
 */
export interface ProcLayoutRecord {
  name: string;
  positions: Record<string, ProcLayoutPosition>;
  writtenAt: string;
}

/**
 * The longest node id a kept layout takes. A shape's hub is named by its
 * whole pipeline (`shape:r:pl-dircopy>0:pl-dyanon>...`), past 256 characters
 * for a long one — a bound that short refused a real space whole.
 */
export const PROC_LAYOUT_ID_MAX: number = 4096;
/** The most nodes a kept layout may hold: a large identity draws some 26,000. */
export const PROC_LAYOUT_NODES_MAX: number = 250_000;

/** The identity (and folder) the index is checkpointed for, once a watcher runs. */
let layoutHome: { identity: string; root: string } | null = null;
/** Layouts kept this session, by name: asked often, read from disk once. */
const layoutsHeld: Map<string, ProcLayoutRecord> = new Map();

/**
 * Whether a string names a layout: lower case, a letter first, short.
 *
 * @param name - The name.
 * @returns Whether it does.
 */
export function procLayoutName_check(name: string): boolean {
  return /^[a-z][a-z0-9-]{0,31}$/.test(name);
}

/**
 * Whether a value is a set of places: node ids to three finite numbers,
 * no more than {@link PROC_LAYOUT_NODES_MAX} of them.
 *
 * @param value - The value.
 * @returns Whether it is.
 */
export function procLayoutPositions_check(value: unknown): value is Record<string, ProcLayoutPosition> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries: Array<[string, unknown]> = Object.entries(value as Record<string, unknown>);
  if (entries.length > PROC_LAYOUT_NODES_MAX) return false;
  return entries.every(([id, at]): boolean =>
    id.length > 0 && id.length <= PROC_LAYOUT_ID_MAX && Array.isArray(at) && at.length === 3 && at.every((v: unknown): boolean => typeof v === 'number' && Number.isFinite(v)));
}

/** The file a layout is kept in, when the index has a home. */
function layoutPath_get(name: string): string | null {
  return layoutHome === null ? null : join(procCheckpointDir_get(layoutHome.identity, layoutHome.root), `layout-${name}.json`);
}

/**
 * Where the space was last laid out under a layout: this session's copy, or
 * the checkpoint's. A file that does not hold what a layout holds is none.
 *
 * @param name - The layout.
 * @returns The record, or null when none is kept.
 */
export async function procLayout_get(name: string): Promise<ProcLayoutRecord | null> {
  if (!procLayoutName_check(name)) return null;
  // Layouts are kept for the session's identity, by its own work: other work has none.
  if (!identityCache_usable()) return null;
  const home: typeof layoutHome = layoutHome;
  const held: ProcLayoutRecord | undefined = layoutsHeld.get(name);
  if (held !== undefined) return held;
  const path: string | null = layoutPath_get(name);
  if (path === null) return null;
  let file: unknown = null;
  try {
    file = await json_read(path);
  } catch {
    return null;
  }
  if (!file || typeof file !== 'object') return null;
  const record: Partial<ProcLayoutRecord> & { schemaVersion?: unknown; identity?: unknown } = file as Partial<ProcLayoutRecord> & { schemaVersion?: unknown; identity?: unknown };
  if (record.schemaVersion !== PROC_CHECKPOINT_SCHEMA || record.identity !== home?.identity || record.name !== name
    || typeof record.writtenAt !== 'string' || !procLayoutPositions_check(record.positions)) return null;
  const kept: ProcLayoutRecord = { name, positions: record.positions, writtenAt: record.writtenAt };
  // Read for the identity that was connected when it was asked for: if another is now, it is not theirs to hold.
  if (layoutHome !== home) return null;
  layoutsHeld.set(name, kept);
  return kept;
}

/**
 * Keeps where a surface laid the space out under a layout: for this session
 * at once, and in the checkpoint when the index has a home.
 *
 * @param name - The layout.
 * @param positions - Every node's place.
 * @returns The record kept.
 * @throws When the name or the places are not what a layout holds.
 */
export async function procLayout_set(name: string, positions: Record<string, ProcLayoutPosition>): Promise<ProcLayoutRecord> {
  if (!procLayoutName_check(name)) throw new Error(`not a layout name: ${name}`);
  if (!procLayoutPositions_check(positions)) throw new Error('not a set of places');
  const record: ProcLayoutRecord = { name, positions, writtenAt: new Date().toISOString() };
  // Kept and written for the session's identity, by its own work; other work is handed the record and no more.
  if (!identityCache_usable()) return record;
  layoutsHeld.set(name, record);
  const path: string | null = layoutPath_get(name);
  // Whose folder it is written in is settled now, before anything is waited for.
  const home: typeof layoutHome = layoutHome;
  if (path !== null && home !== null) {
    await dir_ensure(dirname(path));
    await json_write(path, { schemaVersion: PROC_CHECKPOINT_SCHEMA, identity: home.identity, ...record });
  }
  return record;
}

/**
 * Forgets this session's layouts and where they are kept: a new identity, or a test.
 *
 * @param home - The identity and folder layouts are kept for, or null for none.
 */
export function procLayoutHome_set(home: { identity: string; root: string } | null): void {
  layoutHome = home;
  layoutsHeld.clear();
}
// Layouts are one identity's: at a change of identity there is no home for them, and none held, until the
// next identity's watcher names its own.
identityChange_listen((): void => { procLayoutHome_set(null); });
